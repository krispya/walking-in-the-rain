import { required, trait } from 'koota';
import type { PlaceMap } from './load.ts';
import type { WayBack } from './roam.ts';

/** The real ground the walk is on: behind Sunset Park in Livermore, and up to the church. A world trait. */
export const Place = trait(required<PlaceMap>());

/**
 * Tells which way to go to get back to the walk from wherever one has wandered off to. A world trait, there
 * once the place is whole.
 */
export const Homeward = trait(required<{ wayBack: WayBack }>());

/** Marks what keeps the child on the ground there is until the rest of it has come. */
export const IsEdge = trait();
