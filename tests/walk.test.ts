/// <reference types="node" />
import { strict as assert } from 'node:assert';
import { test, type TestContext } from 'node:test';
import { FIRST_IDLE_DELAY, IDLE_DELAY, LINGER_DELAY } from '../src/actor/traits.ts';
import { partIndex, Pose } from '../src/body/traits.ts';
import { IsActive, View } from '../src/camera/traits.ts';
import { LIFETIME, MOST_FOOTPRINTS } from '../src/footprints/config.ts';
import { Footprint } from '../src/footprints/traits.ts';
import { Guidance, LookInput, MoveInput } from '../src/input/traits.ts';
import { paintingActions } from '../src/painting/actions.ts';
import { LINES } from '../src/painting/config.ts';
import { Painting } from '../src/painting/traits.ts';
import { createPhysics } from '../src/physics/context.ts';
import { Gait, IsPlayer, Look } from '../src/player/traits.ts';
import { runSchedule } from '../src/schedule.ts';
import { Transform } from '../src/spatial/traits.ts';
import { Place } from '../src/place/traits.ts';
import type { WholePlace } from '../src/place/load.ts';
import { soundCreek, traceShore } from '../src/place/roam.ts';
import { finish } from '../src/stream/breather.ts';
import { walkActions } from '../src/walk/actions.ts';
import { PLACES, REST, START } from '../src/walk/config.ts';
import { Walk } from '../src/walk/traits.ts';
import { createWorld } from '../src/world.ts';
import { readPlace } from './place.ts';

async function scene(t: TestContext) {
  const world = createWorld(await createPhysics(), await readPlace());
  t.after(() => world.destroy());
  const player = world.queryFirst(IsPlayer)!;
  let now = 0;
  runSchedule(world, now);
  const run = (seconds: number, each?: () => void) => {
    for (let i = 0; i < Math.round(seconds * 60); i++) {
      runSchedule(world, (now += 1000 / 60));
      each?.();
    }
  };
  return { world, player, run };
}

await test('the walk is on the real ground from end to end', async () => {
  const place = await readPlace();
  assert.ok(place.length > 900 && place.length < 980, `${place.length} m`);
  let last = place.floorHeight(...place.pointAt(0));
  for (let along = 0.5; along < place.length; along += 0.5) {
    const [x, z] = place.pointAt(along);
    const height = place.floorHeight(x, z);
    assert.ok(Math.abs(height - last) < 0.3, `a step of ${height - last} m at ${along} m`);
    assert.ok(place.nearest(x, z, along).across < 1e-6);
    last = height;
  }
  // The footbridge is well over the creek
  const over = Array.from({ length: 60 }, (_, i) => place.pointAt(PLACES.bridge - 20 + i));
  const drop = Math.max(...over.map(([x, z]) => place.floorHeight(x, z) - place.groundHeight(x, z)));
  assert.ok(drop > 2, `the bridge is ${drop} m up`);
});

await test('the child waits a moment, then follows the walk with nobody steering', async (t) => {
  const { world, run } = await scene(t);
  run(FIRST_IDLE_DELAY / 1000 - 0.2);
  assert.ok(!world.has(Guidance));
  let furthest = 0;
  run(60, () => {
    furthest = Math.max(furthest, world.get(Walk)!.across);
  });
  assert.ok(world.get(Walk)!.along > START + 45);
  assert.ok(furthest < 0.9, `strayed ${furthest} m from the middle of the path`);
});

await test('the camera and the boy watch the ground until the color comes in', async (t) => {
  const { world, player, run } = await scene(t);
  // Vertical component of the view direction and of the head's local -Z axis.
  const camera = () => world.queryFirst(View, IsActive)!.get(View)!.viewProjection[7]!;
  const gaze = () => -player.get(Pose)!.matrices[partIndex('head') * 16 + 9]!;
  const opening = camera();
  assert.ok(opening < -0.35);
  run(22, () => {
    assert.ok(Math.abs(camera() - opening) < 0.02);
    assert.ok(gaze() < -0.15);
  });
  assert.ok(world.get(Painting)!.lines > 0 && world.get(Painting)!.color === 0);

  run(28);
  const midway = camera();
  assert.ok(midway > opening + 0.08 && midway < -0.2);
  // The painted sky comes into view above the trees before the boy's coat fills in.
  run(26);
  assert.ok(camera() > 0.03 && gaze() > 0.04);
  run(34);
  assert.ok(camera() > -0.1 && camera() < 0.04);
});

await test('walking by hand keeps the lift until the player tilts the view', async (t) => {
  const { world, player, run } = await scene(t);
  const pitch = () => player.get(Look)!.pitch;
  const start = pitch();
  world.set(MoveInput, { y: 1 });
  paintingActions(world).showStage(2);
  run(0.7);
  assert.ok(pitch() > start + 0.1);
  world.set(LookInput, { dy: 60 });
  run(1 / 60);
  const aimed = pitch();
  run(3);
  assert.ok(world.get(Painting)!.color > 0.95);
  assert.equal(pitch(), aimed);
  paintingActions(world).showStage(3);
  run(3);
  assert.equal(pitch(), aimed);
  walkActions(world).goTo(PLACES.oaks);
  assert.equal(pitch(), aimed);
});

await test('the view leans toward the creek on the left where it runs close by', async (t) => {
  const { world, player, run } = await scene(t);
  const place = world.get(Place)!;
  const leanAt = (along: number) => {
    walkActions(world).goTo(along);
    paintingActions(world).showStage(3);
    let sum = 0;
    let count = 0;
    run(12, () => {
      const ahead = place.yawAt(world.get(Walk)!.along + 5, 4);
      const lean = player.get(Look)!.yaw - ahead;
      sum += lean - Math.PI * 2 * Math.round(lean / (Math.PI * 2));
      count++;
    });
    return sum / count;
  };
  run(2);
  const [byCreek, onStreet] = [leanAt(482), leanAt(740)];
  assert.ok(byCreek > onStreet + 0.08 && byCreek < 0.5, `${byCreek} by it, ${onStreet} away from it`);
});

await test('nothing is in the way, all the way to the palms', async (t) => {
  const { world, player, run } = await scene(t);
  const place = world.get(Place)!;
  let ahead = 0;
  let highest = 0;
  const watch = () => {
    ahead = Math.max(ahead, world.get(Walk)!.along);
    const [x, y, z] = player.get(Transform)!.position;
    highest = Math.max(highest, Math.abs(y - place.floorHeight(x, z)));
  };
  for (let from = START; from < place.length - REST - 1; from += 100) {
    walkActions(world).goTo(from);
    ahead = 0;
    run(130, watch);
    const goal = Math.min(from + 100, place.length - REST - 1);
    assert.ok(ahead > goal, `stuck at ${ahead} m on the way to ${goal} m`);
  }
  assert.ok(highest < 0.3, `${highest} m off the ground`);
});

/** Runs straight off to one side of the walk, for so many seconds. */
function leave(
  { world, player, run }: Awaited<ReturnType<typeof scene>>,
  along: number,
  turn: number
) {
  walkActions(world).goTo(along);
  player.set(Look, { yaw: world.get(Place)!.yawAt(along) + turn });
  world.set(MoveInput, { x: 0, y: 1, sprint: true });
  run(38);
  world.set(MoveInput, { x: 0, y: 0, sprint: false });
  return player.get(Transform)!.position;
}

await test('the child can go down to the creek anywhere along it, and stops at the water', async (t) => {
  const walk = await scene(t);
  const place = walk.world.get(Place) as WholePlace;
  const shore = finish(traceShore(place, soundCreek(place)));
  for (let along = 60; along <= 540; along += 60) {
    const [x, y, z] = leave(walk, along, Math.PI / 2);
    const away = Math.min(...shore.map(([a]) => Math.hypot(a[0] - x, a[2] - z)));
    assert.ok(away < 1.2, `${away} m from the water at ${along} m`);
    const nearest = place.creek.reduce((a, b) =>
      Math.hypot(b[0] - x, b[2] - z) < Math.hypot(a[0] - x, a[2] - z) ? b : a
    );
    assert.ok(place.groundHeight(x, z) > nearest[1] - 0.02, `in the water at ${along} m`);
    assert.ok(Math.abs(y - place.groundHeight(x, z)) < 0.15, `off the ground at ${along} m`);
  }
});

await test('the child can go up to the fence, and not behind it', async (t) => {
  const walk = await scene(t);
  const { fences } = walk.world.get(Place)!;
  for (let along = 155; along <= 535; along += 38) {
    const [x, , z] = leave(walk, along, -Math.PI / 2);
    let away = Infinity;
    for (const { points } of fences) {
      for (let i = 0; i < points.length - 1; i++) {
        const [[ax, , az], [bx, , bz]] = [points[i]!, points[i + 1]!];
        const [dx, dz] = [bx - ax, bz - az];
        const s = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
        away = Math.min(away, Math.hypot(x - ax - dx * s, z - az - dz * s));
      }
    }
    assert.ok(away > 0.1 && away < 0.4, `${away} m from the fence at ${along} m`);
  }
});

await test('left alone by the creek the child looks at it for a while, then finds the way back', async (t) => {
  const walk = await scene(t);
  const { world, run } = walk;
  // The last is on the bank right below the footbridge
  for (const along of [80, 255, 380, 547]) {
    leave(walk, along, Math.PI / 2);
    assert.ok(world.get(Walk)!.isOff);
    run(LINGER_DELAY / 1000 - 1);
    assert.ok(!world.has(Guidance), 'the child did not wait');
    let seconds = 0;
    while (world.get(Walk)!.across > 1.2 || world.get(Walk)!.isOff) {
      run(1);
      assert.ok(++seconds < 120, `lost on the way back to ${along} m`);
    }
  }
});

await test('the child can cut across the grass at the church, out to the street on the far side', async (t) => {
  const walk = await scene(t);
  const { world, player, run } = walk;
  // Straight for the corner by the crossing, and for College Avenue between there and the lot
  for (const [toX, toZ] of [
    [35, -211],
    [80, -211],
    [100, -211],
  ] as const) {
    walkActions(world).goTo(779);
    world.set(MoveInput, { x: 0, y: 1, sprint: true });
    run(60, () => {
      const [x, , z] = player.get(Transform)!.position;
      player.set(Look, { yaw: Math.atan2(x - toX, z - toZ) });
    });
    world.set(MoveInput, { x: 0, y: 0, sprint: false });
    const [x, , z] = player.get(Transform)!.position;
    assert.ok(Math.hypot(x - toX, z - toZ) < 2, `at ${x}, ${z} on the way to ${toX}, ${toZ}`);
    assert.ok(z > -213.5, 'out in the street');
    let seconds = 0;
    while (world.get(Walk)!.across > 1.2) {
      run(1);
      assert.ok(++seconds < 240, `lost on the way back from ${toX}, ${toZ}`);
    }
  }
});

await test('a key takes the walk over, and the child goes on alone after a rest', async (t) => {
  const { world, run } = await scene(t);
  run(4);
  assert.ok(world.has(Guidance));
  world.set(MoveInput, { y: -1 });
  run(0.1);
  assert.ok(!world.has(Guidance));
  world.set(MoveInput, { y: 0 });
  run(IDLE_DELAY / 1000 - 0.2);
  assert.ok(!world.has(Guidance));
  run(0.4);
  assert.ok(world.has(Guidance));
});

await test('a foot stays where it lands until it is lifted, and leaves its print there', async (t) => {
  const { world, player, run } = await scene(t);
  run(12);
  let steps = player.get(Gait)!.steps;
  let landed: number[] | undefined;
  let checked = 0;
  run(8, () => {
    const gait = player.get(Gait)!;
    const { soles } = player.get(Pose)!;
    if (gait.steps !== steps) {
      steps = gait.steps;
      landed = [...soles[steps % 2]!];
      const prints = world.query(Footprint).toArray();
      const newest = prints.map((print) => print.get(Footprint)!).sort((a, b) => a.age - b.age)[0]!;
      assert.ok(Math.hypot(newest.position[0] - landed[0]!, newest.position[2] - landed[2]!) < 1e-3);
      assert.equal(newest.isLeft, steps % 2 === 0);
      return;
    }
    if (!landed) return;
    const [x, , z] = soles[steps % 2]!;
    const slid = Math.hypot(x - landed[0]!, z - landed[2]!);
    assert.ok(slid < 0.035, `a foot slid ${slid} m`);
    checked++;
  });
  assert.ok(checked > 300);
});

await test('footprints wash out before there are too many to draw', async (t) => {
  const { world, run } = await scene(t);
  world.set(MoveInput, { y: 1, sprint: true });
  run(LIFETIME * 1.4);
  const count = world.query(Footprint).length;
  assert.ok(count > 20 && count <= MOST_FOOTPRINTS, `${count} footprints`);
});

await test('the rain washes the picture out at the end, and it begins again', async (t) => {
  const { world, run } = await scene(t);
  run(3);
  const { length } = world.get(Place)!;
  walkActions(world).goTo(length - REST - 4);
  paintingActions(world).showStage(3);
  let washed = false;
  let before = length;
  run(40, () => {
    const { along } = world.get(Walk)!;
    const { color, child } = world.get(Painting)!;
    if (along < before - 100) {
      washed = true;
      assert.ok(color < 0.01 && child < 0.01, 'the walk began again before the paper was white');
    }
    before = along;
  });
  assert.ok(washed);
  const eyes = world.queryFirst(View, IsActive)!.get(View)!.position;
  const [x, z] = world.get(Place)!.pointAt(world.get(Walk)!.along);
  assert.ok(Math.hypot(eyes[0] - x, eyes[2] - z) < 6);
});

await test('walking draws the lines, then the color, and paints the child last', async (t) => {
  const { world, run } = await scene(t);
  const seen: Record<'lines' | 'color' | 'child', number> = { lines: 0, color: 0, child: 0 };
  run(5);
  const start = world.get(Painting)!;
  assert.ok(start.lines === 0 && start.color === 0 && start.child === 0);
  run(110, () => {
    const painting = world.get(Painting)!;
    for (const key of ['lines', 'color', 'child'] as const) {
      if (!seen[key] && painting[key] > 0.5) seen[key] = painting.walked;
    }
  });
  assert.ok(seen.lines < seen.color && seen.color < seen.child);
  assert.ok(world.get(Painting)!.child > 0.98);

  paintingActions(world).showStage(0);
  run(5);
  const { lines, color, child } = world.get(Painting)!;
  assert.ok(lines < 0.05 && color < 0.01 && child < 0.01);
});

await test('the paper stays white until there are trees to paint, however far the child has gone', async (t) => {
  const { world, run } = await scene(t);
  paintingActions(world).hold(0);
  run(30);
  const { along } = world.get(Walk)!;
  const waiting = world.get(Painting)!;
  assert.ok(along > START + LINES[0] + 5, `the child has only gone ${along - START} m`);
  assert.ok(waiting.lines === 0 && waiting.color === 0);

  // It begins with the first lines then, and does not rush to catch up
  paintingActions(world).hold(Infinity);
  run(3);
  const { lines, color } = world.get(Painting)!;
  assert.ok(lines > 0.01 && lines < 0.35, `${lines} of the lines are there`);
  assert.equal(color, 0);
});
