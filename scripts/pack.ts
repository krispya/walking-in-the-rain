/// <reference types="node" />
// Packs what the other scripts measured and modeled into the files that the app is served with, no
// finer than anyone could see.
//
//   node scripts/pack.ts
//
// Reads scripts/raw, which scripts/build.py, scripts/place/hills.py, scripts/hydrant.py,
// scripts/child.py and scripts/child-light.ts write, and writes public/assets.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { GOES_ON } from '../src/flora/limbs.ts';
import { readPlanting, type Block } from '../src/flora/load.ts';
import { findNearby } from '../src/flora/nearby.ts';
import { SPECIES } from '../src/flora/species.ts';
import { countApart, findOpening, HILLS, OPENING, type Survey } from '../src/place/load.ts';
import { writeColumns, type Plan } from './columns.ts';

const raw = new URL('raw/', import.meta.url);
const assets = new URL('../public/assets/', import.meta.url);
const read = (name: string) => new Uint8Array(readFileSync(new URL(name, raw))).buffer;

function save(name: string, plans: Plan[]) {
  const file = writeColumns(plans);
  mkdirSync(new URL('.', new URL(name, assets)), { recursive: true });
  writeFileSync(new URL(name, assets), file);
  const kilobytes = (size: number) => Math.round(size / 1024);
  console.log(`${name}: ${kilobytes(file.length)} KB, ${kilobytes(gzipSync(file).length)} KB zipped`);
}

const survey = JSON.parse(readFileSync(new URL('place/place.json', assets), 'utf8')) as Survey;
const { columns } = survey.area;
const planting = readPlanting(survey);
const nearby = findNearby(survey);

/** One number of every record, turned into something coarser on the way. */
const field = (words: ArrayLike<number>, stride: number, at: number, coarser = (v: number) => v) =>
  Array.from({ length: words.length / stride }, (_, i) => coarser(words[i * stride + at]!));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const over = (step: number) => (v: number) => Math.round(v / step);

/** Interleaves the bits of a place, so that sorting by it puts neighbors together. */
function placeInLine(x: number, y: number, z: number) {
  let line = 0;
  for (let bit = 15; bit >= 0; bit--)
    line = line * 8 + ((((y >> bit) & 1) << 2) | (((z >> bit) & 1) << 1) | ((x >> bit) & 1));
  return line;
}

/** The records of each block in turn, with those that are near each other close together. */
function sortByPlace(blocks: Block[], [x, y, z]: number[][]) {
  const order: number[] = [];
  for (const [, first, count] of blocks) {
    const line = Array.from({ length: count }, (_, i) => first + i)
      .map((i) => ({ i, at: placeInLine(x![i]!, y![i]!, z![i]!) }))
      .toSorted((a, b) => a.at - b.at || a.i - b.i);
    order.push(...line.map(({ i }) => i));
  }
  return (values: number[]) => order.map((i) => values[i]!);
}

/** Saves the records of the blocks that the walk begins among, and then all the others in a file of their own. */
function saveApart(name: string, blocks: Block[], isNear: (block: Block) => boolean, plans: Plan[]) {
  for (const [part, isWanted] of [
    ['near', isNear],
    ['far', (block: Block) => !isNear(block)],
  ] as const) {
    const order = blocks
      .filter(isWanted)
      .flatMap(([, first, count]) => Array.from({ length: count }, (_, i) => first + i));
    save(
      `place/${name}-${part}.bin`,
      plans.map((plan) => ({ ...plan, values: order.map((i) => plan.values[i]!) }))
    );
  }
}

/** The radius that a limb tapers off to, in millimeters. Poles and wires are as thick at one end as at the other. */
const SHARP = 8;
const TAPERS = new Set(
  SPECIES.flatMap((name, i) => (['fanPalm', 'pole', 'wire'].includes(name) ? [] : [i]))
);

/**
 * Takes the edge off the turns of the limbs. They are followed a meter or two at a time, and each joint
 * goes some way to between the ones before and after it, along with whatever else leaves from there.
 */
function easeLimbs(from: number[][], to: number[][], foot: number[], tip: number[], kind: number[]) {
  const ROUNDS = 3;
  const SHARE = 0.3;
  const keyOf = (end: number[][], i: number) => end.map((axis) => axis[i]).join();
  type Joint = { at: number[]; ends: number[]; starts: number[]; before?: Joint; after?: Joint };
  const joints = new Map<string, Joint>();
  const jointAt = (end: number[][], i: number) => {
    const key = keyOf(end, i);
    if (!joints.has(key)) joints.set(key, { at: end.map((axis) => axis[i]!), ends: [], starts: [] });
    return joints.get(key)!;
  };
  const limbs = foot.map((_, i) => {
    const [a, b] = [jointAt(from, i), jointAt(to, i)];
    if (TAPERS.has(kind[i]!)) {
      a.starts.push(i);
      b.ends.push(i);
    }
    return [a, b] as const;
  });
  for (const joint of joints.values()) {
    if (joint.ends.length !== 1) continue;
    const from = joint.ends[0]!;
    // Whatever is about as thick goes on from it, and the rest are branches
    const on = joint.starts.toSorted((i, j) => foot[j]! - foot[i]!)[0];
    if (on === undefined || foot[on]! < 0.72 * tip[from]!) continue;
    joint.before = limbs[from]![0];
    joint.after = limbs[on]![1];
  }
  for (let round = 0; round < ROUNDS; round++) {
    const eased = [...joints.values()].map(({ at, before, after }) => {
      if (!before || !after) return at;
      const gap = (to: Joint) => Math.hypot(...at.map((v, k) => v - to.at[k]!));
      const along = gap(before) / (gap(before) + gap(after) || 1);
      return at.map((v, k) => v + SHARE * (mix(before.at[k]!, after.at[k]!, along) - v));
    });
    for (const [i, joint] of [...joints.values()].entries()) joint.at = eased[i]!;
  }
  for (const [i, [a, b]] of limbs.entries()) {
    for (const k of [0, 1, 2]) {
      from[k]![i] = Math.round(a.at[k]!);
      to[k]![i] = Math.round(b.at[k]!);
    }
  }
}

/**
 * Which bough each limb comes from that does not start where another ends, and how far along it. They
 * start inside one or a little beside it.
 */
function findRoots(from: number[][], to: number[][], foot: number[], kind: number[]) {
  const CUBE = 1.5;
  /** How far beside it a bough can be, in meters. */
  const GAP = 0.3;
  type Spot = [number, number, number];
  const spot = (end: number[][], i: number) => end.map((axis) => axis[i]! / 32) as Spot;
  const cube = (p: Spot) => p.map((v) => Math.floor(v / CUBE)).join();
  const ends = new Map(foot.map((_, i) => [to.map((axis) => axis[i]).join(), i]));
  const roots = new Map<number, { bough: number; along: number }>();
  /** Whether a limb comes from another in the end. The foot of a trunk is close to much that grows on it. */
  const comesFrom = (limb: number, other: number) => {
    for (let at: number | undefined = limb, k = 0; at !== undefined && k < 400; k++) {
      if (at === other) return true;
      const before: number | undefined = ends.get(from.map((axis) => axis[at!]).join());
      at = before === undefined || before === at ? roots.get(at)?.bough : before;
    }
    return false;
  };
  // Which limbs pass through each cube
  const cubes = new Map<string, Set<number>>();
  for (const i of foot.keys()) {
    const [a, b] = [spot(from, i), spot(to, i)];
    const pieces = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) / 0.5) + 1;
    for (let k = 0; k <= pieces; k++) {
      const key = cube(a.map((v, axis) => v + ((b[axis]! - v) * k) / pieces) as Spot);
      if (!cubes.has(key)) cubes.set(key, new Set());
      cubes.get(key)!.add(i);
    }
  }
  for (const i of foot.keys()) {
    if (!TAPERS.has(kind[i]!) || ends.has(from.map((axis) => axis[i]).join())) continue;
    const p = spot(from, i);
    let least = GAP;
    for (let n = 0; n < 27; n++) {
      const around = [n % 3, Math.floor(n / 3) % 3, Math.floor(n / 9)];
      const key = cube(p.map((v, k) => v + (around[k]! - 1) * CUBE) as Spot);
      for (const j of cubes.get(key) ?? []) {
        if (j === i || kind[j] !== kind[i] || foot[j]! < foot[i]! * 0.7) continue;
        const a = spot(from, j);
        const run = spot(to, j).map((v, k) => v - a[k]!);
        const long = run.reduce((sum, v) => sum + v * v, 0) || 1;
        const t = run.reduce((sum, v, k) => sum + v * (p[k]! - a[k]!), 0) / long;
        const along = Math.max(0, Math.min(1, t));
        const off = Math.hypot(...run.map((v, k) => a[k]! + v * along - p[k]!));
        const gap = off - foot[j]! / 1000;
        if (gap < least && !comesFrom(j, i)) {
          least = gap;
          roots.set(i, { bough: j, along });
        }
      }
    }
  }
  return roots;
}

const plain: Plan['guesses'] = [['none'], ['before', 1]];

// ---- The height of the ground, in steps of two millimeters. What somebody walks on before that is here is
// a file of its own: a point every few meters, and all of them where the walk begins
{
  const heights = Array.from(new Uint16Array(read('place/ground.bin')), over(2));
  save('place/ground.bin', [{ values: heights, bytes: 2, guesses: [['around', columns]] }]);
  const { i, j, wide, deep } = findOpening(survey);
  const [across, down] = [countApart(columns), countApart(survey.area.rows)];
  const heightAt = (x: number, z: number) =>
    heights[Math.min(survey.area.rows - 1, z) * columns + Math.min(columns - 1, x)]!;
  const broad = Array.from({ length: across * down }, (_, k) =>
    heightAt((k % across) * OPENING.apart, Math.floor(k / across) * OPENING.apart)
  );
  const full = Array.from({ length: wide * deep }, (_, k) =>
    heightAt(i + (k % wide), j + Math.floor(k / wide))
  );
  save('place/opening.bin', [
    { values: broad.map(over(OPENING.coarse)), bytes: 2, guesses: [['around', across]] },
    { values: full, bytes: 2, guesses: [['around', wide]] },
  ]);
}

// ---- The maps: how far inside the edge of each thing, a byte to a point, then how green, how shady and
// how thick with grass
const cover = new Uint8Array(read('place/cover.bin'));
const wide = (columns - 1) * 2;
save(
  'place/cover.bin',
  [0, 1, 2, 3].map((k) => ({
    values: field(cover, 4, k),
    bytes: 1,
    guesses: [
      ['around', wide],
      ['before', 1],
      ['before', wide],
    ],
  }))
);
const damp = new Uint8Array(read('place/damp.bin'));
save(
  'place/damp.bin',
  [0, 1, 2, 3].map((k) => ({
    // From 0 to 63, which the most of any still has to fit in, and the grass in fewer steps, as no two
    // blades of it are alike. Textures hold two bytes to a point or four, but not three, so there is
    // nothing in the last.
    values: field(damp, 3, k % 3, (v) => {
      if (k === 3) return 0;
      return k === 2 ? Math.round(v / 17) * 4 : Math.min(63, Math.round(v / 4));
    }),
    bytes: 1,
    guesses: [['around', columns - 1]],
  }))
);

// ---- The hills: how high the skyline is, in steps too small to see, and then a picture
// of how light and how far they are, where an oak stands and how misty it is, in no more steps than show
{
  const file = read('place/hills.bin');
  const [wide, tall] = new Uint32Array(file, 0, 2) as unknown as [number, number];
  const floats = new Float32Array(file, 8);
  const picture = floats.subarray(wide);
  save('place/hills.bin', [
    {
      values: Array.from(floats.subarray(0, wide), (v) => Math.round(v * HILLS.steep)),
      bytes: 2,
      guesses: plain,
    },
    ...[2, 4, 12, 12].map((step, k): Plan => ({
      values: Array.from(picture.subarray(k * wide * tall, (k + 1) * wide * tall), (v) =>
        Math.min(255, Math.round((v * 255) / step) * step)
      ),
      bytes: 1,
      guesses: [['around', wide]],
    })),
  ]);
}

// ---- Clumps of leaves, to the nearest sixteenth of a meter
{
  const words = new Uint16Array(read('place/leaves.bin'));
  const bytes = new Uint8Array(words.buffer);
  const signed = new Int8Array(words.buffer);
  const place = [
    field(words, 8, 0, over(4)),
    field(words, 8, 1, over(16)),
    field(words, 8, 2, over(4)),
  ];
  const sort = sortByPlace(planting.leaves, place);
  const level = (v: number) => Math.round((v * 31) / 255);
  saveApart('leaves', planting.leaves, nearby.leaves, [
    ...place.map((values): Plan => ({ values: sort(values), bytes: 2, guesses: plain })),
    // Its species, how large, which way it faces, how open to the sky, which tree and how far up it
    ...[
      field(bytes, 16, 6),
      field(bytes, 16, 7),
      ...[8, 9, 10].map((at) => field(signed, 16, at, (v) => Math.round(((v + 127) * 31) / 254))),
      field(bytes, 16, 11, level),
      field(bytes, 16, 12),
      field(bytes, 16, 13, level),
    ].map((values): Plan => ({ values: sort(values), bytes: 1, guesses: plain })),
  ]);
}

// ---- Lengths of wood, to the nearest thirty-second of a meter and a millimeter of girth
{
  const words = new Uint16Array(read('place/limbs.bin'));
  const steps = [2, 8, 2];
  const [from, to] = [0, 4].map((end) =>
    steps.map((step, k) => field(words, 10, end + k, over(step)))
  );
  const [foot, tip] = [3, 7].map((at) => field(words, 10, at, over(8)));
  const kind = field(new Uint8Array(words.buffer), 20, 16);
  const roots = findRoots(from!, to!, foot!, kind);
  easeLimbs(from!, to!, foot!, tip!, kind);
  // Each goes along with the bough it is on, once that is where it belongs
  const placed = new Set<number>();
  const putBack = (i: number) => {
    const root = roots.get(i);
    if (!root || placed.has(i)) return;
    placed.add(i);
    putBack(root.bough);
    for (const [k, axis] of from!.entries())
      axis[i] = Math.round(mix(axis[root.bough]!, to![k]![root.bough]!, root.along));
  };
  for (const i of roots.keys()) putBack(i);
  console.log(roots.size, 'limbs put on the boughs they come from');
  // A limb that nothing goes on from tapers off, where the survey only stopped following it
  const joints = new Set(foot!.map((_, i) => from!.map((axis) => axis[i]).join()));
  let loose = 0;
  for (const [i, girth] of foot!.entries()) {
    if (!TAPERS.has(kind[i]!) || joints.has(to!.map((axis) => axis[i]).join())) continue;
    if (tip![i]! > SHARP) loose++;
    tip![i] = Math.min(tip![i]!, Math.max(SHARP, Math.round(girth * 0.3)));
  }
  console.log(loose, 'limbs tapered off');
  // One that the next goes on from is not told where it ends
  for (const [, first, count] of planting.limbs) {
    for (let i = first; i < first + count - 1; i++) {
      if (tip![i] !== foot![i + 1] || to!.some((end, k) => end[i] !== from![k]![i + 1])) continue;
      kind[i]! += GOES_ON;
      tip![i] = foot![i]!;
      for (const [k, end] of to!.entries()) end[i] = from![k]![i]!;
    }
  }
  saveApart('limbs', planting.limbs, nearby.limbs, [
    ...from!.map((values): Plan => ({ values, bytes: 2, guesses: plain })),
    ...to!.map((values, k): Plan => ({ values, bytes: 2, guesses: [['beside', k], ...plain] })),
    { values: foot!, bytes: 2, guesses: plain },
    { values: tip!, bytes: 2, guesses: [['beside', 6], ...plain] },
    { values: kind, bytes: 1, guesses: plain },
    { values: field(new Uint8Array(words.buffer), 20, 17), bytes: 1, guesses: plain },
  ]);
}

// ---- The houses: every corner once, and then the triangles between them
{
  const words = new Uint16Array(read('place/houses.bin'));
  const bytes = new Uint8Array(words.buffer);
  const places = new Map<string, number>();
  const corners: number[][] = [[], [], []];
  // How many corners back from the newest each one is, and 0 for a new one
  const back = Array.from({ length: words.length / 4 }, (_, i) => {
    const corner = words.subarray(i * 4, i * 4 + 3);
    const known = places.get(corner.join());
    if (known !== undefined) return places.size - known;
    places.set(corner.join(), places.size);
    corner.forEach((value, k) => corners[k]!.push(value));
    return 0;
  });
  save('place/houses.bin', [
    ...corners.map((values): Plan => ({ values, bytes: 2, guesses: plain })),
    { values: back, bytes: 2, guesses: plain },
    // What each triangle is of, and the colors of the house
    ...[6, 7].map((at): Plan => ({ values: field(bytes, 24, at), bytes: 1, guesses: plain })),
  ]);
}

// ---- The hydrant, to a tenth of a millimeter
{
  const file = read('street/hydrant.bin');
  const [vertexCount, indexCount] = new Uint32Array(file, 0, 2) as unknown as [number, number];
  const floats = new Float32Array(file, 8, vertexCount * 8);
  const indices = new Uint32Array(file, 8 + vertexCount * 32, indexCount);
  save('place/hydrant.bin', [
    ...[0, 1, 2].map((k): Plan => ({
      values: field(floats, 8, k, (v) => Math.round((v + 2) * 10000)),
      bytes: 2,
      guesses: plain,
    })),
    // Which way it faces, how open it is, and what it is made of
    ...[3, 4, 5].map((k): Plan => ({
      values: field(floats, 8, k, (v) => Math.round(v * 127) + 127),
      bytes: 1,
      guesses: plain,
    })),
    { values: field(floats, 8, 6, (v) => Math.round(v * 255)), bytes: 1, guesses: plain },
    { values: field(floats, 8, 7), bytes: 1, guesses: plain },
    {
      values: indices,
      bytes: 2,
      guesses: [
        ['before', 1],
        ['before', 3],
      ],
    },
  ]);
}

// ---- The child, to a tenth of a millimeter
for (const name of ['child', 'child-light']) {
  const file = read(`child/${name}.bin`);
  const [vertexCount, indexCount] = new Uint32Array(file, 0, 2) as unknown as [number, number];
  const size = vertexCount * 24;
  const floats = new Float32Array(file, 8, size / 4);
  const shorts = new Uint16Array(file, 8, size / 2);
  const bytes = new Uint8Array(file, 8, size);
  const indices = new Uint32Array(file, 8 + size, indexCount);
  // Corners in the order they are used, so that each index is near the last
  const places = new Map<number, number>();
  const used = Array.from(indices, (index) => {
    if (!places.has(index)) places.set(index, places.size);
    return places.get(index)!;
  });
  const order = [...places.keys()];
  const sort = (values: number[]) => order.map((i) => values[i]!);
  save(`child/${name}.bin`, [
    ...[0, 1, 2].map((k): Plan => ({
      values: sort(field(floats, 6, k, (v) => Math.round((v + 2) * 10000))),
      bytes: 2,
      guesses: plain,
    })),
    ...[6, 7, 8, 9].map((k): Plan => ({
      // From -1 to 1 in 254 steps
      values: sort(field(shorts, 12, k, (v) => Math.round(((v << 16) >> 16) / 258) + 127)),
      bytes: 1,
      guesses: plain,
    })),
    ...[20, 21, 22, 23].map((k): Plan => ({
      values: sort(field(bytes, 24, k)),
      bytes: 1,
      guesses: plain,
    })),
    ...[0, 1].map((half): Plan => ({
      values: used.map((index) => (half ? index >>> 16 : index & 65535)),
      bytes: 2,
      guesses: [
        ['before', 1],
        ['before', 2],
        ['before', 3],
        ['before', 6],
      ],
    })),
  ]);
}
