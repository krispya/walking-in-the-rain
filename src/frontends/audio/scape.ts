import type { Entity } from 'koota';
import type { Planting } from '../../flora/load.ts';
import type { PlaceMap } from '../../place/load.ts';
import { ease, makeFilter, makeGain, type Desk } from './rig.ts';

/** How far off the creek and the palms can still be heard, in metres. */
const CREEK_REACH = 75;
const PALM_REACH = 9;
/** Points of the creek between the two places it is heard from. */
const CREEK_SPREAD = 7;

/** Cars heard at once, the nearest of them, and how far off, in metres. */
const CARS = 3;
const CAR_REACH = 130;
/** Metres per second at which its tires are as loud as they get. */
const CAR_SPEED = 13;

export type Scape = ReturnType<typeof createScape>;

/** Five three-second phrases cut from the same field recording as the hood. */
const CALLS = [0, 1, 2, 3, 4];
const CALL_SECONDS = 3;

/** Keep the opening close to the child. Once outside, leave long, uneven stretches of rain alone. */
export function createCalls() {
  const recent: number[] = [];
  let next: number | undefined;
  return (now: number, color: number, random = Math.random) => {
    if (color < 0.2) {
      next = undefined;
      return;
    }
    next ??= now + 14 + 22 * random();
    if (now < next) return;
    next = now + 38 + 46 * random();
    const available = CALLS.filter((i) => !recent.includes(i));
    const take = available[Math.floor(random() * available.length)]!;
    recent.push(take);
    if (recent.length > 3) recent.shift();
    return take;
  };
}

function makePanner(context: BaseAudioContext, near: number, rolloff: number) {
  const panner = context.createPanner();
  panner.panningModel = 'HRTF';
  panner.distanceModel = 'inverse';
  panner.refDistance = near;
  panner.rolloffFactor = rolloff;
  return panner;
}

/** What there is to hear in the place besides the rain: the creek, the wind, and the streets beyond. */
export function createScape({ context, world, hiss }: Desk) {
  const creek = [0, 1].map(() => {
    const panner = makePanner(context, 9, 1.1);
    const level = makeGain(context);
    panner.connect(level).connect(world);
    return { panner, level };
  });

  const air = context.createBufferSource();
  air.buffer = hiss;
  air.loop = true;
  const wind = makeGain(context);
  air
    .connect(makeFilter(context, 'lowpass', 420))
    .connect(wind)
    .connect(world);
  // Leaves hiss as they rub, and the dry fronds of a palm rattle higher up
  const rustle = makeGain(context);
  air
    .connect(makeFilter(context, 'bandpass', 3300, 0.45))
    .connect(rustle)
    .connect(world);
  const fronds = makeGain(context);
  air
    .connect(makeFilter(context, 'bandpass', 5600, 0.9))
    .connect(fronds)
    .connect(world);
  air.start();

  // Tires on a wet road: a soft wash of noise, over the low hum of the car itself
  const cars = Array.from({ length: CARS }, (_, i) => {
    const source = context.createBufferSource();
    source.buffer = hiss;
    source.loop = true;
    source.playbackRate.value = 0.9 + 0.07 * i;
    const wash = makeFilter(context, 'bandpass', 900, 0.5);
    const hum = makeFilter(context, 'lowpass', 130);
    const level = makeGain(context);
    const panner = makePanner(context, 7, 1.25);
    source.connect(wash).connect(level);
    source.connect(hum).connect(makeGain(context, 0.7)).connect(level);
    level.connect(panner).connect(world);
    source.start(0, i * 2.3);
    return { panner, wash, level, car: undefined as Entity | undefined };
  });

  return { creek, wind, rustle, fronds, cars, calls: createCalls() };
}

/** Each phrase comes from one place for its whole length. */
export function hearCalls(
  { context, samples, scape, world }: Desk & { scape: Scape },
  color: number
) {
  const buffer = samples.calls;
  if (!buffer) return;
  const now = context.currentTime;
  const take = scape.calls(now, color);
  if (take === undefined) return;
  const source = context.createBufferSource();
  source.buffer = buffer;
  source.playbackRate.value = 0.96 + 0.08 * Math.random();
  const side = context.createStereoPanner();
  side.pan.value = 1.5 * Math.random() - 0.75;
  const level = makeGain(context, color * (0.011 + 0.009 * Math.random()));
  source.connect(side).connect(level).connect(world);
  const padding = Math.max(0, buffer.duration - CALL_SECONDS * CALLS.length) / 2;
  source.start(now, padding + take * CALL_SECONDS, CALL_SECONDS);
}

const place3d = (panner: PannerNode, x: number, y: number, z: number, now: number) => {
  ease(panner.positionX, x, now, 0.1);
  ease(panner.positionY, y, now, 0.1);
  ease(panner.positionZ, z, now, 0.1);
};

/** Moves the creek to the water nearest the child, a little upstream and a little down. */
export function hearCreek(
  { context, scape }: Desk & { scape: Scape },
  place: PlaceMap,
  x: number,
  z: number,
  color: number
) {
  const { creek } = place;
  let nearest = 0;
  let away = Infinity;
  for (const [i, [cx, , cz]] of creek.entries()) {
    const distance = Math.hypot(cx - x, cz - z);
    if (distance < away) [nearest, away] = [i, distance];
  }
  const now = context.currentTime;
  for (const [i, { panner, level }] of scape.creek.entries()) {
    const at = nearest + (i === 0 ? -1 : 1) * CREEK_SPREAD;
    const [cx, cy, cz] = creek[Math.min(creek.length - 1, Math.max(0, at))]!;
    place3d(panner, cx, cy, cz, now);
    ease(level.gain, 0.18 * color * Math.max(0, 1 - away / CREEK_REACH), now, 0.4);
  }
}

/** Blows the wind through whatever is near. Gust goes from 0 to 1. */
export function hearWind(
  { context, scape }: Desk & { scape: Scape },
  { palms }: Planting,
  { x, z, gust, canopy, color }: { x: number; z: number; gust: number; canopy: number; color: number }
) {
  const now = context.currentTime;
  const strength = gust * gust * color;
  let near = 0;
  for (const [px, , pz] of palms) near += Math.exp(-Math.hypot(px - x, pz - z) / PALM_REACH);
  // Most of the air in the trees is already in the rain recordings.
  ease(scape.wind.gain, 0.005 * color + 0.024 * strength, now, 0.55);
  ease(scape.rustle.gain, 0.012 * strength * canopy, now, 0.4);
  ease(scape.fronds.gain, 0.014 * strength * Math.min(1, near), now, 0.3);
}

/** A car that can be heard: where it is, and its speed in metres per second. */
export type Passing = { car: Entity; x: number; y: number; z: number; speed: number };

/** Follows the nearest cars, each with a voice of its own for as long as it is one of them. */
export function hearCars(
  { context, scape }: Desk & { scape: Scape },
  passing: Passing[],
  x: number,
  z: number,
  color: number
) {
  const now = context.currentTime;
  const away = (one: Passing) => Math.hypot(one.x - x, one.z - z);
  const near = passing
    .filter((one) => away(one) < CAR_REACH)
    .sort((a, b) => away(a) - away(b))
    .slice(0, CARS);
  const waiting = near.filter(({ car }) => !scape.cars.some((voice) => voice.car === car));
  for (const voice of scape.cars) {
    const one = near.find(({ car }) => car === voice.car);
    if (one) {
      place3d(voice.panner, one.x, one.y + 0.4, one.z, now);
      const pace = Math.min(1, one.speed / CAR_SPEED);
      ease(voice.level.gain, 0.2 * color * (0.06 + 0.94 * pace ** 1.6), now, 0.3);
      ease(voice.wash.frequency, 420 + 620 * pace, now, 0.3);
      continue;
    }
    ease(voice.level.gain, 0, now, 0.15);
    // Another takes the voice over once it has died away, and starts from where it is
    voice.car = undefined;
    if (voice.level.gain.value > 0.002) continue;
    const next = waiting.shift();
    if (!next) continue;
    voice.car = next.car;
    voice.panner.positionX.value = next.x;
    voice.panner.positionY.value = next.y + 0.4;
    voice.panner.positionZ.value = next.z;
  }
}
