/// <reference types="node" />
import { strict as assert } from 'node:assert';
import { statSync } from 'node:fs';
import { test } from 'node:test';
import { cloudy, createGround, noise } from '../src/frontends/audio/ground.ts';
import { mixRain } from '../src/frontends/audio/mix.ts';
import {
  chooseTake,
  loopSeconds,
  LOOPS,
  SLOT,
  SURFACES,
  takeOffset,
  TAKES,
} from '../src/frontends/audio/samples.ts';
import { createCalls } from '../src/frontends/audio/scape.ts';
import { createSwitch } from '../src/frontends/audio/switch.ts';
import { bubble, emptiness, tap } from '../src/frontends/audio/synth.ts';
import { PLACES } from '../src/walk/config.ts';
import { readPlace } from './place.ts';

const place = await readPlace();

/** A picture that is the same all over. */
const plain = (...color: [number, number, number]) => ({
  width: 4,
  height: 4,
  channels: 4,
  data: Uint8Array.from(Array.from({ length: 16 }, () => [...color, 0]).flat()),
});
const inside = 200;
const outside = 0;

const loudness = (samples: Float32Array) =>
  Math.sqrt(samples.reduce((sum, x) => sum + x * x, 0) / samples.length);

/** How many times a sound crosses zero in its first few milliseconds, as a stand-in for its pitch. */
const crossings = (samples: Float32Array) =>
  samples.subarray(0, 240).reduce((n, x, i, all) => n + (i > 0 && x * all[i - 1]! < 0 ? 1 : 0), 0);

await test('no step is heard twice in a row, and every other take can follow', () => {
  for (let previous = -1; previous < TAKES; previous++) {
    const others = Array.from({ length: TAKES }, (_, i) => i).filter((take) => take !== previous);
    const picks = others.map((_, i) => chooseTake(previous, (i + 0.5) / others.length));
    assert.deepEqual(picks, others);
  }
  assert.equal(takeOffset(3, TAKES * SLOT), 3 * SLOT);
});

await test('puddles are heard where the shader draws them', () => {
  // Read back from noise and cloudy in common.wgsl, run on a GPU
  assert.ok(Math.abs(noise(12.3, -45.6) - 0.68336) < 1e-4);
  assert.ok(Math.abs(cloudy(-301.25, 88.5) - 0.52461) < 1e-4);
});

await test('each step knows what it lands on', () => {
  const [x, z] = place.pointAt(100);
  const on = (...cover: [number, number, number]) =>
    createGround({ ...place, cover: plain(...cover) });
  assert.equal(on(inside, outside, outside).surfaceAt(x, z), 'path');
  assert.equal(on(outside, inside, outside).surfaceAt(x, z), 'paving');
  assert.equal(on(outside, outside, inside).surfaceAt(x, z), 'paving');
  assert.equal(on(outside, outside, outside).surfaceAt(x, z), 'grass');

  const [bx, bz] = place.pointAt(PLACES.bridge);
  const bridge = on(inside, outside, outside);
  assert.equal(bridge.surfaceAt(bx, bz), 'bridge');
  assert.equal(bridge.puddleAt(bx, bz), 0);
});

await test('the rain spreads from the coat to the ground and then into the trees', () => {
  const at = (lines: number, color: number, child: number, canopy = 0) =>
    mixRain({ lines, color, child, canopy, swell: 1 });
  const stages = [at(0, 0, 0), at(1, 0, 0), at(1, 1, 0), at(1, 1, 1)];
  for (const [i, mix] of stages.slice(1).entries()) {
    const before = stages[i]!;
    assert.ok(mix.pavement >= before.pavement && mix.cutoff >= before.cutoff);
    assert.ok(mix.hall <= before.hall && mix.hood >= before.hood);
    assert.ok(mix.width >= before.width && mix.raincoat <= before.raincoat);
  }
  // Even under a tree, the first sound is on the child.
  const paper = at(0, 0, 0, 1);
  assert.ok(paper.raincoat > 0 && paper.hood > 0);
  assert.equal(paper.pavement + paper.leaves, 0);
  assert.ok(paper.width < 0.25);
  const pencil = at(1, 0, 0);
  const open = at(1, 1, 1, 0);
  assert.ok(paper.width < pencil.width && pencil.width < open.width);
  assert.equal(open.width, 1);
  assert.ok(open.raincoat > 0 && open.raincoat < paper.raincoat);
  const under = at(1, 1, 1, 1);
  assert.ok(under.leaves > open.leaves && under.pavement < open.pavement);
});

await test('drops sing higher the smaller they are, and all of them die away', () => {
  assert.ok(crossings(bubble(48000, 0.0012, 0.1)) > 2 * crossings(bubble(48000, 0.0045, 0.1)));
  let seed = 1;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (const sound of [
    bubble(48000, 0.003, 0.1),
    tap(48000, 500, 0.8, random),
    tap(48000, 300, 0.2, random),
    emptiness(48000, 2, random),
  ]) {
    assert.ok(sound.every((x) => Number.isFinite(x) && Math.abs(x) <= 1.6));
    assert.ok(loudness(sound.subarray(-200)) < 0.05 * loudness(sound));
  }
});

await test('rain loops use the whole recording between margins even with decoder padding', () => {
  for (const seconds of [20, 27, 29, 31]) {
    assert.equal(loopSeconds(seconds + 0.4), seconds);
    assert.equal(loopSeconds(seconds + 0.4 + 1152 / 44100), seconds);
  }
});

await test('distant calls vary in time and skip the last three phrases', () => {
  const call = createCalls();
  let seed = 27;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const played: number[] = [];
  const gaps = new Set<number>();
  let last = 0;
  for (let now = 0; now < 1800; now++) {
    const take = call(now, 1, random);
    if (take === undefined) continue;
    const gap = now - last;
    if (!played.length) assert.ok(gap >= 14 && gap <= 36);
    else {
      assert.ok(gap >= 38 && gap <= 84);
      gaps.add(gap);
    }
    assert.ok(!played.slice(-3).includes(take));
    played.push(take);
    last = now;
  }
  assert.ok(gaps.size > 5);
  assert.deepEqual(new Set(played), new Set([0, 1, 2, 3, 4]));
});

await test('a new opening clears a pending call and leaves the coat alone', () => {
  const call = createCalls();
  const early = () => 0;
  assert.equal(call(0, 1, early), undefined);
  assert.equal(call(14, 0, early), undefined);
  assert.equal(call(120, 1, early), undefined);
  assert.equal(call(134, 1, early), 0);
  assert.equal(call(500, 1, early), 1);
  assert.equal(call(500.1, 1, early), undefined);
});

await test('touching the picture starts the sound, unless it was turned off by hand', () => {
  const sound = createSwitch();
  assert.equal(sound.isOn, false);
  sound.touch();
  assert.equal(sound.isOn, true);
  sound.press(true);
  sound.touch();
  assert.equal(sound.isOn, false);
  sound.press(false);
  assert.equal(sound.isOn, true);
  // On, but the browser kept it back: one press is enough to try again, and a touch still may
  sound.press(false);
  assert.equal(sound.isOn, true);
  sound.touch();
  assert.equal(sound.isOn, true);
});

await test('every recording is there, and small enough to fetch while walking', () => {
  for (const name of [...LOOPS, ...SURFACES, 'splash', 'calls']) {
    const { size } = statSync(new URL(`../public/assets/sound/${name}.mp3`, import.meta.url));
    assert.ok(size > 20 * 1024 && size < 380 * 1024, `${name} is ${size} bytes`);
  }
});
