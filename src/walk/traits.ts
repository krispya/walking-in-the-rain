import { trait } from 'koota';

/**
 * How far along the walk the child is, in metres, how far from the middle of it, and whether that is off
 * the path. A world trait.
 */
export const Walk = trait({ along: 0, across: 0, isOff: false });
