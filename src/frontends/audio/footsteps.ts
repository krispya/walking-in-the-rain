import { makeFilter, makeGain, type Desk } from './rig.ts';
import { chooseTake, SLOT, takeOffset, type Surface } from './samples.ts';

export type Footsteps = ReturnType<typeof createFootsteps>;

export const createFootsteps = () => ({
  /** Footfalls already heard. It starts from wherever the walk has got to. */
  heard: undefined as number | undefined,
  /** The take that was played last. */
  take: -1,
  splash: -1,
});

/** A smaller foot rolls off the ground sooner. Leave a little more of the grass brushing past. */
const LEVELS: Record<Surface, number> = { path: 0.074, paving: 0.13, grass: 0.095, bridge: 0.145 };
const RATES: Record<Surface, number> = { path: 1.12, paving: 1.14, grass: 1.07, bridge: 1.12 };

export type Step = {
  surface: Surface;
  /** How much of the ground there is to walk on yet, from 0 to 1. On blank paper it is damp dirt. */
  drawn: number;
  /** How deep the puddle is that it lands in, from 0 to 1. */
  puddle: number;
  /** How hard it lands: 1 at a walk and more at a run. */
  pace: number;
  isLeft: boolean;
  /** Seconds until the foot is seen to land. */
  delay: number;
};

/** A boot settling into the ground, with a little water over it in a puddle. */
export function playStep(
  desk: Desk & { footsteps: Footsteps },
  { surface, drawn, puddle, pace, isLeft, delay }: Step
) {
  const { context, samples, close, hall, footsteps } = desk;
  const at = context.currentTime + delay;
  const force = 0.55 + 0.45 * Math.min(pace, 1.8);
  const out = context.createStereoPanner();
  out.pan.value = isLeft ? -0.13 : 0.13;

  // Keep the scuff of the sole and take the weight out of the heel strike.
  const clean = makeFilter(context, 'highpass', 310);
  out.connect(clean).connect(close);
  clean.connect(makeGain(context, 0.35)).connect(hall);

  const play = (name: Surface | 'splash', take: number, level: number, rate: number) => {
    const buffer = samples[name];
    if (!buffer || level <= 0) return;
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = rate * (0.98 + Math.random() * 0.04);
    source.connect(makeGain(context, level)).connect(out);
    source.start(at, takeOffset(take, buffer.duration), SLOT);
  };
  footsteps.take = chooseTake(footsteps.take, Math.random());
  // The first steps are already on dirt. Only crossfade when another surface appears.
  const ground = surface === 'path' || drawn > 0.999 ? 1 : drawn;
  const dry = force * (1 - 0.2 * puddle);
  play(surface, footsteps.take, LEVELS[surface] * dry * ground, RATES[surface]);
  if (ground < 1) play('path', footsteps.take, LEVELS.path * dry * (1 - ground), RATES.path);

  // A puddle here is a film over the dirt, so it is a wet tap and nobody wades
  if (puddle > 0.3) {
    footsteps.splash = chooseTake(footsteps.splash, Math.random());
    play('splash', footsteps.splash, 0.013 * (puddle - 0.3) * force, 1.1);
  }
}
