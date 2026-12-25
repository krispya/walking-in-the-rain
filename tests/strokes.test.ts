/// <reference types="node" />
import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { readChild } from '../src/frontends/webgpu/meshes/child.ts';
import { MOBILE } from '../src/frontends/webgpu/quality.ts';
import { layStrokes, STROKE_LAYOUT } from '../src/frontends/webgpu/strokes.ts';
import { CHILD } from '../src/painting/config.ts';

const file = readFileSync(new URL('../public/assets/child/child-light.bin', import.meta.url));
const child = readChild(file.buffer.slice(file.byteOffset, file.byteOffset + file.length));
const { vertices, indices } = layStrokes(child, MOBILE.brush);
const STRIDE = STROKE_LAYOUT.arrayStride;
const count = vertices.byteLength / STRIDE;
const shorts = new Int16Array(vertices.buffer);
/** One of the four places of a point in metres, and the number with it: see STROKE_LAYOUT. */
const read = (v: number, which: 'here' | 'middle' | 'early' | 'late') => {
  const at = (v * STRIDE) / 2 + ['here', 'middle', 'early', 'late'].indexOf(which) * 4;
  const [x, y, z, last] = [...shorts.subarray(at, at + 4)].map((short) => short / 32767);
  return { at: [x! * 2, y! * 2, z! * 2] as const, last: last! };
};
const owns = Array.from({ length: count }, (_, v) => vertices[(v * STRIDE) / 4 + 11]!);

await test('every stroke is quick, and has been painted before the paint is dry', () => {
  assert.ok(indices.every((v) => v < count));
  // Metres of the walk that it all takes, at the pace of a child who is left to stroll
  const seconds = (CHILD[1] - CHILD[0]) / 0.88;
  assert.ok(seconds < 12, `it takes ${seconds.toFixed(1)} s to paint the child`);
  for (let v = 0; v < count; v++) {
    const begin = read(v, 'early').last;
    const takes = read(v, 'late').last;
    assert.ok(begin >= 0 && begin + takes < 0.9, `point ${v} is late`);
    assert.ok(takes > 0 && takes * seconds < 0.5, `point ${v} is slow`);
  }
});

await test('the child is painted in big strokes, and not many of them', () => {
  const coats = [0, 0];
  for (const own of new Set(owns)) coats[Math.floor(own)]!++;
  assert.ok(coats[0]! > 60 && coats[0]! < 180, `${coats[0]} strokes in the first coat`);
  assert.ok(coats[1]! > 60 && coats[1]! < 180, `${coats[1]} strokes in the second`);
});

await test('strokes lie on the child and leave none of the outside bare', () => {
  const places = Array.from({ length: count }, (_, v) => read(v, 'here').at);
  const normals = new Int16Array(child.vertices.buffer);
  const outside = [];
  for (let v = 0; v < child.vertices.length / 6; v++)
    if (normals[v * 12 + 9]! > 0.4 * 32767) outside.push(child.vertices.subarray(v * 6, v * 6 + 3));
  const isNear = (reach: number, a: ArrayLike<number>, b: ArrayLike<number>) =>
    (a[0]! - b[0]!) ** 2 + (a[1]! - b[1]!) ** 2 + (a[2]! - b[2]!) ** 2 < reach * reach;
  const share = (of: ArrayLike<number>[], on: ArrayLike<number>[], reach: number) => {
    const some = of.filter((_, i) => i % 7 === 0);
    return some.filter((a) => on.some((b) => isNear(reach, a, b))).length / some.length;
  };
  const all = Array.from({ length: child.vertices.length / 6 }, (_, v) =>
    child.vertices.subarray(v * 6, v * 6 + 3)
  );
  const lying = share(places, all, 0.035);
  const painted = share(outside, places, 0.03);
  const covered = share(
    outside,
    places.filter((_, v) => owns[v]! < 1),
    0.03
  );
  // The rest is where the brush goes on a little over an edge
  assert.ok(lying > 0.95, `${(lying * 100).toFixed(1)}% of the paint is on the child`);
  assert.ok(painted > 0.97, `${(painted * 100).toFixed(1)}% of the child is painted`);
  assert.ok(covered > 0.95, `${(covered * 100).toFixed(1)}% of the child is under the first coat`);
});
