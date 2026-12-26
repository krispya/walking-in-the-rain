/// <reference types="node" />
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { gzipSync } from 'node:zlib';
import { writeColumns } from '../scripts/columns.ts';
import { readChild } from '../src/frontends/webgpu/meshes/child.ts';
import { readColumns } from '../src/place/columns.ts';
import { loadGrowth } from '../src/place/load.ts';
import { readPlace, readPlaceFile } from './place.ts';

const unpack = (file: Uint8Array) => [...readColumns(new Uint8Array(file).buffer)];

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
  const { leaves, limbs } = await loadGrowth(readPlaceFile, place);
  for (const [file, blocks] of [
    [leaves, place.leaves],
    [limbs, place.limbs],
  ] as const) {
    const count = blocks.reduce((sum, [, , n]) => sum + n, 0);
    for (const column of readColumns(file)) assert.equal(column.length, count);
  }
  assert.equal(place.damp!.data.length, place.damp!.width * place.damp!.height * 4);
  assert.ok(place.damp!.data.some((v) => v > 250));
  const { skyline, picture } = place.hills!;
  assert.equal(skyline.length, picture.width);
  assert.equal(picture.data.length, picture.width * picture.height * picture.channels);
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

await test('a phone has little to download before it can draw the child on white paper', () => {
  const zipped = (names: string[]) =>
    names.reduce((sum, name) => {
      const file = readFileSync(new URL(`../public/assets/${name}`, import.meta.url));
      return sum + (name.endsWith('.bin') || name.endsWith('.json') ? gzipSync(file) : file).length;
    }, 0) / 1024;
  const place = (names: string[]) => names.map((name) => `place/${name}`);
  const first = zipped([
    'child/child-light.bin',
    ...place(['place.json', 'ground.bin', 'cover.bin', 'houses.bin', 'hydrant.bin']),
  ]);
  const later = zipped(place(['leaves.bin', 'limbs.bin', 'damp.bin', 'hills.bin', 'tone.webp']));
  assert.ok(first < 900, `${first.toFixed(0)} KB before the first picture`);
  assert.ok(later < 2950, `${later.toFixed(0)} KB while the paper is white`);
});
