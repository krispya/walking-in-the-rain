import { createActions } from 'koota';
import type { Survey } from '../place/load.ts';
import { readPlanting } from './load.ts';
import { Flora } from './traits.ts';

/** How far out from its middle the trunk of a palm goes, for whoever bumps into it. */
const PALM = 0.36;

export const floraActions = createActions((world) => ({
  /** Plants what the survey found. */
  plant: (survey: Survey) => {
    world.add(Flora(readPlanting(survey)));
  },
  /** The trunks that are in the way of a body, and how far out each goes. */
  listTrunks: (): [x: number, z: number, radius: number][] => {
    const { trunks, palms } = world.get(Flora)!;
    return [...trunks, ...palms.map(([x, , z]): [number, number, number] => [x, z, PALM])];
  },
}));
