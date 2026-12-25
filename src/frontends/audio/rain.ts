import type { Ground } from './ground.ts';
import type { mixRain } from './mix.ts';
import { ease, makeFilter, makeGain, toBuffer, type Desk } from './rig.ts';
import { bubble, tap } from './synth.ts';

/** How far ahead drops are set to fall, in seconds. It has to outlast a slow frame. */
const AHEAD = 0.12;
/** How near and how far from the child single drops are heard, in metres. */
const NEAREST = 0.5;
const FURTHEST = 6;
/** Places from left to right that a drop can be in. */
const SEATS = 9;

const BEDS = ['raincoat', 'hood', 'pavement', 'leaves'] as const;
type Bed = (typeof BEDS)[number];
const DROPS = ['puddle', 'hard', 'leaf'] as const;
type Drop = (typeof DROPS)[number];

export type Rain = ReturnType<typeof createRain>;

/** Beds of recorded rain, and drops made one by one to fall in front of them. */
export function createRain({ context, world, close }: Desk) {
  const levels = {} as Record<Bed, GainNode>;
  const beds = {} as Record<Bed, AudioNode[]>;
  for (const name of BEDS) {
    levels[name] = makeGain(context);
    if (name === 'raincoat' || name === 'hood') {
      const soft = makeFilter(context, 'lowpass', name === 'raincoat' ? 3000 : 2100);
      levels[name].connect(soft).connect(close);
      const single = makeGain(context, 0.8);
      single.connect(levels[name]);
      beds[name] = [single];
      continue;
    }
    levels[name].connect(world);
    // The second time round it comes from the other side
    const straight = makeGain(context, 0.72);
    const swapped = makeGain(context, 0.72);
    straight.connect(levels[name]);
    const split = context.createChannelSplitter(2);
    const merge = context.createChannelMerger(2);
    swapped.channelCount = 2;
    swapped.channelCountMode = 'explicit';
    swapped.connect(split);
    split.connect(merge, 0, 1);
    split.connect(merge, 1, 0);
    merge.connect(levels[name]);
    beds[name] = [straight, swapped];
  }

  const seats = Array.from({ length: SEATS }, (_, i) => {
    const seat = context.createStereoPanner();
    seat.pan.value = ((i / (SEATS - 1)) * 2 - 1) * 0.85;
    seat.connect(world);
    return seat;
  });

  const { sampleRate } = context;
  const many = (make: (t: number) => Float32Array) =>
    Array.from({ length: 14 }, (_, i) => toBuffer(context, make((i + Math.random()) / 14)));
  const drops: Record<Drop, AudioBuffer[]> = {
    // Warm, gentle water plips — never piercing chirps
    puddle: many((t) => bubble(sampleRate, 0.002 + 0.0038 * t ** 1.8, 0.04 + 0.08 * Math.random())),
    hard: many((t) => tap(sampleRate, 300 + 420 * t, 0.22 + 0.34 * t, Math.random)),
    leaf: many((t) => tap(sampleRate, 190 + 320 * t, 0.08 + 0.22 * t, Math.random)),
  };
  return { levels, beds, seats, drops, until: 0 };
}

export function levelRain(
  { rain, samples, world, center, stereo, hall }: Desk & { rain: Rain },
  mix: ReturnType<typeof mixRain>,
  now: number
) {
  // A recording that arrives late should still fade in.
  for (const name of BEDS) ease(rain.levels[name].gain, samples[name] ? mix[name] : 0, now, 0.25);
  ease(center.gain, 1 - mix.width, now, 0.3);
  ease(stereo.gain, mix.width, now, 0.3);
  ease(world.frequency, mix.cutoff, now, 0.2);
  ease(hall.gain, mix.hall, now, 0.3);
}

export type Shower = {
  /** Drops to the second. */
  rate: number;
  /** Where the child is, and the way that is right on screen. */
  x: number;
  z: number;
  right: [x: number, z: number];
  canopy: number;
  /** Until the ground is drawn, only the recordings on the coat and hood are heard. */
  drawn: number;
  ground?: Ground;
};

/** Lets fall whatever drops are due before the next frame, each where it would land. */
export function shed({ context, rain }: Desk & { rain: Rain }, shower: Shower) {
  const { rate, x, z, right, canopy, drawn, ground } = shower;
  if (drawn === 0) return;
  const now = context.currentTime;
  // There is nothing to catch up on after a pause
  rain.until = Math.max(rain.until, now);
  while (rain.until < now + AHEAD) {
    const away = NEAREST + (FURTHEST - NEAREST) * Math.sqrt(Math.random());
    const turn = Math.random() * Math.PI * 2;
    const [dx, dz] = [Math.cos(turn) * away, Math.sin(turn) * away];
    const isWet = (ground?.puddleAt(x + dx, z + dz) ?? 0) > 0.35;
    const kind = isWet ? 'puddle' : Math.random() < canopy * 0.8 ? 'leaf' : 'hard';

    const source = context.createBufferSource();
    const pool = rain.drops[kind];
    source.buffer = pool[Math.floor(Math.random() * pool.length)]!;
    source.playbackRate.value = 0.88 + Math.random() * 0.24;
    const weight =
      { puddle: 0.012, hard: 0.034, leaf: 0.042 }[kind] * (0.22 + 0.78 * Math.random() ** 2);
    const level = makeGain(context, (drawn * weight) / (0.6 + 0.3 * away));
    const side = (dx * right[0] + dz * right[1]) / away;
    source.connect(level).connect(rain.seats[Math.round(((side + 1) / 2) * (SEATS - 1))]!);
    source.start(rain.until);
    rain.until += -Math.log(1 - Math.random()) / rate;
  }
}
