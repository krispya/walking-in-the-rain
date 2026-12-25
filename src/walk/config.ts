/** Metres along the walk where it begins, and how far short of the end the child stops. */
export const START = 3;
export const REST = 9;
/** How far from the middle of the walk anyone can stray. */
export const STRAY = 11;

/** Places along the walk to go straight to, in metres: the oaks, the footbridge, the road, the palms. */
export const PLACES = { oaks: 205, bridge: 535, road: 640, palms: 838 } as const;
