import type { Survey } from '../place/load.ts';
import type { Block } from './load.ts';

/**
 * The trees come in two parts, for most of them are far from where the walk begins. The first has all
 * that stand within so many metres of the first so many of the walk.
 */
export const NEARBY = { ahead: 20, away: 80 };
/** How far a tree may reach out of the block it is in: a clump by its leaves, and a wire to its pole. */
const REACH = 8;

type Ground = Pick<Survey, 'route' | 'area'>;

/** How far it is from a place to a block, and 0 within it. */
function gapTo(
  { west, north, columns, block: size }: Survey['area'],
  block: number,
  x: number,
  z: number
) {
  const across = Math.ceil(columns / size);
  const left = west + (block % across) * size;
  const top = north + Math.floor(block / across) * size;
  return Math.hypot(Math.max(left - x, 0, x - left - size), Math.max(top - z, 0, z - top - size));
}

/** Tells the blocks that are in the first part, of the leaves and of the wood they are on. */
export function findNearby({ route, area }: Ground) {
  const across = Math.ceil(area.columns / area.block);
  const start = route.slice(0, NEARBY.ahead);
  const hasLeaves = (block: number) => start.some(([x, z]) => gapTo(area, block, x, z) < NEARBY.away);
  // The wood may be in the next block to theirs
  const hasWood = (block: number) =>
    [-1, 0, 1].some((down) => [-1, 0, 1].some((aside) => hasLeaves(block + down * across + aside)));
  return {
    leaves: ([block]: Block) => hasLeaves(block),
    limbs: ([block]: Block) => hasWood(block),
  };
}

/** For how many metres round a place nothing is missing, while these blocks are. */
export function clearance({ area }: Ground, missing: readonly Block[], x: number, z: number) {
  let gap = Infinity;
  for (const [block] of missing) gap = Math.min(gap, gapTo(area, block, x, z));
  return Math.max(0, gap - REACH);
}
