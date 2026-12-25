/// <reference types="node" />
import { strict as assert } from 'node:assert';
import { test, type TestContext } from 'node:test';
import type { World } from 'koota';
import { MoveInput } from '../src/input/traits.ts';
import { createPhysics } from '../src/physics/context.ts';
import { Place } from '../src/place/traits.ts';
import { playerActions } from '../src/player/actions.ts';
import { IsPlayer } from '../src/player/traits.ts';
import { runSchedule } from '../src/schedule.ts';
import { Transform } from '../src/spatial/traits.ts';
import { trafficActions } from '../src/traffic/actions.ts';
import { CAR_LENGTH, CAR_WIDTH, LANE, MOST_CARS, PARKED, ROADWAY } from '../src/traffic/config.ts';
import { Car, Drive, Traffic } from '../src/traffic/traits.ts';
import { walkActions } from '../src/walk/actions.ts';
import { Walk } from '../src/walk/traits.ts';
import { createWorld } from '../src/world.ts';
import { readPlace } from './place.ts';

/** Where the walk crosses the street, in metres along the walk. */
const CROSSING = [580, 601] as const;

async function scene(t: TestContext) {
  const world = createWorld(await createPhysics(), await readPlace());
  t.after(() => world.destroy());
  let now = 0;
  runSchedule(world, now);
  const run = (seconds: number, each?: () => void) => {
    for (let i = 0; i < Math.round(seconds * 60); i++) {
      runSchedule(world, (now += 1000 / 60));
      each?.();
    }
  };
  return { world, run };
}

const drives = (world: World) => [...world.query(Drive)].map((car) => car.get(Drive)!);

/** Where the child is from the street, and how far their middle is from the nearest car's side. */
function look(world: World) {
  const [x, , z] = world.queryFirst(IsPlayer)!.get(Transform)!.position;
  const at = world.get(Traffic)!.street.nearest(x, z);
  let clear = Infinity;
  for (const car of world.query(Car, Transform)) {
    const { position, rotation } = car.get(Transform)!;
    const yaw = 2 * Math.atan2(rotation[1], rotation[3]);
    const [dx, dz] = [x - position[0], z - position[2]];
    const side = Math.abs(Math.cos(yaw) * dx - Math.sin(yaw) * dz) - CAR_WIDTH / 2;
    const back = Math.abs(Math.sin(yaw) * dx + Math.cos(yaw) * dz) - CAR_LENGTH / 2;
    clear = Math.min(clear, Math.max(side, back));
  }
  return { ...at, clear };
}

await test('cars go both ways, each on the right, and never into one another', async (t) => {
  const { world, run } = await scene(t);
  walkActions(world).goTo(300);
  const seen = new Set<number>();
  run(90, () => {
    const cars = drives(world);
    assert.ok(cars.length <= MOST_CARS);
    for (const heading of [1, -1]) {
      const lane = cars.filter((car) => car.heading === heading).map((car) => car.along);
      if (lane.length) seen.add(heading);
      lane.sort((a, b) => a - b);
      for (let i = 1; i < lane.length; i++) assert.ok(lane[i]! - lane[i - 1]! > CAR_LENGTH + 1);
    }
  });
  assert.equal(seen.size, 2);
  const { street } = world.get(Traffic)!;
  const place = world.get(Place)!;
  for (const car of world.query(Drive, Transform)) {
    const [x, y, z] = car.get(Transform)!.position;
    const { heading } = car.get(Drive)!;
    assert.ok(Math.abs(street.nearest(x, z).across - LANE * heading) < 0.3);
    assert.ok(Math.abs(y - place.floorHeight(x, z)) < 0.25);
  }
  assert.equal(world.query(Car).length - world.query(Drive).length, PARKED.length);
});

await test('nobody stops for a child on the sidewalk', async (t) => {
  const { world, run } = await scene(t);
  walkActions(world).goTo(CROSSING[1] + 20);
  run(60, () => {
    assert.ok(Math.abs(look(world).across) > ROADWAY);
    for (const { speed } of drives(world)) assert.ok(speed > 8, `slowed down to ${speed}`);
  });
});

await test('cars stop for the child to cross, and then go on', async (t) => {
  const { world, run } = await scene(t);
  let stopped = 0;
  for (let k = 0; k < 6; k++) {
    // Each time with the cars somewhere else
    walkActions(world).goTo(400);
    run(5 + k * 3.7);
    walkActions(world).goTo(CROSSING[0] - 9);
    let hasStopped = false;
    run(45, () => {
      const { across, clear } = look(world);
      if (Math.abs(across) < ROADWAY) assert.ok(clear > 0.9, `a car came within ${clear} m`);
      for (const { speed } of drives(world)) if (speed === 0) hasStopped = true;
    });
    if (hasStopped) stopped++;
    assert.ok(world.get(Walk)!.along > CROSSING[1]);
    run(8);
    for (const { speed } of drives(world)) assert.ok(speed > 8, `still at ${speed}`);
  }
  assert.ok(stopped >= 3, `only stopped ${stopped} times`);
});

await test('the child can stand in the road, and cannot walk through a car', async (t) => {
  const { world, run } = await scene(t);
  const place = world.get(Place)!;
  const { street } = world.get(Traffic)!;
  // In the lane that comes up the street, facing down it
  walkActions(world).goTo(640);
  const [x, z] = street.pointAt(240, -LANE);
  const [ax, az] = street.pointAt(241, -LANE);
  playerActions(world).teleport([x, place.floorHeight(x, z), z], Math.atan2(x - ax, z - az));
  world.set(MoveInput, { y: 0.0001 });
  world.query(Drive).destroyAll();
  trafficActions(world).send(-1, street.length - 290);
  run(12, () => assert.ok(look(world).clear > 2));
  const [car] = drives(world).filter(({ heading, along }) => heading < 0 && along < 290);
  assert.ok(car && car.speed < 0.05 && car.along > 240);

  world.set(MoveInput, { y: 1 });
  let nearest = Infinity;
  run(14, () => {
    nearest = Math.min(nearest, look(world).clear);
  });
  assert.ok(nearest < 0.3 && nearest > 0.1, `${nearest} m from its bumper`);
});
