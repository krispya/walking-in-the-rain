/// <reference types="node" />
// Packs what the other scripts measured and modeled into the files that the app is served with, no
// finer than anyone could see.
//
//   node scripts/pack.ts
//
// Reads scripts/raw, which scripts/place/build.py, scripts/place/hills.py, scripts/hydrant.py,
// scripts/child.py and scripts/child-light.ts write, and writes public/assets.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { GOES_ON } from '../src/place/limbs.ts';
import {
  countApart,
  findOpening,
  HILLS,
  OPENING,
  type Block,
  type Survey,
} from '../src/place/load.ts';
import { findNearby } from '../src/place/nearby.ts';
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
const nearby = findNearby(survey);

/** One number of every record, turned into something coarser on the way. */
const field = (words: ArrayLike<number>, stride: number, at: number, coarser = (v: number) => v) =>
  Array.from({ length: words.length / stride }, (_, i) => coarser(words[i * stride + at]!));
const over = (step: number) => (v: number) => Math.round(v / step);

/** Interleaves the bits of a place, so that sorting by it puts neighbors together. */
function placeInLine(x: number, y: number, z: number) {
  let line = 0;
  for (let bit = 15; bit >= 0; bit--)
    line = line * 8 + ((((y >> bit) & 1) << 2) | (((z >> bit) & 1) << 1) | ((x >> bit) & 1));
  return line;
}

/** The records of each block in turn, with those that are near each other close together. */
function sortByPlace(blocks: Survey['leaves'], [x, y, z]: number[][]) {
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
  const sort = sortByPlace(survey.leaves, place);
  const level = (v: number) => Math.round((v * 31) / 255);
  saveApart('leaves', survey.leaves, nearby.leaves, [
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
  // One that the next goes on from is not told where it ends
  for (const [, first, count] of survey.limbs) {
    for (let i = first; i < first + count - 1; i++) {
      if (tip![i] !== foot![i + 1] || to!.some((end, k) => end[i] !== from![k]![i + 1])) continue;
      kind[i]! += GOES_ON;
      tip![i] = foot![i]!;
      for (const [k, end] of to!.entries()) end[i] = from![k]![i]!;
    }
  }
  saveApart('limbs', survey.limbs, nearby.limbs, [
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
