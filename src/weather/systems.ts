import { Global, R, system } from 'koota';
import { Painting } from '../painting/traits.ts';
import { Time } from '../time/traits.ts';
import { BREAK, CLEARING, SPELLS } from './config.ts';
import { Sunshine } from './traits.ts';

/** How far the sun is out after so many seconds of clouds. It begins all the way out. */
export function sunshineAt(drifted: number) {
  const wave = (period: number) => Math.cos((2 * Math.PI * drifted) / period);
  const open = SPELLS.share * wave(SPELLS.slow) + (1 - SPELLS.share) * wave(SPELLS.quick);
  const t = Math.min(1, Math.max(0, (open - BREAK[0]) / (BREAK[1] - BREAK[0])));
  return t * t * (3 - 2 * t);
}

/**
 * Moves the clouds over the sun and off it again. It stays out until the child is painted, for the
 * sky to have all its color while that comes in.
 */
export const updateSunshine = system((world) => {
  world.query(Global(Sunshine), R(Global(Painting, Time))).each((sunshine, painting, { delta }) => {
    sunshine.drifted = painting.child < 0.99 ? 0 : sunshine.drifted + delta;
    const ease = 1 - Math.exp(-delta / CLEARING);
    const out = sunshineAt(sunshine.drifted);
    sunshine.out = sunshine.drifted > 0 ? out : sunshine.out + (out - sunshine.out) * ease;
  });
});
