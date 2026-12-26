/// <reference types="node" />
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { gzipSync } from 'node:zlib';
import { vec3 } from 'math';
import { writeColumns } from '../scripts/columns.ts';
import { readChild } from '../src/frontends/webgpu/meshes/child.ts';
import { readColumns } from '../src/place/columns.ts';
import type { LimbColumns } from '../src/place/limbs.ts';
import { joinRecords, loadGrowth, type PlaceMap } from '../src/place/load.ts';
import { SPECIES } from '../src/place/species.ts';
import { readPlace, readPlaceFile } from './place.ts';

const unpack = (file: Uint8Array) => [...readColumns(new Uint8Array(file).buffer)];

/** All the trees, the nearest first. */
async function readTrees(place: PlaceMap) {
  const { near, far } = loadGrowth(readPlaceFile, place);
  const parts = [(await near).trees, (await far).trees];
  return {
    leaves: joinRecords(parts.map(({ leaves }) => leaves)),
    limbs: joinRecords(parts.map(({ limbs }) => limbs)),
  };
}

await test('columns come back as they were, whatever they are guessed from', () => {
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (const bytes of [1, 2] as const) {
    const most = 256 ** bytes;
    // As rough as can be, so that every way of being off comes up, and sums go past either end
    const first = Array.from({ length: 600 }, () => Math.floor(random() * most));
    const second = Array.from({ length: 600 }, (_, i) => (i % 2 ? 0 : most - 1));
    for (const guess of [
      ['none'],
      ['before', 1],
      ['before', 3],
      ['around', 20],
      ['beside', 0],
    ] as const) {
      const file = writeColumns([
        { values: first, bytes, guesses: [['none']] },
        { values: second, bytes, guesses: [[...guess]] },
      ]);
      const [a, b] = unpack(file);
      assert.deepEqual([...a!], first);
      assert.deepEqual([...b!], second, `${guess.join(' ')} of ${bytes} bytes`);
    }
  }
});

await test('the trees have a record for each that the survey counts', async () => {
  const place = await readPlace();
  const { leaves, limbs } = await readTrees(place);
  for (const [{ columns, blocks }, surveyed] of [
    [leaves, place.leaves],
    [limbs, place.limbs],
  ] as const) {
    const count = surveyed.reduce((sum, [, , n]) => sum + n, 0);
    for (const column of columns) assert.equal(column.length, count);
    const counts = (list: typeof surveyed) => new Map(list.map(([block, , n]) => [block, n]));
    assert.deepEqual(new Map([...counts(blocks)].sort(([a], [b]) => a - b)), counts(surveyed));
  }
  assert.equal(place.damp!.data.length, place.damp!.width * place.damp!.height * 4);
  assert.ok(place.damp!.data.some((v) => v > 250));
  const { skyline, picture } = place.hills!;
  assert.equal(skyline.length, picture.width);
  assert.equal(picture.data.length, picture.width * picture.height * picture.channels);
});

await test('wood goes on from where the last length of it ended', async () => {
  const { limbs } = await readTrees(await readPlace());
  const [ax, ay, az, bx, by, bz, foot, tip, kind] = limbs.columns as LimbColumns;
  let on = 0;
  for (let i = 0; i < kind.length; i++) {
    assert.ok(kind[i]! < SPECIES.length);
    // 32 steps to a metre
    const long = Math.hypot(bx[i]! - ax[i]!, by[i]! - ay[i]!, bz[i]! - az[i]!) / 32;
    assert.ok(long < 18 || SPECIES[kind[i]!] === 'wire', `${long} m in one length`);
    assert.ok(foot[i]! > 0 && tip[i]! >= 0);
    if (bx[i] === ax[i + 1] && by[i] === ay[i + 1] && bz[i] === az[i + 1]) on++;
  }
  assert.ok(on > kind.length * 0.4);
});

await test('no bough has an elbow', async () => {
  const { limbs } = await readTrees(await readPlace());
  const [ax, ay, az, bx, by, bz, , , kind, tree] = limbs.columns as LimbColumns;
  const wayOf = (i: number) => {
    const way = [bx[i]! - ax[i]!, by[i]! - ay[i]!, bz[i]! - az[i]!] as const;
    return way.map((v) => v / Math.hypot(...way)) as [number, number, number];
  };
  let [joints, sharp] = [0, 0];
  for (let i = 1; i < kind.length; i++) {
    const goesOn =
      tree[i] === tree[i - 1] && ax[i] === bx[i - 1] && ay[i] === by[i - 1] && az[i] === bz[i - 1];
    if (!goesOn || ['pole', 'wire'].includes(SPECIES[kind[i]!]!)) continue;
    joints++;
    if (vec3.dot(wayOf(i), wayOf(i - 1)) < Math.cos((50 * Math.PI) / 180)) sharp++;
  }
  assert.ok(joints > 1e4);
  // Where a trunk parts, one of the ways on is first in the file, and may well leave at an angle
  assert.ok(sharp < 0.005 * joints, `${sharp} of ${joints} turn sharply`);
});

await test('every branch comes out of another or the ground, and tapers off', async () => {
  const place = await readPlace();
  const { limbs } = await readTrees(place);
  const [ax, ay, az, bx, by, bz, foot, tip, kind] = limbs.columns as LimbColumns;
  const isWood = (i: number) => !['pole', 'wire', 'fanPalm'].includes(SPECIES[kind[i]!]!);
  const start = (i: number) => [ax[i]! / 32, ay[i]! / 32, az[i]! / 32] as const;
  const end = (i: number) => [bx[i]! / 32, by[i]! / 32, bz[i]! / 32] as const;
  const starts = new Set(kind.keys().map((i) => start(i).join()));
  const ends = new Set(kind.keys().map((i) => end(i).join()));
  // Which limbs are in each two metres of ground
  const cells = new Map<string, Set<number>>();
  const cellOf = (x: number, z: number) => `${Math.floor(x / 2)},${Math.floor(z / 2)}`;
  for (const i of kind.keys()) {
    const [a, b] = [start(i), end(i)];
    const pieces = Math.ceil(vec3.distance([...a], [...b])) + 1;
    for (let k = 0; k <= pieces; k++) {
      const p = vec3.lerp([0, 0, 0], [...a], [...b], k / pieces);
      const key = cellOf(p[0], p[2]);
      if (!cells.has(key)) cells.set(key, new Set());
      cells.get(key)!.add(i);
    }
  }
  const { west, north } = place.area;
  let [branches, astray, blunt] = [0, 0, 0];
  for (const i of kind.keys()) {
    if (!isWood(i)) continue;
    // Millimeters and a few, against 32 steps to a metre
    if (!starts.has(end(i).join()) && tip[i]! > 0.35 * foot[i]! && tip[i]! > 9) blunt++;
    const p = start(i);
    if (ends.has(p.join())) continue;
    if (p[1] - 10 < place.groundHeight(west + p[0], north + p[2]) + 0.4) continue;
    branches++;
    const isHeld = [-1, 0, 1].some((dx) =>
      [-1, 0, 1].some((dz) =>
        [...(cells.get(cellOf(p[0] + 2 * dx, p[2] + 2 * dz)) ?? [])].some((j) => {
          if (j === i) return false;
          const a = start(j);
          const run = end(j).map((v, k) => v - a[k]!);
          const long = run.reduce((sum, v) => sum + v * v, 0) || 1;
          const t = run.reduce((sum, v, k) => sum + v * (p[k]! - a[k]!), 0) / long;
          const along = Math.max(0, Math.min(1, t));
          return Math.hypot(...run.map((v, k) => a[k]! + v * along - p[k]!)) < foot[j]! / 1000 + 0.03;
        })
      )
    );
    if (!isHeld) astray++;
  }
  assert.ok(branches > 1e4);
  assert.ok(astray < 0.002 * branches, `${astray} of ${branches} start in the air`);
  assert.equal(blunt, 0);
});

await test('either child is whole, and as tall as the other', () => {
  const heights = ['child', 'child-light'].map((name) => {
    const file = readFileSync(new URL(`../public/assets/child/${name}.bin`, import.meta.url));
    const { vertices, indices } = readChild(new Uint8Array(file).buffer);
    const count = vertices.length / 6;
    assert.ok(indices.length % 3 === 0 && indices.every((index) => index < count));
    let [low, high] = [Infinity, -Infinity];
    for (let v = 0; v < count; v++) {
      low = Math.min(low, vertices[v * 6 + 1]!);
      high = Math.max(high, vertices[v * 6 + 1]!);
    }
    return high - low;
  });
  assert.ok(Math.abs(heights[0]! - heights[1]!) < 0.01, `${heights.join(' and ')} m`);
});

await test('a phone has little to download before the child is there, and before the first lines are', () => {
  const zipped = (names: string[]) =>
    names.reduce((sum, name) => {
      const file = readFileSync(new URL(`../public/assets/${name}`, import.meta.url));
      return sum + (name.endsWith('.bin') || name.endsWith('.json') ? gzipSync(file) : file).length;
    }, 0) / 1024;
  const place = (names: string[]) => names.map((name) => `place/${name}`);
  const first = zipped(['child/child-light.bin', ...place(['place.json', 'opening.bin'])]);
  const ground = place(['ground.bin', 'cover.bin', 'houses.bin', 'hydrant.bin', 'damp.bin']);
  const lines = zipped([...ground, ...place(['leaves-near.bin', 'limbs-near.bin'])]);
  const later = zipped(place(['leaves-far.bin', 'limbs-far.bin', 'hills.bin', 'tone.webp']));
  assert.ok(first < 190, `${first.toFixed(0)} KB before the child is there`);
  assert.ok(lines < 1450, `${lines.toFixed(0)} KB while the paper is white`);
  assert.ok(later < 2300, `${later.toFixed(0)} KB while it is drawn`);
});
