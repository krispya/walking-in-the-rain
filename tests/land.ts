/// <reference types="node" />
import { readFile } from 'node:fs/promises';
import { joinRecords, loadGrowth } from '../src/flora/load.ts';
import { loadLand, type LandMap } from '../src/land/load.ts';

/** Reads a file of the land that the app serves. */
export async function readLandFile(name: string) {
  const file = await readFile(new URL(`../public/assets/land/${name}`, import.meta.url));
  return new Uint8Array(file).buffer;
}

/** Reads the real land from the files the app serves. */
export const readLand = () => loadLand(readLandFile);

/** All the trees, the nearest first. */
export async function readTrees(land: LandMap) {
  const { near, far } = loadGrowth(readLandFile, land);
  const parts = [(await near).trees, (await far).trees];
  return {
    leaves: joinRecords(parts.map(({ leaves }) => leaves)),
    limbs: joinRecords(parts.map(({ limbs }) => limbs)),
  };
}
