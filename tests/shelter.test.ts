/// <reference types="node" />
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { vec3, type Vec3 } from 'math';
import { faceOf } from '../src/frontends/webgpu/meshes/builder.ts';
import { createShelter, cutUp } from '../src/frontends/webgpu/meshes/shelter.ts';
import type { WholePlace } from '../src/place/load.ts';
import { finish } from '../src/stream/breather.ts';
import { readPlace } from './place.ts';

/** A roof 2.6 m up over the north half of the ground, so far out to the south from a wall at z = 0. */
async function porch(out: number) {
  const corners = [
    [-6, 2.6, -8],
    [6, 2.6, -8],
    [6, 2.6, out],
    [-6, 2.6, out],
  ] as [Vec3, Vec3, Vec3, Vec3];
  const [a, b, c, d] = corners;
  const roof = { kind: 0, tint: 0 };
  const houses = [
    { ...roof, corners: [a, b, c] },
    { ...roof, corners: [a, c, d] },
  ] as WholePlace['houses'];
  return finish(createShelter({ ...(await readPlace()), houses }));
}

await test('it is darker at the back of a porch, the more so higher up', async () => {
  const shelter = await porch(2.5);
  const south: Vec3 = [0, 0, 1];
  const [low, high] = [shelter.openAt([0, 0.2, 0.1], south), shelter.openAt([0, 2.2, 0.1], south)];
  assert.ok(high < 0.35 && low > high, `${low} at the foot of the wall and ${high} at the top`);
  assert.ok(shelter.openOver([0, 0, 1]) < 0.7);
  // Out in the open there is all of the sky, and so there is under mere eaves
  assert.equal(shelter.openAt([20, 1, 0.1], south), 1);
  assert.equal(shelter.openOver([0, 0, 20]), 1);
  assert.equal((await porch(0.5)).openAt([0, 2.2, 0.1], south), 1);
});

await test('a wall faces away from its house, whichever way round its corners go', async () => {
  const shelter = await porch(0.5);
  assert.deepEqual(shelter.outward([0, 1, 0], [0, 0, 1]), [0, 0, 1]);
  assert.deepEqual(shelter.outward([0, 1, 0], [0, 0, -1]).map(Math.abs), [0, 0, 1]);
  assert.ok(shelter.outward([0, 1, 0], [0, 0, -1])[2] > 0);
});

await test('a wall is cut up where the shade changes, with nothing lost or turned over', async () => {
  const shelter = await porch(2.5);
  const wall: Vec3[] = [
    [-9, 0, 0.1],
    [9, 0, 0.1],
    [9, 2.5, 0.1],
  ];
  const areaOf = (a: Vec3, b: Vec3, c: Vec3) =>
    vec3.length(
      vec3.cross(
        vec3.create(),
        vec3.subtract(vec3.create(), b, a),
        vec3.subtract(vec3.create(), c, a)
      )
    ) / 2;
  let [area, count] = [0, 0];
  cutUp(
    wall,
    (p) => shelter.openAt(p, [0, 0, 1]),
    (a, b, c) => {
      count++;
      area += areaOf(a, b, c);
      assert.ok(vec3.dot(faceOf([a, b, c]), faceOf(wall)) > 0.99);
    }
  );
  assert.ok(count > 4, `${count} pieces`);
  assert.ok(Math.abs(area - areaOf(...(wall as [Vec3, Vec3, Vec3]))) < 1e-3);
  // and left as it is where it does not
  count = 0;
  cutUp(
    wall,
    () => 1,
    () => count++
  );
  assert.equal(count, 1);
});
