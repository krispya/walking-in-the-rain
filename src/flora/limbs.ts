import type { Column } from '../stream/columns.ts';

/**
 * Most lengths of wood go on where the last one ended, so limbs.bin does not say again where that is. One
 * that the next in the file goes on from has this added to its kind, and nothing true about its end.
 */
export const GOES_ON = 128;

/** The columns of limbs.bin: from where, to where, how thick at either end, of what kind of tree and of which. */
export type LimbColumns = [
  ax: Column,
  ay: Column,
  az: Column,
  bx: Column,
  by: Column,
  bz: Column,
  foot: Column,
  tip: Column,
  kind: Column,
  tree: Column,
];

/** Puts the ends back that were left out. */
export function endLimbs(columns: Column[]) {
  const [ax, ay, az, bx, by, bz, foot, tip, kind] = columns as LimbColumns;
  for (let i = 0; i < kind.length; i++) {
    if (kind[i]! < GOES_ON) continue;
    kind[i]! -= GOES_ON;
    [bx[i], by[i], bz[i], tip[i]] = [ax[i + 1]!, ay[i + 1]!, az[i + 1]!, foot[i + 1]!];
  }
  return columns as LimbColumns;
}
