/** Metres along the walk where it begins, and how far short of the end the child stops. */
export const START = 3;
export const REST = 9;
/**
 * How far from the middle of the walk the child is off the path, and how near is back on it. The second
 * is on the footbridge, and not beside it.
 */
export const OFF_PATH = 2.5;
export const ON_PATH = 1.2;

/** Places along the walk to go straight to, in metres: the oaks, the footbridge, the road, the palms. */
export const PLACES = { oaks: 205, bridge: 535, road: 640, palms: 827 } as const;
