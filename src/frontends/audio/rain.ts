import type { Ground } from './ground.ts';
import type { mixRain } from './mix.ts';
import { ease, makeGain, toBuffer, type Desk } from './rig.ts';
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
export function createRain({ context, world, close, hall }: Desk) {
  const levels = {} as Record<Bed, GainNode>;
  const beds = {} as Record<Bed, AudioNode[]>;
  for (const name of BEDS) {
    levels[name] = makeGain(context);
    levels[name].connect(name === 'raincoat' || name === 'hood' ? close : world);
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
  levels.raincoat.connect(hall);

  const seats = Array.from({ length: SEATS }, (_, i) => {
    const seat = context.createStereoPanner();
    seat.pan.value = ((i / (SEATS - 1)) * 2 - 1) * 0.85;
    seat.connect(close);
    seat.connect(hall);
    return seat;
  });

  const { sampleRate } = context;
  const many = (make: (t: number) => Float32Array) =>
    Array.from({ length: 14 }, (_, i) => toBuffer(context, make((i + Math.random()) / 14)));
  const drops: Record<Drop, AudioBuffer[]> = {
    // Mostly small ones. A few are big enough to sound deep.
    puddle: many((t) => bubble(sampleRate, 0.0011 + 0.0042 * t ** 2.2, 0.06 + 0.12 * Math.random())),
    hard: many((t) => tap(sampleRate, 420 + 900 * t, 0.65 + 0.35 * t, Math.random)),
    leaf: many((t) => tap(sampleRate, 190 + 420 * t, 0.12 + 0.3 * t, Math.random)),
  };
  return { levels, beds, seats, drops, until: 0 };
}

export function levelRain(
  { rain, world, hall }: Desk & { rain: Rain },
  mix: ReturnType<typeof mixRain>,
  now: number
) {
  for (const name of BEDS) ease(rain.levels[name].gain, mix[name], now, 0.25);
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
  /** How much of the ground has been drawn. Until it has, all the drops ring. */
  drawn: number;
  ground?: Ground;
};

/** Lets fall whatever drops are due before the next frame, each where it would land. */
export function shed({ context, rain }: Desk & { rain: Rain }, shower: Shower) {
  const { rate, x, z, right, canopy, drawn, ground } = shower;
  const now = context.currentTime;
  // There is nothing to catch up on after a pause
  rain.until = Math.max(rain.until, now);
  while (rain.until < now + AHEAD) {
    rain.until += -Math.log(1 - Math.random()) / rate;
    const away = NEAREST + (FURTHEST - NEAREST) * Math.sqrt(Math.random());
    const turn = Math.random() * Math.PI * 2;
    const [dx, dz] = [Math.cos(turn) * away, Math.sin(turn) * away];
    const isWet = Math.random() > drawn || (ground?.puddleAt(x + dx, z + dz) ?? 0) > 0.35;
    const kind = isWet ? 'puddle' : Math.random() < canopy * 0.8 ? 'leaf' : 'hard';

    const source = context.createBufferSource();
    const pool = rain.drops[kind];
    source.buffer = pool[Math.floor(Math.random() * pool.length)]!;
    source.playbackRate.value = 0.88 + Math.random() * 0.26;
    // What drips off a leaf is heavier than rain, and few drops are anything like as loud as the loudest
    const weight =
      { puddle: 0.14, hard: 0.11, leaf: 0.22 }[kind] * (0.15 + 0.85 * Math.random() ** 2);
    const level = makeGain(context, weight / (0.55 + 0.3 * away));
    const side = (dx * right[0] + dz * right[1]) / away;
    source.connect(level).connect(rain.seats[Math.round(((side + 1) / 2) * (SEATS - 1))]!);
    source.start(rain.until);
  }
}
