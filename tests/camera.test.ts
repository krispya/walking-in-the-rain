/// <reference types="node" />
import { cameraState } from '@pmndrs/klipp';
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { cameraActions } from '../src/camera/actions.ts';
import { IsActive, Lens, LensState, NoiseOf, ShakenShot, Shot, View } from '../src/camera/traits.ts';
import { MoveInput } from '../src/input/traits.ts';
import { createPhysics } from '../src/physics/context.ts';
import { Place } from '../src/place/traits.ts';
import { playerActions } from '../src/player/actions.ts';
import { Head, IsPlayer } from '../src/player/traits.ts';
import { runSchedule } from '../src/schedule.ts';
import { Transform } from '../src/spatial/traits.ts';
import { walkActions } from '../src/walk/actions.ts';
import { createWorld } from '../src/world.ts';
import { readPlace } from './place.ts';

async function walkingWorld() {
  const world = createWorld(await createPhysics(), await readPlace());
  world.set(MoveInput, { y: 1 });
  let frame = 0;
  const run = (frames: number) => {
    for (let i = 0; i < frames; i++) runSchedule(world, (frame++ * 1000) / 60);
  };
  return { world, run };
}

await test('a camera is moved only by the pieces it was built with', async () => {
  const { world, run } = await walkingWorld();
  try {
    const shot = cameraState.create();
    shot.position = [3, 20, 1];
    const fixed = world.spawn(Shot(shot), ShakenShot, View, Lens({ fov: 40 }), LensState);
    run(120);

    const view = fixed.get(View)!;
    assert.deepEqual([...view.position], [3, 20, 1]);
    assert.deepEqual([...view.rotation], [0, 0, 0, 1]);
    assert.equal(view.fov, (40 * Math.PI) / 180);

    const head = world.queryFirst(IsPlayer)!.get(Head)!.position;
    const eyes = world.queryFirst(View, IsActive)!.get(View)!.position;
    const away = Math.hypot(eyes[0] - head[0], eyes[1] - head[1], eyes[2] - head[2]);
    assert.ok(away > 3.8 && away < 4.8, `the camera is ${away} m from the child`);
  } finally {
    world.destroy();
  }
});

await test('a camera stays on the near side of a hedge, and goes back out past it', async () => {
  const { world, run } = await walkingWorld();
  try {
    const player = world.queryFirst(IsPlayer)!;
    const away = () => {
      const head = player.get(Head)!.position;
      const eyes = world.queryFirst(View, IsActive)!.get(View)!.position;
      return Math.hypot(eyes[0] - head[0], eyes[1] - head[1], eyes[2] - head[2]);
    };
    const turn = (yaw: number) => {
      playerActions(world).teleport(player.get(Transform)!.position, yaw);
      cameraActions(world).face(player, yaw);
      run(150);
    };
    run(1);
    // Beside the white house, with a tall hedge on one side and the street on the other
    walkActions(world).goTo(682);
    world.set(MoveInput, { y: 0 });
    const ahead = world.get(Place)!.yawAt(682);
    turn(ahead + Math.PI / 2);
    const left = away();
    turn(ahead - Math.PI / 2);
    const right = away();
    const [near, far] = [Math.min(left, right), Math.max(left, right)];
    assert.ok(near > 0.8 && near < 3.6, `the hedge lets the camera ${near} m from the child`);
    assert.ok(far > 3.8 && far < 4.8, `the street lets the camera ${far} m from the child`);
  } finally {
    world.destroy();
  }
});

await test('activating a camera takes the screen from the one that had it', async () => {
  const { world, run } = await walkingWorld();
  try {
    const first = world.queryFirst(IsActive)!;
    const second = cameraActions(world).spawnBehind(world.queryFirst(IsPlayer)!);
    run(30);
    // A camera that joins later starts at the head it follows.
    const a = first.get(View)!.position;
    const b = second.get(View)!.position;
    assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) < 0.4);

    cameraActions(world).activate(second);
    assert.deepEqual([...world.query(IsActive)], [second]);
  } finally {
    world.destroy();
  }
});

await test('the noise of a camera goes with it', async () => {
  const { world, run } = await walkingWorld();
  try {
    const camera = world.queryFirst(IsActive)!;
    run(2);
    assert.equal(world.query(NoiseOf(camera)).length, 1);
    camera.destroy();
    assert.equal(world.query(NoiseOf('*')).length, 0);
  } finally {
    world.destroy();
  }
});
