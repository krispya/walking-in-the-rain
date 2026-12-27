/**
 * The clouds come over the sun in two rhythms at once, so that it is never gone or out for the same
 * time twice running. In seconds, with the share that the slower one has in it.
 */
export const SPELLS = { slow: 33, quick: 19.5, share: 0.6 } as const;

/** Where in the sum of the two, from -1 to 1, the sun is gone, and where it is all out. */
export const BREAK = [-0.5, 0.2] as const;

/** Seconds for the light to follow when the picture is washed out and the sun has to come back. */
export const CLEARING = 1.5;
