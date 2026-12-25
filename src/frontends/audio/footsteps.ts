import { makeFilter, makeGain, type Desk } from './rig.ts';
import type { Rain } from './rain.ts';
import { chooseTake, SLOT, takeOffset, type Surface } from './samples.ts';

export type Footsteps = ReturnType<typeof createFootsteps>;

export const createFootsteps = () => ({
  /** Footfalls already heard. It starts from wherever the walk has got to. */
  heard: undefined as number | undefined,
  /** The take that was played last. */
  take: -1,
  splash: -1,
});

/** How loud each recording has to be to sit with the others. */
const LEVELS: Record<Surface, number> = { path: 0.46, paving: 0.4, grass: 0.42, bridge: 0.55 };

export type Step = {
  surface: Surface;
  /** How much of the ground there is to walk on yet, from 0 to 1. On blank paper it is only wet. */
  drawn: number;
  /** How deep the puddle is that it lands in, from 0 to 1. */
  puddle: number;
  /** How hard it lands: 1 at a walk and more at a run. */
  pace: number;
  isLeft: boolean;
  /** Seconds until the foot is seen to land. */
  delay: number;
};

/** A leather boot coming down: the ground from a recording, and the weight, water and jacket on top. */
export function playStep(
  desk: Desk & { footsteps: Footsteps; rain: Rain },
  { surface, drawn, puddle, pace, isLeft, delay }: Step
) {
  const { context, samples, hiss, close, hall, footsteps, rain } = desk;
  const at = context.currentTime + delay;
  const force = 0.55 + 0.45 * Math.min(pace, 1.8);
  const out = context.createStereoPanner();
  out.pan.value = isLeft ? -0.13 : 0.13;
  out.connect(close);
  out.connect(hall);

  const play = (name: Surface | 'splash', take: number, level: number, rate: number) => {
    const buffer = samples[name];
    if (!buffer) return;
    const source = context.createBufferSource();
    source.buffer = buffer;
    // A child is lighter than whoever was recorded
    source.playbackRate.value = rate * (0.95 + Math.random() * 0.1);
    source.connect(makeGain(context, level)).connect(out);
    source.start(at, takeOffset(take, buffer.duration), SLOT);
  };
  footsteps.take = chooseTake(footsteps.take, Math.random());
  const dry = force * (1 - 0.35 * puddle);
  play(surface, footsteps.take, LEVELS[surface] * dry * drawn, 1.12);
  if (drawn < 0.98) play('path', footsteps.take, 0.2 * dry * (1 - drawn), 1.2);

  if (puddle > 0.15) {
    footsteps.splash = chooseTake(footsteps.splash, Math.random());
    play('splash', footsteps.splash, 0.42 * puddle * force, 1.05);
    // What it threw up comes down again
    for (let i = 0; i < 1 + 4 * puddle * force; i++) {
      const drop = context.createBufferSource();
      drop.buffer = rain.drops.puddle[Math.floor(Math.random() * rain.drops.puddle.length)]!;
      drop.connect(makeGain(context, 0.02 + 0.07 * Math.random() * puddle)).connect(out);
      drop.start(at + 0.06 + 0.24 * Math.random());
    }
  }

  const burst = (
    filter: BiquadFilterNode,
    level: number,
    start: number,
    rise: number,
    fall: number
  ) => {
    const source = context.createBufferSource();
    source.buffer = hiss;
    const envelope = makeGain(context);
    envelope.gain.setValueAtTime(0.0001, start);
    envelope.gain.exponentialRampToValueAtTime(level, start + rise);
    envelope.gain.exponentialRampToValueAtTime(0.0001, start + rise + fall);
    source.connect(filter).connect(envelope).connect(out);
    source.start(start, Math.random() * 9, rise + fall);
  };
  // The heel, with some weight on it
  burst(makeFilter(context, 'lowpass', 150), 0.22 * force * drawn + 0.01, at, 0.004, 0.09);
  // One side of the jacket brushes past the other
  burst(
    makeFilter(context, 'bandpass', 2700 + 900 * Math.random(), 0.8),
    0.022 * force,
    at + 0.05,
    0.09,
    0.15
  );
}
