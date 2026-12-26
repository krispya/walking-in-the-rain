import { trait } from 'koota';

/**
 * How much of the picture is there. Walked is in metres and the rest go from 0 to 1. While it is
 * fading the rain washes it all out again. It goes no further than it would have until so many metres,
 * for there may be nothing there to paint yet. A world trait.
 */
export const Painting = trait({
  walked: 0,
  lines: 0,
  color: 0,
  child: 0,
  isFading: false,
  until: Infinity,
});
