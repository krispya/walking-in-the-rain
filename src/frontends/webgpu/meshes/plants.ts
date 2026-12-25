import { mulberry32 } from 'math/random';
import type { PlaceMap } from '../../../place/load.ts';
import { spreadOrder } from '../detail.ts';
import type { IndexRange } from './ground.ts';

/** As leaves.bin has a clump of leaves: place, species and size, then which way it faces and its tree. The last two bytes are filled in by growTrees. */
export const LEAF_LAYOUT: GPUVertexBufferLayout = {
  arrayStride: 16,
  stepMode: 'instance',
  attributes: [
    { shaderLocation: 0, offset: 0, format: 'uint16x4' },
    { shaderLocation: 1, offset: 8, format: 'uint32' },
    { shaderLocation: 2, offset: 12, format: 'uint32' },
  ],
};

/** As limbs.bin has a length of wood: either end with its radius, then the species. */
export const LIMB_LAYOUT: GPUVertexBufferLayout = {
  arrayStride: 20,
  stepMode: 'instance',
  attributes: [
    { shaderLocation: 0, offset: 0, format: 'uint16x4' },
    { shaderLocation: 1, offset: 8, format: 'uint16x4' },
    { shaderLocation: 2, offset: 16, format: 'uint32' },
  ],
};

/** A tile of grass, counted in tiles from the origin. */
export const TILE_LAYOUT: GPUVertexBufferLayout = {
  arrayStride: 4,
  stepMode: 'instance',
  attributes: [{ shaderLocation: 0, offset: 0, format: 'sint16x2' }],
};

/** The head of the palm and which way the frond goes, then how it leaves, how long, a number and how dead. */
export const FROND_LAYOUT: GPUVertexBufferLayout = {
  arrayStride: 32,
  stepMode: 'instance',
  attributes: [
    { shaderLocation: 0, offset: 0, format: 'float32x4' },
    { shaderLocation: 1, offset: 16, format: 'float32x4' },
  ],
};

/** Leaflets on either side of a frond. */
export const PINNAE = 34;
/** Sides of a limb, in step with limbVertex. */
export const LIMB_SIDES = 7;

/** Fronds of a palm. */
export const FRONDS = 74;

/** The heads of the palms at the church. */
export function growFronds({ palms }: PlaceMap) {
  const state = mulberry32.create(9);
  const roll = () => mulberry32.sample(state);
  const fronds = new Float32Array(palms.length * FRONDS * 8);
  let at = 0;
  for (const [x, y, z, height] of palms) {
    const turn = roll() * Math.PI * 2;
    for (let i = 0; i < FRONDS; i++) {
      // Each one grows a golden angle on from the last, and leans out as newer ones push up
      const age = i / (FRONDS - 1);
      const rise = 1.42 - 1.95 * age ** 0.85 + (roll() - 0.5) * 0.16;
      const isDead = age > 0.93 && roll() < 0.55;
      const heading = turn + i * 2.39996 + (roll() - 0.5) * 0.2;
      const long = (3.7 + 1.1 * roll()) * (0.72 + 0.28 * Math.min(1, age * 3.5));
      fronds.set(
        [x, y + height - 2.1, z, heading, isDead ? rise - 0.55 : rise, long, roll(), isDead ? 1 : 0],
        at
      );
      at += 8;
    }
  }
  return fronds;
}

/** Indices for quads with four corners each: a foot, either side, and a tip. */
export function indexQuads(count: number, order = Array.from({ length: count }, (_, i) => i)) {
  return Uint16Array.from(
    order.flatMap((quad) => [0, 1, 2, 2, 1, 3].map((corner) => quad * 4 + corner))
  );
}

/** Which pairs of leaflets to draw first, so that a few of them still go the whole way down. */
export const LEAFLET_ORDER = spreadOrder(PINNAE);

/** The leaflets of a frond in that order, a pair at a time. */
export const indexFrond = () =>
  indexQuads(
    PINNAE * 2,
    LEAFLET_ORDER.flatMap((pair) => [pair * 2, pair * 2 + 1])
  );

/** Which corners of the rings a limb of fewer sides is made with. */
const CORNERS: Record<number, number[]> = { 7: [0, 1, 2, 3, 4, 5, 6], 4: [0, 2, 4, 5], 3: [0, 2, 5] };

/** Indices for the skin between two rings, for a limb of as many sides as each range is under. */
export function indexLimbs() {
  const indices: number[] = [];
  const ranges: Record<number, IndexRange> = {};
  for (const [sides, corners] of Object.entries(CORNERS)) {
    ranges[Number(sides)] = [indices.length, corners.length * 6];
    for (const [k, side] of corners.entries()) {
      const next = corners[(k + 1) % corners.length]!;
      const [above, nextAbove] = [side + LIMB_SIDES, next + LIMB_SIDES];
      indices.push(side, above, next, next, above, nextAbove);
    }
  }
  return { indices: new Uint16Array(indices), ranges };
}

/** Indices for blades of grass of five corners: two at the foot, two halfway and one at the tip. */
export function indexBlades(count: number) {
  const indices = new Uint16Array(count * 9);
  for (let i = 0; i < count; i++) {
    const a = i * 5;
    indices.set([a, a + 1, a + 2, a + 2, a + 1, a + 3, a + 2, a + 3, a + 4], i * 9);
  }
  return indices;
}
