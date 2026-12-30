import { mulberry32 } from 'math/random';
import type { PlaceMap } from '../../../place/load.ts';
import { LEAF_WORDS } from '../crowns.ts';
import { spreadOrder } from '../detail.ts';
import type { IndexRange } from './ground.ts';

/**
 * As leaves.bin has a clump of leaves: place, species and size, then which way it faces and its tree.
 * How far down the block it is, and the twig it is on, are filled in by growLeaves.
 */
export const LEAF_LAYOUT: GPUVertexBufferLayout = {
  arrayStride: LEAF_WORDS * 2,
  stepMode: 'instance',
  attributes: [
    { shaderLocation: 0, offset: 0, format: 'uint16x4' },
    { shaderLocation: 1, offset: 8, format: 'uint32' },
    { shaderLocation: 2, offset: 12, format: 'uint32' },
    { shaderLocation: 3, offset: 16, format: 'uint32' },
  ],
};

/**
 * As limbs.bin has a length of wood: either end with its radius, then the species, and which way each
 * end is cut. See joinLimbs.
 */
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
export const FRONDS = 84;

/** How long the fronds of a date palm are that go this far out, in metres. */
const frondLength = (reach: number) => reach * 1.12;
/** How far under its highest leaf they all come from. */
export const headDrop = (reach: number) => 0.82 * frondLength(reach);

/** How far a frond has come over by its tip. In step with frondVertex. */
const ARCH = 0.6;

/** The heads of the date palms, and then of the fan palms. */
export function growFronds({ palms, fanPalms }: PlaceMap) {
  const state = mulberry32.create(9);
  const roll = () => mulberry32.sample(state);
  const fronds = new Float32Array((palms.length + fanPalms.length) * FRONDS * 8);
  let at = 0;
  for (const [x, y, z, height, reach, depth] of palms) {
    const turn = roll() * Math.PI * 2;
    const length = frondLength(reach);
    const drop = headDrop(reach);
    // The lowest that are alive hang to where the head ends. What is under that is a skirt of dead ones.
    const lowest = ARCH - Math.asin(Math.min(0.93, Math.max(0.1, (depth - drop) / length)));
    const skirt = Math.min(1.5, Math.max(0, depth - drop - 0.93 * length));
    const living = Math.round(FRONDS * (1 - 0.2 * skirt));
    for (let i = 0; i < FRONDS; i++) {
      // Each one grows a golden angle on from the last, and leans out as newer ones push up
      const isDead = i >= living;
      const age = Math.min(1, i / (living - 1));
      const under = isDead ? (i - living + 1) / (FRONDS - living) : 0;
      const rise = isDead ? -0.75 - 0.3 * under : 1.45 - (1.45 - lowest) * age ** 0.92;
      fronds.set(
        [
          x,
          y + height - drop - under * skirt,
          z,
          turn + i * 2.39996 + (roll() - 0.5) * 0.2,
          rise + (roll() - 0.5) * 0.16,
          length * (0.92 + 0.12 * roll()) * (0.9 + 0.1 * Math.min(1, age * 4)),
          roll(),
          // The oldest go brown from the tip before they die
          isDead ? 1 : (0.35 * Math.max(0, age - 0.75)) / 0.25,
        ],
        at
      );
      at += 8;
    }
  }
  for (const [x, y, z, height] of fanPalms) {
    for (let i = 0; i < FRONDS; i++) {
      // Two in three are alive, from upright to a little under level. The rest hang down on the trunk.
      const age = i / (FRONDS - 1);
      const isDead = age > 0.66;
      const drop = isDead ? (age - 0.66) / 0.34 : age / 0.66;
      const rise = isDead ? -0.95 - 0.5 * drop : 1.45 - 2.0 * drop ** 0.9;
      const heading = i * 2.39996 + (roll() - 0.5) * 0.3;
      const down = 1.75 + (isDead ? 0.25 + 0.75 * drop : 0.35 * drop);
      // How long its stalk is, less than nothing for it to be known as a fan
      const stalk = isDead ? 0.35 + 0.25 * roll() : (0.75 + 0.35 * roll()) * Math.min(1, 0.55 + drop);
      fronds.set(
        [
          x,
          y + height - down,
          z,
          heading,
          rise + (roll() - 0.5) * 0.2,
          -stalk,
          roll(),
          isDead ? 1 : 0,
        ],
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

/** A direction in twelve bits. In step with cutOf in plants.wgsl. */
function packWay(x: number, y: number, z: number) {
  const size = Math.abs(x) + Math.abs(y) + Math.abs(z);
  let [u, v] = [x / size, z / size];
  if (y < 0) [u, v] = [(1 - Math.abs(v)) * (u < 0 ? -1 : 1), (1 - Math.abs(u)) * (v < 0 ? -1 : 1)];
  // Never nought, which is for an end that is cut square
  const step = (share: number) => 1 + Math.round((share * 0.5 + 0.5) * 62);
  return step(u) | (step(v) << 6);
}

/** Limbs as LIMB_LAYOUT has them, in numbers of two bytes. */
export const LIMB_WORDS = 10;
/** The thinnest limb whose joints anybody sees, in the units of LIMB_LAYOUT. */
const JOINED = 0.025 * 8192;
/** The cosine of the sharpest turn that two limbs are joined at. Past it one comes out of the side of the other. */
const TURN = 0.2;

/**
 * Cuts the ends of limbs that go on from one another halfway between the ways they go, so that they
 * meet all the way round and a trunk bends with no notch in it. The cuts go in what is left of the
 * last two words of each, twelve bits to an end.
 */
export function joinLimbs(words: Uint16Array) {
  const count = words.length / LIMB_WORDS;
  const spot = (at: number) => (words[at]! * 65536 + words[at + 1]!) * 65536 + words[at + 2]!;
  // The thickest that begins at each place
  const begins = new Map<number, number>();
  for (let at = 0; at < words.length; at += LIMB_WORDS) {
    if (words[at + 3]! < JOINED) continue;
    const other = begins.get(spot(at));
    if (other === undefined || words[other + 3]! < words[at + 3]!) begins.set(spot(at), at);
  }
  const way = (at: number): [number, number, number] => {
    const x = (words[at + 4]! - words[at]!) / 64;
    const y = (words[at + 5]! - words[at + 1]!) / 256;
    const z = (words[at + 6]! - words[at + 2]!) / 64;
    const length = Math.hypot(x, y, z) || 1;
    return [x / length, y / length, z / length];
  };
  for (let i = 0; i < count; i++) {
    const at = i * LIMB_WORDS;
    const next = begins.get(spot(at + 4));
    if (next === undefined || next === at) continue;
    const [a, b] = [way(at), way(next)];
    if (a[0] * b[0] + a[1] * b[1] + a[2] * b[2] < TURN) continue;
    const cut = packWay(a[0] + b[0], a[1] + b[1], a[2] + b[2]);
    // The far end of one is in the upper twelve of the 24 bits over its species, the near end of the other in the lower
    words[at + 9] = (words[at + 9]! & 0x000f) | (cut << 4);
    words[next + 8] = (words[next + 8]! & 0x00ff) | ((cut & 0xff) << 8);
    words[next + 9] = (words[next + 9]! & 0xfff0) | (cut >> 8);
  }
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
