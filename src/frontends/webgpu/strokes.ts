import { mat4, vec3, type Vec3 } from 'math';
import { mulberry32 } from 'math/random';
import { UNBIND } from '../../body/bind.ts';
import { partIndex, PARTS, type Part } from '../../body/traits.ts';
import type { Mesh } from './meshes/builder.ts';

/**
 * The brush strokes that the child is painted in, big and few, as in calligraphy. Each is one sweep of a
 * loaded brush down a sleeve or round the hood. It lies on the cloth where it was planned, wraps round
 * it, and moves with whatever part of the child it is on.
 */

/** Bytes to a point. Places are halved, so that all of the child is within one of the middle. */
const STRIDE = 64;
const HALF = 32767 / 2;

export const STROKE_LAYOUT: GPUVertexBufferLayout = {
  arrayStride: STRIDE,
  attributes: [
    // Where it is
    { shaderLocation: 0, offset: 0, format: 'snorm16x4' },
    // The middle of the brush there, and how far along the stroke that is
    { shaderLocation: 1, offset: 8, format: 'snorm16x4' },
    // Two places that the brush was loaded at, with when the stroke begins and how long it takes
    { shaderLocation: 2, offset: 16, format: 'snorm16x4' },
    { shaderLocation: 3, offset: 24, format: 'snorm16x4' },
    // The way out, and which side of the brush it is
    { shaderLocation: 4, offset: 32, format: 'snorm8x4' },
    // How long the stroke is, how wide, and its own number
    { shaderLocation: 5, offset: 36, format: 'float32x3' },
    // What each of the four places moves with
    { shaderLocation: 6, offset: 48, format: 'uint8x4' },
    { shaderLocation: 7, offset: 52, format: 'uint8x4' },
    { shaderLocation: 8, offset: 56, format: 'uint8x4' },
    { shaderLocation: 9, offset: 60, format: 'uint8x4' },
  ],
};

/**
 * The first coat covers the child in as few strokes as it can. The second goes over it with the folds and
 * the light. Sizes are next to those of the sheet, how far apart they are is
 * next to the width, and times are shares of the painting.
 */
const COATS = [
  { wide: 1, long: 1, apart: 0.58, begin: 0.01, end: 0.52, takes: 0.034 },
  { wide: 0.85, long: 0.9, apart: 0.66, begin: 0.46, end: 0.88, takes: 0.026 },
];

/** Points to a square metre of the child, for strokes to be planned from. */
const SPOTS = 4000;
/** What is less open to the air than this is out of the reach of a brush. */
const HIDDEN = 0.12;
/** A gap in the first coat is this many bare points within so many metres of each other. */
const GAP = 3;
const SPECK = 0.03;
/** Metres between the points along a stroke, and how many there are across it. */
const STEP = 0.034;
const RAILS = 5;
/** How far the cloth is looked for, and how far a brush goes on over the edge of it. */
const NEAR = 0.045;
const FOLLOW_THROUGH = 0.034;
/**
 * What each thing is painted with in turn: two strokes that are full to the end, and one that is lifted
 * while it is still going and narrows. A stroke's own number tells them apart.
 */
const KINDS = [0.67, 0.34, 0] as const;
const SWEPT = 0.33;
/** How much of the way that the cloth goes a brush takes up at each point. */
const STEER = 0.35;

/** The materials, in the order of CLOTHES in scripts/child.py, that are painted apart from the rest. */
const [FLEECE, BOOT, SOLE, SKIN, THREAD, KNIT] = [1, 6, 7, 8, 14, 15];

type Sheet = {
  /** How wide the brush is and how far it goes in one sweep, in metres. */
  wide: number;
  long: number;
  /** How far a stroke may turn from the way of the cloth. */
  stray: number;
};

/** In the order that they are painted. */
const SHEETS = {
  back: { wide: 0.17, long: 0.6, stray: 0.3 },
  leftSleeve: { wide: 0.135, long: 0.6, stray: 0.12 },
  rightSleeve: { wide: 0.135, long: 0.6, stray: 0.12 },
  hood: { wide: 0.13, long: 0.66, stray: 0.12 },
  face: { wide: 0.06, long: 0.14, stray: 0.2 },
  hem: { wide: 0.07, long: 0.5, stray: 0.04 },
  leftLeg: { wide: 0.145, long: 0.6, stray: 0.1 },
  rightLeg: { wide: 0.145, long: 0.6, stray: 0.1 },
  leftBoot: { wide: 0.085, long: 0.4, stray: 0.1 },
  rightBoot: { wide: 0.085, long: 0.4, stray: 0.1 },
} satisfies Record<string, Sheet>;
type SheetName = keyof typeof SHEETS;

const BY_PART: Partial<Record<Part, SheetName>> = {
  trunk: 'back',
  head: 'hood',
  leftArm: 'leftSleeve',
  leftForearm: 'leftSleeve',
  rightArm: 'rightSleeve',
  rightForearm: 'rightSleeve',
  leftThigh: 'leftLeg',
  leftShin: 'leftLeg',
  rightThigh: 'rightLeg',
  rightShin: 'rightLeg',
  leftBoot: 'leftBoot',
  rightBoot: 'rightBoot',
};

/** The nape, which strokes arch over from one side of the hood to the other. */
const NAPE = 0.92;

/** Which way a brush goes at a point of a part, not yet flat on the cloth. */
function wayOf(name: SheetName, part: Part, at: Vec3, out: Vec3): Vec3 {
  if (name === 'hood') return [NAPE - at[1], at[0], 0];
  // Round the hem, and round the heel
  if (name === 'hem' || name.endsWith('Boot')) return [out[2], 0, -out[0]];
  if (name !== 'leftSleeve' && name !== 'rightSleeve') return [0, -1, 0];
  // Down the arm, from the joint it hangs by
  const rest = mat4.invert(mat4.create(), UNBIND[partIndex(part)]!)!;
  return [-rest[4]!, -rest[5]!, -rest[6]!];
}

/** A place on the cloth, with the way out of it, the way a brush goes there, and what it moves with. */
type Spot = { at: Vec3; out: Vec3; way: Vec3; skin: number };

/** What a corner of the mesh is painted as. */
function nameSheet(part: Part, cloth: number): SheetName {
  const name = BY_PART[part]!;
  if (cloth === BOOT || cloth === SOLE || cloth === THREAD)
    return name.startsWith('left') ? 'leftBoot' : 'rightBoot';
  if (name === 'hood' && cloth >= SKIN! && cloth < THREAD!) return 'face';
  if (name === 'back' && (cloth === KNIT || cloth === FLEECE)) return 'hem';
  return name;
}

/** Spreads points evenly over the child, sorted by what they are painted as. */
function sortSpots({ vertices, indices }: Mesh, chance: () => number) {
  const shorts = new Int16Array(vertices.buffer);
  const bytes = new Uint8Array(vertices.buffer);
  const words = new Uint32Array(vertices.buffer);
  const normals = shorts.subarray(6);
  const open = (v: number) => shorts[v * 12 + 9]! / 32767;
  const sheets = new Map<SheetName, Spot[]>();
  let owed = 0;
  for (let i = 0; i < indices.length; i += 3) {
    const [a, b, c] = [indices[i]!, indices[i + 1]!, indices[i + 2]!];
    // The brush does not get inside a pocket or a sleeve
    if (open(a) < HIDDEN && open(b) < HIDDEN && open(c) < HIDDEN) continue;
    const along: Vec3 = [0, 0, 0];
    const over: Vec3 = [0, 0, 0];
    for (let axis = 0; axis < 3; axis++) {
      along[axis] = vertices[b * 6 + axis]! - vertices[a * 6 + axis]!;
      over[axis] = vertices[c * 6 + axis]! - vertices[a * 6 + axis]!;
    }
    owed += (vec3.length(vec3.cross(along, along, over)) / 2) * SPOTS;
    for (; owed > 0; owed--) {
      const [r, s] = [Math.sqrt(chance()), chance()];
      const [ofA, ofB, ofC] = [1 - r, r * (1 - s), r * s];
      const at: Vec3 = [0, 0, 0];
      const out: Vec3 = [0, 0, 0];
      for (let axis = 0; axis < 3; axis++) {
        const mix = (from: ArrayLike<number>, stride: number) =>
          from[a * stride + axis]! * ofA +
          from[b * stride + axis]! * ofB +
          from[c * stride + axis]! * ofC;
        at[axis] = mix(vertices, 6);
        out[axis] = mix(normals, 12);
      }
      vec3.normalize(out, out);
      const v = ofA > ofB && ofA > ofC ? a : ofB > ofC ? b : c;
      const made = v * 24 + 20;
      const part = PARTS[bytes[made + 2]! > 127 ? bytes[made]! : bytes[made + 1]!]!;
      const name = nameSheet(part, bytes[made + 3]! & 15);
      const spots = sheets.get(name);
      const spot = {
        at,
        out,
        way: flatten(wayOf(name, part, at, out), out),
        skin: words[v * 6 + 5]!,
      };
      if (spots) spots.push(spot);
      else sheets.set(name, [spot]);
    }
  }
  return sheets;
}

/** Lays a way flat on what faces so. */
function flatten(way: Vec3, out: Vec3) {
  vec3.scaleAndAdd(way, way, out, -vec3.dot(way, out));
  return vec3.normalize(way, way);
}

/** Numbers to a spot in a Cloth. */
const SPOT = 9;

/**
 * One thing to paint. Its spots are in one array, sorted by the cube of space they are in, each as wide as
 * the cloth is looked for. The cubes next to each other along x follow each other.
 */
type Cloth = {
  count: number;
  /** Where each is, the way out and the way along, and what it moves with. */
  spots: Float32Array;
  skins: Uint32Array;
  /** The corner that cubes are counted from, how many there are along x and y, and where each begins. */
  corner: Vec3;
  wide: number;
  tall: number;
  begins: Uint32Array;
};

function layOut(spots: Spot[]): Cloth {
  const corner: Vec3 = [Infinity, Infinity, Infinity];
  const far: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (const { at } of spots) {
    vec3.min(corner, corner, at);
    vec3.max(far, far, at);
  }
  // Room for a cube more on every side, so that there is always one next to it
  const [wide, tall, deep] = [0, 1, 2].map(
    (axis) => Math.floor((far[axis]! - corner[axis]!) / NEAR) + 3
  ) as Vec3;
  for (let axis = 0; axis < 3; axis++) corner[axis]! -= NEAR;
  const cubes = spots.map(({ at }) => {
    const [x, y, z] = [0, 1, 2].map((axis) => Math.floor((at[axis]! - corner[axis]!) / NEAR)) as Vec3;
    return x + wide * (y + tall * z);
  });
  const begins = new Uint32Array(wide * tall * deep + 1);
  for (const cube of cubes) begins[cube + 1]!++;
  for (let i = 1; i < begins.length; i++) begins[i]! += begins[i - 1]!;
  const next = begins.slice();
  const sorted = new Float32Array(spots.length * SPOT);
  const skins = new Uint32Array(spots.length);
  for (const [i, { at, out, way, skin }] of spots.entries()) {
    const to = next[cubes[i]!]!++;
    sorted.set(at, to * SPOT);
    sorted.set(out, to * SPOT + 3);
    sorted.set(way, to * SPOT + 6);
    skins[to] = skin;
  }
  return { count: spots.length, spots: sorted, skins, corner, wide, tall, begins };
}

function pickSpot({ spots, skins }: Cloth, i: number): Spot {
  const three = (from: number): Vec3 => [spots[from]!, spots[from + 1]!, spots[from + 2]!];
  const from = i * SPOT;
  return { at: three(from), out: three(from + 3), way: three(from + 6), skin: skins[i]! };
}

/**
 * Puts a point down on the cloth nearest to it, on the same side, and tells which way the cloth goes
 * there. Nothing where there is none.
 */
function settle(cloth: Cloth, at: Vec3, out: Vec3) {
  const { spots, skins, corner, wide, tall, begins } = cloth;
  const [x, y, z] = at;
  const [outX, outY, outZ] = out;
  const middle: Vec3 = [0, 0, 0];
  const face: Vec3 = [0, 0, 0];
  const way: Vec3 = [0, 0, 0];
  let sum = 0;
  let closest = Infinity;
  let skin = 0;
  const cubeX = Math.floor((x - corner[0]) / NEAR);
  const cubeY = Math.floor((y - corner[1]) / NEAR);
  const cubeZ = Math.floor((z - corner[2]) / NEAR);
  const deep = (begins.length - 1) / (wide * tall);
  const left = Math.max(cubeX - 1, 0);
  const right = Math.min(cubeX + 1, wide - 1);
  if (left > right) return undefined;
  for (let k = Math.max(cubeZ - 1, 0); k <= Math.min(cubeZ + 1, deep - 1); k++) {
    for (let j = Math.max(cubeY - 1, 0); j <= Math.min(cubeY + 1, tall - 1); j++) {
      const row = wide * (j + tall * k);
      const end = begins[row + right + 1]!;
      for (let i = begins[row + left]!; i < end; i++) {
        const s = i * SPOT;
        const dx = spots[s]! - x;
        const dy = spots[s + 1]! - y;
        const dz = spots[s + 2]! - z;
        const away = dx * dx + dy * dy + dz * dz;
        if (away > NEAR * NEAR) continue;
        if (spots[s + 3]! * outX + spots[s + 4]! * outY + spots[s + 5]! * outZ < 0.2) continue;
        const share = (1 - away / (NEAR * NEAR)) ** 2 + 1e-4;
        for (let axis = 0; axis < 3; axis++) {
          middle[axis]! += spots[s + axis]! * share;
          face[axis]! += spots[s + 3 + axis]! * share;
          way[axis]! += spots[s + 6 + axis]! * share;
        }
        sum += share;
        if (away < closest) {
          closest = away;
          skin = skins[i]!;
        }
      }
    }
  }
  if (!sum) return undefined;
  vec3.scale(middle, middle, 1 / sum);
  vec3.normalize(out, face);
  // Down onto the plane of what was found, for a middle alone would pull it back from an edge
  const over = vec3.dot(vec3.subtract(face, at, middle), out);
  vec3.scaleAndAdd(at, at, out, -over);
  return { skin, way, isOver: vec3.squaredDistance(at, middle) > (NEAR * 0.5) ** 2 };
}

/** Turns a way that lies on what faces so. */
function turn(way: Vec3, out: Vec3, angle: number) {
  const side = vec3.cross(vec3.create(), out, way);
  vec3.scale(way, way, Math.cos(angle));
  return vec3.scaleAndAdd(way, way, side, Math.sin(angle));
}

/** Where a brush was loaded, which stays where the cloth ended once it is past that. */
type Load = { at: Vec3; skin: number };
type Step = Spot & { load: Load };
type Rail = { at: Vec3; out: Vec3; skin: number };
type Stroke = {
  path: Step[];
  rails: Rail[][];
  wide: number;
  own: number;
  begin: number;
  takes: number;
};

/**
 * Follows the cloth from a point, or goes back along it. The arm that does it has a turn of its own to
 * one side, and more of it the further it goes.
 */
function follow(cloth: Cloth, from: Spot, reach: number, sign: number, lean: number, bend: number) {
  const path: Step[] = [];
  const at = vec3.clone(from.at);
  const out = vec3.clone(from.out);
  const way = turn(vec3.clone(from.way), out, lean);
  let load: Load = from;
  let { skin } = from;
  let over = 0;
  for (let gone = STEP; gone <= reach && over < FOLLOW_THROUGH; gone += STEP) {
    vec3.scaleAndAdd(at, at, way, STEP * sign);
    const found = settle(cloth, at, out);
    if (found && !found.isOver) {
      ({ skin } = found);
      load = { at: vec3.clone(at), skin };
    } else over += STEP;
    flatten(way, out);
    if (found) {
      const wanted = turn(flatten(found.way, out), out, lean + bend * gone * sign);
      vec3.scale(way, way, 1 - STEER);
      flatten(vec3.scaleAndAdd(way, way, wanted, STEER), out);
    }
    path.push({ at: vec3.clone(at), out: vec3.clone(out), way: vec3.clone(way), skin, load });
  }
  return path;
}

/** Lays the brush down across the way it goes, round whatever is under it. */
function spreadBrush(cloth: Cloth, point: Step, wide: number) {
  const rails: Rail[] = [];
  const middle = (RAILS - 1) / 2;
  rails[middle] = point;
  const step = wide / (RAILS - 1);
  for (const sign of [-1, 1]) {
    const at = vec3.clone(point.at);
    const out = vec3.clone(point.out);
    let { skin } = point;
    for (let i = 1; i <= middle; i++) {
      const side = vec3.cross(vec3.create(), out, point.way);
      vec3.scaleAndAdd(at, at, vec3.normalize(side, side), step * sign);
      const found = settle(cloth, at, out);
      if (found && !found.isOver) ({ skin } = found);
      rails[middle + i * sign] = { at: vec3.clone(at), out: vec3.clone(out), skin };
    }
  }
  return rails;
}

/** What a spot has had of a coat: a stroke near enough that it needs no other, and any paint at all. */
const [PASSED, PAINTED] = [1, 2];

/**
 * Marks the spots that a stroke passes, and those that it really leaves paint on. That is as worked out
 * for every pixel in strokes.wgsl.
 */
function mark(
  cloth: Cloth,
  marks: Uint8Array,
  path: Step[],
  wide: number,
  apart: number,
  own: number
) {
  const { spots, count } = cloth;
  const reach = wide * Math.max(apart, 0.4);
  const least = vec3.clone(path[0]!.at);
  const most = vec3.clone(path[0]!.at);
  for (const { at } of path) {
    vec3.min(least, least, at);
    vec3.max(most, most, at);
  }
  // Round where it is planted and where it ends, and some are thin after most of the way
  const halves = path.map((_, i) => {
    const share = i / (path.length - 1);
    const end = (Math.min(i, path.length - 1 - i) * STEP * 2) / wide;
    const round = 1 - Math.min(1, Math.max(0, (end - 0.3) / 0.5));
    const lift = own < SWEPT ? Math.max(0, (share - 0.6) / 0.4) : 0;
    return (1 - round ** 2) * (wide * 0.43 * (1 - 0.9 * lift ** 2)) ** 2;
  });
  for (let i = 0; i < count; i++) {
    if (marks[i] === (PASSED | PAINTED)) continue;
    const s = i * SPOT;
    const [x, y, z] = [spots[s]!, spots[s + 1]!, spots[s + 2]!];
    if (x < least[0] - reach || y < least[1] - reach || z < least[2] - reach) continue;
    if (x > most[0] + reach || y > most[1] + reach || z > most[2] + reach) continue;
    const [outX, outY, outZ] = [spots[s + 3]!, spots[s + 4]!, spots[s + 5]!];
    for (let k = 0; k < path.length; k++) {
      const { at, out } = path[k]!;
      const away = (at[0] - x) ** 2 + (at[1] - y) ** 2 + (at[2] - z) ** 2;
      if (away > reach * reach || out[0] * outX + out[1] * outY + out[2] * outZ <= 0) continue;
      if (away < (wide * apart) ** 2) marks[i]! |= PASSED;
      if (away < halves[k]!) marks[i]! |= PAINTED;
    }
  }
}

/** Whether what is bare round a spot is wide enough to be seen. */
function isGap({ spots, count }: Cloth, marks: Uint8Array, spot: number) {
  const [x, y, z] = [spots[spot * SPOT]!, spots[spot * SPOT + 1]!, spots[spot * SPOT + 2]!];
  let bare = 0;
  for (let i = 0; i < count && bare < GAP; i++) {
    if (marks[i]! & PAINTED) continue;
    const s = i * SPOT;
    const away = (spots[s]! - x) ** 2 + (spots[s + 1]! - y) ** 2 + (spots[s + 2]! - z) ** 2;
    if (away < SPECK * SPECK) bare++;
  }
  return bare >= GAP;
}

/**
 * Plans every stroke, in the order that they go on. Another seed is another painting of the same child,
 * so it is picked by eye.
 */
export function layStrokes(child: Mesh, seed: number): Mesh {
  const state = mulberry32.create(seed);
  const chance = () => mulberry32.sample(state);
  const sheets = new Map(
    [...sortSpots(child, chance)].map(([name, spots]) => {
      const cloth = layOut(spots);
      return [name, { cloth, marks: new Uint8Array(cloth.count) }];
    })
  );
  const strokes: Stroke[] = [];
  for (const [coat, { wide, long, apart, begin, end, takes }] of COATS.entries()) {
    const isLast = coat === COATS.length - 1;
    const planned: (Stroke & { order: number; isBehind: boolean })[] = [];
    for (const [i, name] of (Object.keys(SHEETS) as SheetName[]).entries()) {
      const found = sheets.get(name);
      if (!found) continue;
      const { cloth, marks } = found;
      const { count, spots } = cloth;
      const sheet: Sheet = SHEETS[name];
      const broad = sheet.wide * wide;
      const reach = sheet.long * long;
      let kind = 0;
      const paint = (start: number) => {
        const spot = pickSpot(cloth, start);
        const lean = (chance() - 0.5) * 2 * sheet.stray;
        const bend = (chance() - 0.5) * 1.6;
        // As much of it each way as there is cloth for
        const half = follow(cloth, spot, reach * (0.4 + 0.2 * chance()), 1, lean, bend);
        const back = follow(cloth, spot, reach - half.length * STEP, -1, lean, bend);
        const ahead = follow(cloth, spot, reach - back.length * STEP, 1, lean, bend);
        const way = turn(vec3.clone(spot.way), spot.out, lean);
        const path = [...back.toReversed(), { ...spot, way, load: spot }, ...ahead];
        // Too short to be a stroke
        if (path.length < 3) return;
        const own = KINDS[kind++ % KINDS.length]! + chance() * 0.32;
        mark(cloth, marks, path, broad, apart, own);
        planned.push({
          path,
          rails: path.map((point) => spreadBrush(cloth, point, broad)),
          wide: broad,
          own: coat + own,
          begin,
          takes,
          // From the top down and across, as a hand works its way over a shape. The last coat goes from
          // the boots up, to end with the broad strokes.
          order: (isLast ? -i : i) * 10 - path[0]!.at[1] * 2 + path[0]!.at[0] * 2,
          isBehind: path.reduce((sum, { out }) => sum + out[2], 0) < path.length * 0.35,
        });
      };
      // The first goes squarely down the back of each thing, where it is seen best
      const orders = Float32Array.from(
        { length: count },
        (_, i) => spots[i * SPOT + 5]! + chance() * 0.5
      );
      const starts = Uint32Array.from(orders.keys()).sort((a, b) => orders[a]! - orders[b]!);
      for (let i = 0; i < count; i++) marks[i]! &= PAINTED;
      if (isLast) for (const start of starts) if (!marks[start]) paint(start);
      for (const start of starts) if (!(marks[start]! & PASSED)) paint(start);
      // Whatever has been missed, but the first coat does not go back for specks
      for (const start of starts)
        if (!(marks[start]! & PAINTED) && (isLast || isGap(cloth, marks, start))) paint(start);
    }
    // Two hands at once, one of them on the side that is hardly ever seen, or the other would seem to stop
    planned.sort((a, b) => a.order - b.order);
    for (const side of [true, false]) {
      const hand = planned.filter(({ isBehind }) => isBehind === side);
      for (const [i, stroke] of hand.entries()) {
        const share = i / Math.max(1, hand.length - 1);
        strokes.push({ ...stroke, begin: begin + (end - begin - takes) * share });
      }
    }
  }
  return bindStrokes(strokes);
}

/** Makes ribbons of them. */
function bindStrokes(strokes: Stroke[]): Mesh {
  const count = strokes.reduce((sum, { path }) => sum + path.length * RAILS, 0);
  const vertices = new Float32Array((count * STRIDE) / 4);
  const words = new Uint32Array(vertices.buffer);
  const shorts = new Int16Array(vertices.buffer);
  const bytes = new Int8Array(vertices.buffer);
  const indices = new Uint32Array(
    strokes.reduce((sum, { path }) => sum + (path.length - 1) * (RAILS - 1) * 6, 0)
  );
  let v = 0;
  let drawn = 0;
  const put = (at: number, place: Vec3, last = 0) => {
    for (let axis = 0; axis < 3; axis++) shorts[at / 2 + axis] = Math.round(place[axis]! * HALF);
    shorts[at / 2 + 3] = Math.round(last * 32767);
  };
  for (const { path, rails, wide, begin, takes, own } of strokes) {
    const long = (path.length - 1) * STEP;
    const early = path[Math.floor(path.length * 0.25)]!.load;
    const late = path[Math.floor(path.length * 0.7)]!.load;
    for (const [i, { load }] of path.entries()) {
      for (const [k, { at, out, skin }] of rails[i]!.entries()) {
        const to = v * STRIDE;
        put(to, at);
        put(to + 8, load.at, i / (path.length - 1));
        put(to + 16, early.at, begin);
        put(to + 24, late.at, takes);
        for (let axis = 0; axis < 3; axis++) bytes[to + 32 + axis] = Math.round(out[axis]! * 127);
        bytes[to + 35] = Math.round(((k / (RAILS - 1)) * 2 - 1) * 127);
        vertices[to / 4 + 9] = long;
        vertices[to / 4 + 10] = wide;
        vertices[to / 4 + 11] = own;
        words[to / 4 + 12] = skin;
        words[to / 4 + 13] = load.skin;
        words[to / 4 + 14] = early.skin;
        words[to / 4 + 15] = late.skin;
        // Counterclockwise as seen from outside
        const [before, beside] = [v - RAILS, v - 1];
        if (i && k) indices.set([before - 1, beside, before, beside, v, before], drawn);
        if (i && k) drawn += 6;
        v++;
      }
    }
  }
  return { vertices, indices };
}
