/// <reference types="node" />
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { createWorld } from 'koota';
import { Painting } from '../src/painting/traits.ts';
import { Time } from '../src/time/traits.ts';
import { updateTime } from '../src/time/systems.ts';
import { updateSunshine } from '../src/weather/systems.ts';
import { Sunshine } from '../src/weather/traits.ts';

function sky() {
  const world = createWorld();
  world.add(Time, Painting, Sunshine);
  let now = 0;
  updateTime(world, now);
  const run = (seconds: number, each: (out: number) => void) => {
    for (let i = 0; i < seconds * 60; i++) {
      updateTime(world, (now += 1000 / 60));
      updateSunshine(world);
      each(world.get(Sunshine)!.out);
    }
  };
  return { world, run };
}

await test('the sun stays out until the child is painted', () => {
  const { world, run } = sky();
  world.set(Painting, { lines: 1, color: 1, child: 0.6 });
  run(120, (out) => assert.equal(out, 1));
  world.destroy();
});

await test('then it goes in and comes out again, and never at once', () => {
  const { world, run } = sky();
  world.set(Painting, { lines: 1, color: 1, child: 1 });
  let last = 1;
  let since = 0;
  const spells: { isOut: boolean; seconds: number }[] = [];
  let gone = 0;
  run(600, (out) => {
    assert.ok(Math.abs(out - last) < 0.02, `from ${last} to ${out} in one frame`);
    since += 1 / 60;
    if (out > 0.5 !== last > 0.5) {
      spells.push({ isOut: last > 0.5, seconds: since });
      since = 0;
    }
    if (out < 0.01) gone += 1 / 60;
    last = out;
  });
  assert.ok(spells.length > 20, `${spells.length} changes in ten minutes`);
  assert.ok(gone > 60, `gone for ${gone} s of ten minutes`);
  const longest = Math.max(...spells.map(({ seconds }) => seconds));
  assert.ok(longest < 30, `${longest} s without a change`);
  world.destroy();
});

await test('when the rain washes the picture out, the sun comes back slowly', () => {
  const { world, run } = sky();
  world.set(Painting, { lines: 1, color: 1, child: 1 });
  world.set(Sunshine, { drifted: 16 });
  run(1, () => {});
  const before = world.get(Sunshine)!.out;
  assert.ok(before < 0.2, `${before}`);
  world.set(Painting, { child: 0.5 });
  let last = before;
  run(10, (out) => {
    assert.ok(out - last < 0.02);
    last = out;
  });
  assert.ok(last > 0.98);
  world.destroy();
});
