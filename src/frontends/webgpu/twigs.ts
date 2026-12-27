import type { LimbColumns } from '../../place/limbs.ts';
import { SPECIES } from '../../place/species.ts';
import type { Spells } from '../../stream/breather.ts';
import { LEAF_WORDS } from './crowns.ts';

/**
 * What the clumps of leaves are on. The survey has the boughs, and most clumps lie further from one than
 * they are large, so each is joined to the nearest wood, or to a clump that already is, by a twig. They
 * fork as they go, and each is as thick as all it carries needs.
 */

/** The farthest a twig goes, in metres. The place it leaves from goes in a byte to an axis. */
const LONGEST = 4;
const STEPS = 127 / LONGEST;
/** How much of a detour is worth it for a shorter twig. */
const DETOUR = 0.55;
/** Metres across the cubes that wood and clumps are looked up in. */
const CUBE = 2;
/** Steps to a metre in limbs.bin, and in LEAF_LAYOUT along the ground and up. */
const LIMB_STEPS = 32;
const GROUND_STEPS = 64;
const HEIGHT_STEPS = 256;
/** The largest clump that is close enough to the walk for anybody to see what it is on. */
const NEARBY = 0.9;
/** How low a clump of a bush has to be to stand on the ground, and how far another can be under one that does not. */
const LOW = 0.7;
const REACH = 1.6;
/** Steps of a radius to a metre. */
const GIRTH_STEPS = 4000;
/** The radius of a stem that a bush stands on, and of one further up it. No twig of a tree has just these. */
export const BUSH_STEMS = [0.013, 0.00625].map((radius) => Math.round(radius * GIRTH_STEPS));
/** What has no wood in the survey, but for a stem or two right under it, and what is too thick to see into. */
const isBush = (kind: number) => !['hedge', 'weeds', 'cypress'].includes(SPECIES[kind]!);

/** How many clumps are joined between one breath and the next. */
const AT_ONCE = 64;

/** The cubes along an axis up to so many away, the one something is in before those next to it. */
const NEAREST_FIRST = [[0], [0, -1, 1], [0, -1, 1, -2, 2]];

/** How far it is to a cube along an axis, which lies so many away. */
const gapTo = (v: number, cube: number, away: number) =>
  away < 0 ? v - (cube + 1) * CUBE : away > 0 ? cube * CUBE - v : 0;

type Place = readonly [number, number, number];

/**
 * Points to be found by where they are and which tree they are of. Those of several places may share a
 * list, so whoever looks makes sure.
 */
function createNet(room: number) {
  const SLOTS = 1 << 16;
  const heads = new Int32Array(SLOTS).fill(-1);
  const next = new Int32Array(room);
  const spots = new Float32Array(room * 3);
  const cells = new Int16Array(room * 3);
  const owners = new Uint16Array(room);
  const cell = (v: number) => Math.floor(v / CUBE);
  const slot = (i: number, j: number, k: number, owner: number) =>
    (Math.imul(i, 73856093) ^
      Math.imul(j, 19349663) ^
      Math.imul(k, 83492791) ^
      Math.imul(owner, 40503)) &
    (SLOTS - 1);
  let count = 0;
  return {
    spots,
    add(x: number, y: number, z: number, owner: number) {
      const at = count * 3;
      spots[at] = x;
      spots[at + 1] = y;
      spots[at + 2] = z;
      // By the place as it is kept, for whoever looks to find it in the same cube
      for (let axis = 0; axis < 3; axis++) cells[at + axis] = cell(spots[at + axis]!);
      owners[count] = owner;
      const list = slot(cells[at]!, cells[at + 1]!, cells[at + 2]!, owner);
      next[count] = heads[list]!;
      heads[list] = count;
      return count++;
    },
    /**
     * Visits what is of a tree in the cubes up to so many away, with how far off it is. Each visit
     * tells how near anything else has to be to matter, which leaves most of the cubes out.
     */
    near(
      [x, y, z]: Place,
      owner: number,
      cubes: number,
      reach: number,
      visit: (index: number, gap: number) => number
    ) {
      const [west, foot, north] = [cell(x), cell(y), cell(z)];
      const turns = NEAREST_FIRST[cubes]!;
      for (const di of turns) {
        const i = west + di;
        const across = gapTo(x, i, di) ** 2;
        if (across > reach * reach) continue;
        for (const dj of turns) {
          const j = foot + dj;
          const up = across + gapTo(y, j, dj) ** 2;
          if (up > reach * reach) continue;
          for (const dk of turns) {
            const k = north + dk;
            if (up + gapTo(z, k, dk) ** 2 > reach * reach) continue;
            for (let index = heads[slot(i, j, k, owner)]!; index >= 0; index = next[index]!) {
              const at = index * 3;
              if (owners[index] !== owner) continue;
              if (cells[at] !== i || cells[at + 1] !== j || cells[at + 2] !== k) continue;
              const [a, b, c] = [spots[at]! - x, spots[at + 1]! - y, spots[at + 2]! - z];
              reach = visit(index, Math.sqrt(a * a + b * b + c * c));
            }
          }
        }
      }
    },
  };
}

type Ends = ArrayLike<number>;
export type Wood = ReturnType<typeof gatherWood>;

/** Which tree a limb or a clump is of. Its number comes round again, but not for one of the same kind near by. */
const ownerOf = (kind: number, tree: number) => kind | (tree << 8);

/** Points along every limb, for the twigs to leave from. Its ends are as limbs.bin has them. */
export function gatherWood([ax, ay, az, bx, by, bz, , , kinds, trees]: LimbColumns) {
  const steps = (i: number) =>
    1 + Math.ceil(Math.hypot(bx[i]! - ax[i]!, by[i]! - ay[i]!, bz[i]! - az[i]!) / (0.4 * LIMB_STEPS));
  let room = 0;
  for (let i = 0; i < kinds.length; i++) room += steps(i);
  const net = createNet(room);
  for (let i = 0; i < kinds.length; i++) {
    const many = steps(i);
    for (let k = 0; k < many; k++) {
      const t = (k + 0.5) / many;
      const along = (a: Ends, b: Ends) => (a[i]! + (b[i]! - a[i]!) * t) / LIMB_STEPS;
      net.add(along(ax, bx), along(ay, by), along(az, bz), ownerOf(kinds[i]!, trees[i]!));
    }
  }
  return net;
}

/** Joins the clumps of a block to the wood, in the last two words of each. See LEAF_LAYOUT. */
export function* growTwigs(
  words: Uint16Array,
  first: number,
  count: number,
  wood: Wood,
  groundAt: (x: number, z: number) => number
): Spells<void> {
  const near: number[] = [];
  for (let i = 0; i < count; i++) {
    if ((words[(first + i) * LEAF_WORDS + 3]! >> 8) * 0.02 < NEARBY) near.push(i);
  }
  if (!near.length) return;
  const place = (i: number): Place => {
    const at = (first + i) * LEAF_WORDS;
    return [words[at]! / GROUND_STEPS, words[at + 1]! / HEIGHT_STEPS, words[at + 2]! / GROUND_STEPS];
  };
  const ownerAt = (i: number) => {
    const at = (first + i) * LEAF_WORDS;
    return ownerOf(words[at + 3]! & 255, words[at + 6]! & 255);
  };
  // How far each is from the wood of its own tree, and where that is
  const from = new Int32Array(count).fill(-1);
  const gaps = new Float32Array(count).fill(LONGEST);
  for (const [turn, i] of near.entries()) {
    if (turn % AT_ONCE === 0) yield;
    const owner = ownerAt(i);
    const spot = place(i);
    for (let cubes = 1; cubes <= 2 && from[i]! < 0; cubes++) {
      wood.near(spot, owner, cubes, LONGEST, (index, gap) => {
        if (gap < gaps[i]!) [gaps[i], from[i]] = [gap, index];
        return gaps[i]!;
      });
    }
  }
  near.sort((a, b) => gaps[a]! - gaps[b]!);
  const joined = createNet(near.length);
  const others = new Int32Array(near.length);
  const paths = new Float32Array(count);
  const parents = new Int32Array(count).fill(-1);
  const carries = new Uint16Array(count).fill(1);
  const order: number[] = [];
  for (const [turn, i] of near.entries()) {
    if (turn % AT_ONCE === 0) yield;
    const at = (first + i) * LEAF_WORDS;
    const owner = ownerAt(i);
    const spot = place(i);
    let best = from[i]! < 0 ? Infinity : gaps[i]!;
    joined.near(spot, owner, 1, best, (index, gap) => {
      const far = gap + DETOUR * paths[others[index]!]!;
      if (far < best) [best, parents[i]] = [far, others[index]!];
      return best;
    });
    if (best === Infinity) continue;
    const start =
      parents[i]! < 0 ? wood.spots.subarray(from[i]! * 3, from[i]! * 3 + 3) : place(parents[i]!);
    const way = [spot[0] - start[0]!, spot[1] - start[1]!, spot[2] - start[2]!];
    const gap = Math.hypot(way[0]!, way[1]!, way[2]!);
    paths[i] = gap + (parents[i]! < 0 ? 0 : paths[parents[i]!]!);
    others[joined.add(...spot, owner)] = i;
    order.push(i);
    write(words, at, way);
  }
  // From the ends of the twigs back to the wood
  for (const i of order.reverse()) {
    if (parents[i]! >= 0) carries[parents[i]!] = carries[parents[i]!]! + carries[i]!;
    const radius = 0.0045 * Math.min(carries[i]!, 40) ** 0.42;
    words[(first + i) * LEAF_WORDS + 9]! |= Math.round(radius * GIRTH_STEPS) << 8;
  }
  // A bush that the survey has no wood for stands on stems of its own, the lowest of it on the ground
  // and the rest on what is under them
  const loose = near.filter((i) => {
    const at = (first + i) * LEAF_WORDS;
    return words[at + 9]! >> 8 === 0 && isBush(words[at + 3]! & 255);
  });
  loose.sort((a, b) => words[(first + a) * LEAF_WORDS + 1]! - words[(first + b) * LEAF_WORDS + 1]!);
  const stood = createNet(loose.length);
  const lean = (byte: number) => (((byte << 24) >> 24) / 127) * 0.35;
  for (const i of loose) {
    const at = (first + i) * LEAF_WORDS;
    const owner = ownerAt(i);
    const [x, y, z] = place(i);
    const up = y - groundAt(x, z);
    let way = [lean(words[at + 4]! & 255), Math.max(0.3, up), lean(words[at + 5]! & 255)];
    if (up > LOW) {
      let best = REACH;
      stood.near([x, y, z], owner, 1, REACH, (index, gap) => {
        const [a, b, c] = stood.spots.subarray(index * 3, index * 3 + 3);
        // Not along the level, or it would be a bridge
        if (gap >= best || y - b! < 0.4 * gap) return best;
        way = [x - a!, y - b!, z - c!];
        return (best = gap);
      });
    }
    write(words, at, way);
    words[at + 9]! |= BUSH_STEMS[up > LOW ? 1 : 0]! << 8;
    stood.add(x, y, z, owner);
  }
}

/** Puts down which way a twig came, and how far. */
function write(words: Uint16Array, at: number, way: readonly number[]) {
  const [x, y, z] = way.map((v) => Math.max(-127, Math.min(127, Math.round(v * STEPS))) & 255);
  words[at + 8] = x! | (y! << 8);
  words[at + 9] = z!;
}
