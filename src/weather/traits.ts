import { trait } from 'koota';

/**
 * How far the sun is out from behind the clouds, from 0 to 1, and for how many seconds they have
 * been drifting over it. A world trait.
 */
export const Sunshine = trait({ out: 1, drifted: 0 });
