/// <reference types="node" />
import { readFile } from 'node:fs/promises';
import { loadPlace } from '../src/place/load.ts';

/** Reads a file of the place that the app serves. */
export async function readPlaceFile(name: string) {
  const file = await readFile(new URL(`../public/assets/place/${name}`, import.meta.url));
  return new Uint8Array(file).buffer;
}

/** Reads the real place from the files the app serves. */
export const readPlace = () => loadPlace(readPlaceFile);
