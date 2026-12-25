import { required, trait } from 'koota';
import type { PlaceMap } from './load.ts';

/** The real ground the walk is on: behind Sunset Park in Livermore, and up to the church. A world trait. */
export const Place = trait(required<PlaceMap>());
