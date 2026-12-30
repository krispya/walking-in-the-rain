import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { vec3 } from 'math';
import { EVERYTHING, LINES, RUNNING, walkedAt } from '../src/painting/config.ts';
import { createPhysics } from '../src/physics/context.ts';
import { loadGrowth, readPlanting } from '../src/flora/load.ts';
import { clearance, findNearby } from '../src/flora/nearby.ts';
import { findOpening, loadOpening, loadWhole, OPENING } from '../src/place/load.ts';
import { IsEdge } from '../src/place/traits.ts';
import { IsPlayer } from '../src/player/traits.ts';
import { runSchedule } from '../src/schedule.ts';
import { Transform } from '../src/spatial/traits.ts';
import { createBreather, finish, workInSpells } from '../src/stream/breather.ts';
import { START } from '../src/walk/config.ts';
import { Walk } from '../src/walk/traits.ts';
import { fillWorld, openWorld } from '../src/world.ts';
import { readPlace, readPlaceFile } from './place.ts';

await test('the ground at the start of the walk is the same before the rest of it is here', async () => {
  const place = await loadOpening(readPlaceFile);
  const before = place.heights.slice();
  await loadWhole(readPlaceFile, place);
  const { columns, rows } = place.area;
  const { i, j, wide, deep } = findOpening(place);
  for (const [x, z] of place.route.slice(0, OPENING.ahead)) {
    const [u, v] = [x - place.area.west - i, z - place.area.north - j];
    assert.ok(u > 20 && v > 20 && u < wide - 20 && v < deep - 20, 'the walk leaves it too soon');
  }
  let [most, furthest] = [0, 0];
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      const off = Math.abs(before[row * columns + column]! - place.heights[row * columns + column]!);
      const isIn = column >= i && column < i + wide && row >= j && row < j + deep;
      if (isIn) most = Math.max(most, off);
      else furthest = Math.max(furthest, off);
    }
  }
  assert.ok(most < 0.003, `${most} m out where the walk begins`);
  assert.ok(furthest < 8, `${furthest} m out elsewhere`);
});

await test('several pieces of work can share a breather, and each is done in the end', async (t) => {
  const breathe = createBreather();
  function* work(steps: number) {
    for (let i = 0; i < steps; i++) {
      const until = performance.now() + 1;
      while (performance.now() < until);
      yield;
    }
    return steps;
  }
  const late = new Promise<never>((_, reject) => {
    const timer = setTimeout(() => reject(new Error('one of them never went on')), 5000);
    t.after(() => clearTimeout(timer));
  });
  const all = Promise.all([20, 33, 50].map((steps) => workInSpells(work(steps), breathe)));
  assert.deepEqual(await Promise.race([all, late]), [20, 33, 50]);
});

await test('the child walks on from the first of the ground to the rest, whenever that comes', async (t) => {
  const place = await loadOpening(readPlaceFile);
  const world = openWorld(await createPhysics(), place);
  t.after(() => world.destroy());
  const player = world.queryFirst(IsPlayer)!;
  let now = 0;
  const run = (seconds: number) => {
    for (let i = 0; i < seconds * 60; i++) {
      runSchedule(world, (now += 1000 / 60));
      const [x, y, z] = player.get(Transform)!.position;
      const off = y - place.floorHeight(x, z);
      assert.ok(Math.abs(off) < 0.25, `the child is ${off} m off the ground at ${x}, ${z}`);
    }
  };
  run(20);
  assert.ok(world.query(IsEdge).length > 0);
  finish(fillWorld(world, await loadWhole(readPlaceFile, place)));
  assert.equal(world.query(IsEdge).length, 0);
  run(110);
  assert.ok(
    world.get(Walk)!.along > START + OPENING.ahead,
    'the child did not get past the first of it'
  );
});

await test('nobody ever sees that a tree is missing', async () => {
  const place = await readPlace();
  const nearby = findNearby(place);
  const flora = readPlanting(place);
  const { trees } = await loadGrowth(readPlaceFile, place).far;
  const missing = [
    ...flora.leaves.filter((block) => !nearby.leaves(block)),
    ...flora.limbs.filter((block) => !nearby.limbs(block)),
  ];
  const { west, north } = place.area;
  const ends: [x: number, z: number, wide: number][] = [];
  const [x, , z, , size] = trees.leaves.columns;
  for (let i = 0; i < x!.length; i += 3)
    ends.push([west + x![i]! / 16, north + z![i]! / 16, size![i]! * 0.02]);
  const [ax, , az, bx, , bz] = trees.limbs.columns;
  for (let i = 0; i < ax!.length; i++) {
    ends.push([west + ax![i]! / 32, north + az![i]! / 32, 0.3]);
    ends.push([west + bx![i]! / 32, north + bz![i]! / 32, 0.3]);
  }
  for (let along = 0; along <= 60; along += 4) {
    const spot = place.pointAt(along);
    const clear = clearance(place, missing, ...spot);
    let nearest = Infinity;
    for (const [u, v, wide] of ends)
      nearest = Math.min(nearest, Math.hypot(u - spot[0], v - spot[1]) - wide);
    assert.ok(nearest >= clear, `one is ${nearest} m from ${along} m along, and not ${clear}`);
    // What paint.wgsl makes of so many metres walked: how far off the first line can be
    const lines = (walkedAt(clear) - LINES[0]) / (LINES[1] - LINES[0]);
    const reach = (EVERYTHING ** lines - 1) / RUNNING;
    assert.ok(reach <= nearest + 1e-6, `lines ${reach} m off, and a tree is missing at ${nearest}`);
    if (along === START) assert.ok(clear > 60, `only ${clear} m are clear at the start`);
  }
});

await test('the leaves that come first have the wood that they are on with them', async () => {
  const place = await readPlace();
  const { near, far } = loadGrowth(readPlaceFile, place);
  const { leaves } = (await near).trees;
  const { limbs } = (await far).trees;
  // By the metre, for there are too many to try each with each
  const [ax, ay, az, bx, by, bz, , , kinds, trees] = limbs.columns as Required<typeof limbs.columns>;
  const wood = new Map<string, number[]>();
  const cell = (v: number) => Math.floor(v / 4);
  for (let i = 0; i < kinds!.length; i++) {
    const [a, b] = [
      [ax![i]! / 32, ay![i]! / 32, az![i]! / 32],
      [bx![i]! / 32, by![i]! / 32, bz![i]! / 32],
    ] as [vec3.Vec3, vec3.Vec3];
    const steps = Math.ceil(vec3.distance(a, b) / 0.5) + 1;
    for (let k = 0; k < steps; k++) {
      const [x, y, z] = vec3.lerp([0, 0, 0], a, b, k / steps);
      const key = `${cell(x)},${cell(z)},${kinds![i]},${trees![i]}`;
      if (!wood.has(key)) wood.set(key, []);
      wood.get(key)!.push(x, y, z);
    }
  }
  const [x, y, z, kind, , , , , , tree] = leaves.columns;
  for (let i = 0; i < x!.length; i++) {
    const [u, v, w] = [x![i]! / 16, y![i]! / 16, z![i]! / 16];
    for (const di of [-1, 0, 1]) {
      for (const dj of [-1, 0, 1]) {
        const spots = wood.get(`${cell(u) + di},${cell(w) + dj},${kind![i]},${tree![i]}`) ?? [];
        for (let k = 0; k < spots.length; k += 3) {
          const gap = Math.hypot(spots[k]! - u, spots[k + 1]! - v, spots[k + 2]! - w);
          assert.ok(gap > 4, `a clump at ${u}, ${w} is ${gap} m from wood that comes later`);
        }
      }
    }
  }
});
