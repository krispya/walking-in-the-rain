/// <reference types="node" />
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { aimPart, cutParts } from '../src/frontends/webgpu/soil.ts';
import { TO_SUN } from '../src/frontends/webgpu/sun.ts';
import { readPlace } from './place.ts';

/** As tall as anything that throws a shadow here. */
const TALLEST = 28;

const place = await readPlace();
const { area } = place;

await test('the parts of the ground cover all of it, and none of it twice', () => {
  const [wide, deep] = [area.columns - 1, area.rows - 1];
  const covered = new Uint8Array(wide * deep);
  for (const { left, top, width, height } of cutParts(area)) {
    for (let j = top; j < top + height; j++)
      for (let i = left; i < left + width; i++) covered[j * wide + i]!++;
  }
  assert.ok(covered.every((times) => times === 1));
});

await test('the sun sees all the ground of a part, and whatever could throw a shadow on it', () => {
  const m = new Float32Array(16);
  for (const part of cutParts(area)) {
    aimPart(m, part, place);
    for (let j = 0; j <= 8; j++) {
      for (let i = 0; i <= 8; i++) {
        const x = area.west + part.left + (part.width * i) / 8;
        const z = area.north + part.top + (part.height * j) / 8;
        const y = place.groundHeight(x, z);
        // From the ground up toward the sun, to over the tops of the trees
        for (const far of [0, TALLEST / TO_SUN[1]]) {
          const p = [x + TO_SUN[0] * far, y + TO_SUN[1] * far, z + TO_SUN[2] * far, 1];
          const seen = [0, 1, 2].map((k) => p.reduce((sum, v, c) => sum + v * m[c * 4 + k]!, 0));
          assert.ok(Math.abs(seen[0]!) < 1 && Math.abs(seen[1]!) < 1, `${x} ${z} is to one side`);
          assert.ok(seen[2]! > 0 && seen[2]! < 1, `${x} ${z} is too near or too far`);
        }
      }
    }
  }
});
