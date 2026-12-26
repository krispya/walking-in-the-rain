import type { LimbColumns } from '../../place/limbs.ts';
import { SPECIES } from '../../place/species.ts';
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
/** Steps of a radius to a metre. */
const GIRTH_STEPS = 4000;
/** What has no wood in the survey, but for a stem or two right under it, and what is too thick to see into. */
const isBush = (kind: number) => !['hedge', 'weeds', 'cypress'].includes(SPECIES[kind]!);

/** Points to be found by where they are. Those far apart may share a list, so whoever looks measures. */
function createNet(room: number) {
  const SLOTS = 1 << 16;
  const heads = new Int32Array(SLOTS).fill(-1);
  const next = new Int32Array(room);
  const spots = new Float32Array(room * 3);
  const owners = new Uint16Array(room);
  const cell = (v: number) => Math.floor(v / CUBE);
  const slot = (i: number, j: number, k: number) =>
    (Math.imul(i, 73856093) ^ Math.imul(j, 19349663) ^ Math.imul(k, 83492791)) & (SLOTS - 1);
  let count = 0;
  return {
    spots,
    owners,
    add(x: number, y: number, z: number, owner: number) {
      const at = slot(cell(x), cell(y), cell(z));
      spots[count * 3] = x;
      spots[count * 3 + 1] = y;
      spots[count * 3 + 2] = z;
      owners[count] = owner;
      next[count] = heads[at]!;
      heads[at] = count;
      return count++;
    },
    /** Visits what is in the cubes up to so many away, with how far off it is. */
    near(
      x: number,
      y: number,
      z: number,
      cubes: number,
      visit: (index: number, gap: number) => void
    ) {
      for (let i = cell(x) - cubes; i <= cell(x) + cubes; i++) {
        for (let j = cell(y) - cubes; j <= cell(y) + cubes; j++) {
          for (let k = cell(z) - cubes; k <= cell(z) + cubes; k++) {
            for (let index = heads[slot(i, j, k)]!; index >= 0; index = next[index]!) {
              const [a, b, c] = [spots[index * 3]!, spots[index * 3 + 1]!, spots[index * 3 + 2]!];
              if (cell(a) !== i || cell(b) !== j || cell(c) !== k) continue;
              visit(index, Math.hypot(a - x, b - y, c - z));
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
export function growTwigs(words: Uint16Array, first: number, count: number, wood: Wood) {
  const near: number[] = [];
  for (let i = 0; i < count; i++) {
    if ((words[(first + i) * LEAF_WORDS + 3]! >> 8) * 0.02 < NEARBY) near.push(i);
  }
  if (!near.length) return;
  const place = (i: number): [number, number, number] => {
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
  for (const i of near) {
    const owner = ownerAt(i);
    const [x, y, z] = place(i);
    for (let cubes = 1; cubes <= 2 && from[i]! < 0; cubes++) {
      wood.near(x, y, z, cubes, (index, gap) => {
        if (gap < gaps[i]! && wood.owners[index] === owner) [gaps[i], from[i]] = [gap, index];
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
  for (const i of near) {
    const at = (first + i) * LEAF_WORDS;
    const owner = ownerAt(i);
    const [x, y, z] = place(i);
    let best = from[i]! < 0 ? Infinity : gaps[i]!;
    joined.near(x, y, z, 1, (index, gap) => {
      if (joined.owners[index] !== owner) return;
      const far = gap + DETOUR * paths[others[index]!]!;
      if (far < best) [best, parents[i]] = [far, others[index]!];
    });
    if (best === Infinity) continue;
    const start =
      parents[i]! < 0 ? wood.spots.subarray(from[i]! * 3, from[i]! * 3 + 3) : place(parents[i]!);
    const way = [x - start[0]!, y - start[1]!, z - start[2]!];
    const gap = Math.hypot(way[0]!, way[1]!, way[2]!);
    paths[i] = gap + (parents[i]! < 0 ? 0 : paths[parents[i]!]!);
    others[joined.add(x, y, z, owner)] = i;
    order.push(i);
    write(words, at, way);
  }
  // From the ends of the twigs back to the wood
  for (const i of order.reverse()) {
    if (parents[i]! >= 0) carries[parents[i]!] = carries[parents[i]!]! + carries[i]!;
    const radius = 0.0045 * Math.min(carries[i]!, 40) ** 0.42;
    words[(first + i) * LEAF_WORDS + 9]! |= Math.round(radius * GIRTH_STEPS) << 8;
  }
  // A bush that the survey has no wood for stands on stems of its own
  for (const i of near) {
    const at = (first + i) * LEAF_WORDS;
    if (words[at + 9]! >> 8 || !isBush(words[at + 3]! & 255)) continue;
    const lean = (byte: number) => (((byte << 24) >> 24) / 127) * 0.35;
    write(words, at, [lean(words[at + 4]! & 255), 0.55, lean(words[at + 5]! & 255)]);
    words[at + 9]! |= Math.round(0.005 * GIRTH_STEPS) << 8;
  }
}

/** Puts down which way a twig came, and how far. */
function write(words: Uint16Array, at: number, way: readonly number[]) {
  const [x, y, z] = way.map((v) => Math.max(-127, Math.min(127, Math.round(v * STEPS))) & 255);
  words[at + 8] = x! | (y! << 8);
  words[at + 9] = z!;
}
