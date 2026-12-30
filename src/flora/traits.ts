import { required, trait } from 'koota';
import type { Planting } from './load.ts';

/** All that grows along the walk: where each plant stands, and where its wood and its leaves are in the files. A world trait. */
export const Flora = trait(required<Planting>());
