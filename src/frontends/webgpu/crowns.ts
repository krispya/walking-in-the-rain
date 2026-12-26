import type { Vec3 } from 'math';
import { SPECIES } from '../../place/species.ts';

/**
 * The dark inside of the crowns. A few leaves over something solid look thicker than many with the sky
 * between them, and whatever is behind it costs nothing to paint.
 */

/** Numbers in a record of LEAF_LAYOUT, two bytes to a number, for a clump of leaves and for a mass alike. */
export const LEAF_WORDS = 10;
/** Steps to a metre along the ground and up, as they are packed. See packed() in build.py. */
const GROUND_STEPS = 64;
const HEIGHT_STEPS = 256;
/** Metres across the cubes that the clumps are gathered in, one mass to each. */
const CUBE = 1.9;
/** Fewer clumps than this in a cube are loose twigs, with nothing dark about them. */
const FEWEST = 3;
/** and they go with those in the next cube, if the middles of the two are no further apart than this. */
const REACH = 2.2;
/** Dead stalks have nothing dark within them either. */
const WEEDS = SPECIES.indexOf('weeds');
/** From a cube to those beside it, as they are numbered below. */
const BESIDE = [-1, 0, 1]
  .flatMap((i) => [-1, 0, 1].flatMap((k) => [-1, 0, 1].map((j) => ((i * 1024 + k) * 64 + j) * 256)))
  .filter((way) => way !== 0);
/** The radius of a mass next to how far its clumps lie from its middle, for them to be outside it. */
const WITHIN = 0.8;
/** and next to how much there is of them, for a few thin ones not to have more inside than they hide. */
const COVERED = 0.4;

/**
 * Gathers the clumps of a block into masses. Records are read and written as LEAF_LAYOUT has them, but
 * that the size of a mass is its radius, and how large its clumps are is where a clump has its twig.
 */
export function gatherMasses(words: Uint16Array, first: number, count: number) {
  type Cube = { n: number; x: number; y: number; z: number; members: number[] };
  const cubes = new Map<number, Cube>();
  for (let i = first; i < first + count; i++) {
    const at = i * LEAF_WORDS;
    if ((words[at + 3]! & 255) === WEEDS) continue;
    const cell = (k: number, steps: number) => Math.floor(words[at + k]! / (CUBE * steps));
    // Only the leaves of one tree go together, for each has a color of its own
    const tree = words[at + 6]! & 255;
    const key =
      ((cell(0, GROUND_STEPS) * 1024 + cell(2, GROUND_STEPS)) * 64 + cell(1, HEIGHT_STEPS)) * 256 +
      tree;
    let cube = cubes.get(key);
    if (!cube) cubes.set(key, (cube = { n: 0, x: 0, y: 0, z: 0, members: [] }));
    cube.n++;
    cube.x += words[at]!;
    cube.y += words[at + 1]!;
    cube.z += words[at + 2]!;
    cube.members.push(at);
  }
  // A crown does not end where a cube does. What is left over in one goes with the nearest beside it
  for (const [key, cube] of [...cubes].sort(([, a], [, b]) => a.n - b.n)) {
    if (cube.n >= FEWEST) break;
    let nearest: Cube | undefined;
    let least = REACH;
    for (const way of BESIDE) {
      const other = cubes.get(key + way);
      if (!other) continue;
      const gap = Math.hypot(
        (other.x / other.n - cube.x / cube.n) / GROUND_STEPS,
        (other.y / other.n - cube.y / cube.n) / HEIGHT_STEPS,
        (other.z / other.n - cube.z / cube.n) / GROUND_STEPS
      );
      if (gap < least) [least, nearest] = [gap, other];
    }
    if (!nearest) continue;
    cubes.delete(key);
    nearest.n += cube.n;
    nearest.x += cube.x;
    nearest.y += cube.y;
    nearest.z += cube.z;
    nearest.members.push(...cube.members);
  }
  const kept = [...cubes.values()].filter(({ n }) => n >= FEWEST);
  const out = new Uint16Array(kept.length * LEAF_WORDS);
  const signed = (byte: number) => (byte << 24) >> 24;
  for (const [i, { n, x, y, z, members }] of kept.entries()) {
    const [mx, my, mz] = [x / n, y / n, z / n];
    const sums = [0, 0, 0, 0, 0, 0, 0];
    for (const at of members) {
      sums[0]! +=
        ((words[at]! - mx) / GROUND_STEPS) ** 2 +
        ((words[at + 1]! - my) / HEIGHT_STEPS) ** 2 +
        ((words[at + 2]! - mz) / GROUND_STEPS) ** 2;
      sums[1]! += signed(words[at + 4]! & 255);
      sums[2]! += signed(words[at + 4]! >> 8);
      sums[3]! += signed(words[at + 5]! & 255);
      sums[4]! += words[at + 5]! >> 8;
      sums[5]! += words[at + 6]! >> 8;
      sums[6]! += ((words[at + 3]! >> 8) * 0.02) ** 2;
    }
    const spread = Math.sqrt(sums[0]! / n);
    const mean = (k: number) => Math.round(sums[k]! / n);
    const radius = Math.min(WITHIN * spread, COVERED * Math.sqrt(sums[6]!));
    const to = i * LEAF_WORDS;
    out[to] = mx;
    out[to + 1] = my;
    out[to + 2] = mz;
    out[to + 3] = (words[members[0]! + 3]! & 255) | (Math.round(radius / 0.02) << 8);
    out[to + 4] = (mean(1) & 255) | ((mean(2) & 255) << 8);
    out[to + 5] = (mean(3) & 255) | (mean(4) << 8);
    out[to + 6] = (words[members[0]! + 6]! & 255) | (mean(5) << 8);
    out[to + 7] = ((i + 0.5) / kept.length) * 65535;
    out[to + 8] = words[members[0]! + 3]! >> 8;
  }
  return out;
}

/** Dabs of dark on the side of a mass that is seen, and how few of them will do far off. */
export const MASS_DABS = 21;
export const LEAST_MASS_DABS = 6;

/**
 * The lines through a mass that have a dab at one end, whichever is seen, evenly all round: through
 * the corners of an icosahedron, and then through the middles of its edges. The first
 * LEAST_MASS_DABS are even by themselves.
 */
export function faceAround() {
  const t = (1 + Math.sqrt(5)) / 2;
  const corners: Vec3[] = [];
  for (const a of [-1, 1]) for (const b of [-t, t]) corners.push([a, b, 0], [0, a, b], [b, 0, a]);
  const apart = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  const middles = corners.flatMap((a, i) =>
    corners
      .slice(i + 1)
      .filter((b) => apart(a, b) < 2.01)
      .map((b): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]])
  );
  const ends = [...corners, ...middles].map((p) => p.map((v) => v / Math.hypot(...p)) as Vec3);
  return ends.filter(
    (a, i) => !ends.slice(0, i).some((b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2] < -0.99)
  );
}
