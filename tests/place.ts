/// <reference types="node" />
import { readFile } from 'node:fs/promises';
import { joinRecords, loadGrowth } from '../src/flora/load.ts';
import { loadPlace, type PlaceMap } from '../src/place/load.ts';

/** Reads a file of the place that the app serves. */
export async function readPlaceFile(name: string) {
  const file = await readFile(new URL(`../public/assets/place/${name}`, import.meta.url));
  return new Uint8Array(file).buffer;
}

/** Reads the real place from the files the app serves. */
export const readPlace = () => loadPlace(readPlaceFile);

/** All the trees, the nearest first. */
export async function readTrees(place: PlaceMap) {
  const { near, far } = loadGrowth(readPlaceFile, place);
  const parts = [(await near).trees, (await far).trees];
  return {
    leaves: joinRecords(parts.map(({ leaves }) => leaves)),
    limbs: joinRecords(parts.map(({ limbs }) => limbs)),
  };
}
