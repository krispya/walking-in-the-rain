import { trait } from 'koota';

/**
 * How much of the picture is there. Walked is in metres and the rest go from 0 to 1. While it is
 * fading the rain washes it all out again, and while it is waiting the paper stays white. A world trait.
 */
export const Painting = trait({
  walked: 0,
  lines: 0,
  color: 0,
  child: 0,
  isFading: false,
  isWaiting: false,
});
