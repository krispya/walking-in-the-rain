import { mulberry32 } from 'math/random';
import type { Section } from '../../../place/creek.ts';
import type { PlaceMap } from '../../../place/load.ts';
import { gravelBar } from './backwaters.ts';

export type { Section };

type Profile = { along: number; y: number; bed: number };

/** Look across about eight metres. The waterline is smoothed over long reaches, so give
 * more weight to the fall of the bed. Keep a single crest for each stretch of broken water. */
export function riffles(line: Profile[]) {
  const falls = [];
  for (let i = 2; i < line.length - 2; i++) {
    const a = line[i - 2]!;
    const b = line[i + 2]!;
    const run = b.along - a.along;
    if (run < 5) continue;
    const grade = (0.6 * (a.bed - b.bed) + 0.4 * (a.y - b.y)) / run;
    if (grade >= 0.012) falls.push({ i, grade, along: line[i]!.along });
  }
  const crests: typeof falls = [];
  for (const fall of falls.sort((a, b) => b.grade - a.grade)) {
    if (crests.every((c) => Math.abs(c.along - fall.along) >= 14)) crests.push(fall);
  }
  return crests;
}

export type Stone = {
  x: number;
  y: number;
  z: number;
  along: number;
  side: number;
  radius: number;
  depth: number;
  top: number;
};

/** The shape of each formation comes from the survey. Vary the packing within it. */
export function stoneBeds(line: Section[], groundHeight: PlaceMap['groundHeight'], drop = 0) {
  const state = mulberry32.create(736);
  const roll = () => mulberry32.sample(state);
  const stones: Stone[] = [];

  // Follow the same bends and water heights as the mesh, even in the tails of long bars.
  function lay(i: number, run: number, side: number, size: number) {
    const along = line[i]!.along + run;
    while (i > 0 && line[i]!.along > along) i--;
    while (i + 1 < line.length && line[i + 1]!.along <= along) i++;
    const a = line[i]!;
    const b = line[i + 1];
    if (!b || along < a.along) return;
    const t = (along - a.along) / (b.along - a.along);
    const mix = (lo: number, hi: number) => lo + (hi - lo) * t;
    if (Math.abs(side) >= mix(a.half, b.half)) return;
    const x = mix(a.x - a.tz * side, b.x - b.tz * side);
    const z = mix(a.z + a.tx * side, b.z + b.tx * side);
    const high = mix(a.y, b.y);
    const bed = groundHeight(x, z);
    if (high - bed < -0.19) return;
    const y = high - drop;
    const depth = y - bed;
    // Keep the footprint of each rock. Where the child can walk, bury the
    // shoulders in gravel so only a low crown breaks through.
    const radius = Math.min(size, 0.15 + 2.25 * Math.max(0, high - bed));
    const height = radius * (0.65 + roll() * 0.43);
    const top = Math.min(height, 0.14 + 2.25 * Math.max(0, depth)) - depth;
    if (top < -0.08) return;
    stones.push({ x, y, z, along, side, radius, depth, top });
  }

  // The cobbles get smaller and spread out in the lee of a larger rock.
  function cluster(i: number, run: number, side: number, size: number) {
    lay(i, run, side, size);
    for (let j = 0; j < 9; j++) {
      const offset = (roll() * 4.7 - 1.2) * size;
      const spread = size + Math.abs(offset) * 0.5;
      const radius = (size * (0.23 + 0.53 * roll())) / (1 + 0.52 * Math.abs(offset));
      lay(i, run + offset, side + (roll() * 2 - 1) * spread, radius);
    }
  }

  const crests = riffles(line);
  for (const { i, grade } of crests) {
    const s = line[i]!;
    const depth = (side: number) => s.y - groundHeight(s.x - s.tz * side, s.z + s.tx * side);
    const hand = depth(-s.left * 0.62) < depth(s.right * 0.62) ? -1 : 1;
    const bank = hand < 0 ? s.left : s.right;
    const width = s.left + s.right;
    const steep = Math.min(1, (grade - 0.012) / 0.014);
    // A slanted tongue reaches from the shallow shoulder towards the deep thread. One
    // or two large, exposed stones near its tip, then smaller cobbles below the lip.
    const reach = Math.min(width * 0.76, bank * (0.5 + roll() * 0.72) + steep * 0.86);
    const tilt = (roll() - 0.5) * 1.22;
    const size = 0.61 + 0.28 * steep + 0.15 * roll();
    for (let d = reach; d > -0.3;) {
      const side = hand * (bank - d);
      const run = (reach - d) * tilt + 0.58 * Math.sin(d * 1.4) - 1.25 + roll() * 0.88;
      const r = d === reach ? size : size * (0.38 + roll() * 0.57);
      cluster(i, run, side, r);
      d -= r * (1.28 + roll() * 1.32);
    }
    // A shorter outcrop on the far side leaves an open chute at the steepest drops.
    if (steep > 0.35) {
      const opposite = width - bank;
      for (let d = 0; d < (width - reach) * 0.48; d += 0.38) {
        lay(i, 0.3 + d * 0.44 + roll(), -hand * (opposite - d), size * (0.38 + roll() * 0.5));
      }
    }
  }

  // Low, tapering fans of gravel along the inside of bends and on the old bars.
  for (const hand of [-1, 1]) {
    let next = 0;
    for (let i = 3; i < line.length - 3; i++) {
      const s = line[i]!;
      const a = line[i - 3]!;
      const b = line[i + 3]!;
      const bend = a.tx * b.tz - a.tz * b.tx;
      const bank = hand < 0 ? s.left : s.right;
      if (bank < 1.4) continue;
      const side = (bank - 1.3) * hand;
      const depth = s.y - groundHeight(s.x - s.tz * side, s.z + s.tx * side);
      const shelf = Math.max(0, Math.min(1, (0.23 - depth) / 0.15));
      const bar = Math.max(gravelBar(s.x, hand), Math.min(1, hand * bend * 3.6) * shelf);
      if (bar < 0.22) continue;
      // Some shallow ledges end in a short drop even where the middle runs level.
      const below = groundHeight(b.x - b.tz * side, b.z + b.tx * side);
      const fall = s.y - depth - below;
      if (
        s.along >= next &&
        fall > 0.09 &&
        depth > 0 &&
        depth < 0.21 &&
        crests.every((c) => Math.abs(c.along - s.along) > 6)
      ) {
        const size = Math.min(0.64, 0.31 + 1.5 * fall + bar * 0.11);
        cluster(i, 0, side, size);
        cluster(i, 0.68, side + hand * size * 1.19, size * 0.73);
        next = s.along + 8;
      }
      for (let j = 0; j < 11 * bar; j++) {
        const inward = roll() * (0.55 + 1.55 * bar) - 0.38;
        lay(i, roll() * 2 - 1, (bank - inward) * hand, 0.055 + (0.08 + bar * 0.19) * roll() ** 2);
      }
    }
  }
  return stones;
}
