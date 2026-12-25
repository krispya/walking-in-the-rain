import type { PlaceMap } from '../../place/load.ts';
import { ease, makeFilter, makeGain, type Desk } from './rig.ts';

/** How far off the creek and the palms can still be heard, in metres. */
const CREEK_REACH = 75;
const PALM_REACH = 9;
/** Points of the creek between the two places it is heard from. */
const CREEK_SPREAD = 7;

/** No car is drawn, so one is only ever heard on a street that is out of sight. */
const CAR_NEAREST = 45;
const CAR_FURTHEST = 170;
const CAR_SPEED = 13;
/** Seconds into the recording that the car is nearest, and that it lasts. */
const CAR_PEAK = 6;
const CAR_LENGTH = 14;

export type Scape = ReturnType<typeof createScape>;
type Pass = {
  panner: PannerNode;
  from: [x: number, z: number];
  run: [x: number, z: number];
  at: number;
};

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

  return { creek, wind, rustle, fronds, pass: undefined as Pass | undefined, nextCar: 0 };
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
    ease(level.gain, 1.5 * color * Math.max(0, 1 - away / CREEK_REACH), now, 0.4);
  }
}

/** Blows the wind through whatever is near. Gust goes from 0 to 1. */
export function hearWind(
  { context, scape }: Desk & { scape: Scape },
  { palms }: PlaceMap,
  { x, z, gust, canopy, color }: { x: number; z: number; gust: number; canopy: number; color: number }
) {
  const now = context.currentTime;
  const strength = gust * gust * color;
  let near = 0;
  for (const [px, , pz] of palms) near += Math.exp(-Math.hypot(px - x, pz - z) / PALM_REACH);
  ease(scape.wind.gain, 0.05 * color + 0.8 * strength, now, 0.35);
  ease(scape.rustle.gain, 0.24 * strength * canopy, now, 0.25);
  ease(scape.fronds.gain, 0.2 * strength * Math.min(1, near), now, 0.18);
}

/** Every so often a car goes by on wet asphalt, a street or two away. */
export function hearCars(
  { context, samples, world, scape }: Desk & { scape: Scape },
  { streets }: PlaceMap,
  x: number,
  z: number,
  color: number
) {
  const now = context.currentTime;
  const { pass } = scape;
  if (pass) {
    const since = now - pass.at - CAR_PEAK;
    place3d(
      pass.panner,
      pass.from[0] + pass.run[0] * since,
      1,
      pass.from[1] + pass.run[1] * since,
      now
    );
    if (since > CAR_LENGTH - CAR_PEAK) scape.pass = undefined;
    return;
  }
  scape.nextCar ||= now + 6 + Math.random() * 8;
  if (now < scape.nextCar || color < 0.5 || !samples.car) return;
  scape.nextCar = now + 24 + Math.random() * 34;

  // The nearest it comes on each street, where that is out of sight
  const passes = streets.flatMap(({ points }) =>
    points.slice(1).map((b, i) => {
      const a = points[i]!;
      return { a, b, away: Math.hypot(a[0] - x, a[1] - z) };
    })
  );
  const heard = passes.filter(({ away }) => away > CAR_NEAREST && away < CAR_FURTHEST);
  if (!heard.length) return;
  const { a, b, away } = heard.reduce((best, one) => (one.away < best.away ? one : best));
  const length = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  const speed = (Math.random() < 0.5 ? CAR_SPEED : -CAR_SPEED) / length;

  const source = context.createBufferSource();
  source.buffer = samples.car;
  source.playbackRate.value = 0.94 + Math.random() * 0.1;
  const panner = makePanner(context, CAR_NEAREST, 0.8);
  // The air and the houses between take the edge off it
  const far = makeFilter(context, 'lowpass', 90000 / away);
  source.connect(far).connect(makeGain(context, 0.75)).connect(panner).connect(world);
  panner.positionX.value = a[0];
  panner.positionY.value = 1;
  panner.positionZ.value = a[1];
  source.start(now);
  source.onended = () => panner.disconnect();
  scape.pass = {
    panner,
    from: [a[0], a[1]],
    run: [(b[0] - a[0]) * speed, (b[1] - a[1]) * speed],
    at: now,
  };
}
