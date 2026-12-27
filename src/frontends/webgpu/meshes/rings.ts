import type { PlaceMap } from '../../../place/load.ts';
import { creekInstances } from './reaches.ts';
import type { Section } from './riffles.ts';

/** Drops that one instance of the rings stands for. Each lands somewhere new in its stretch every time. */
export const DROPS = 8;
/** How many there are to a square metre of water at any one time. It is a light rain. */
const THICK = 3.6;
/** Metres to a side of the squares that each have a drop to themselves where the ground is flooded. */
export const RING_SQUARE = 1 / Math.sqrt(THICK);
/** Squares to a side of the ground before the eye where drops are looked for in the pools. */
export const RING_SIDE = 76;
/** Metres past which they are too small to see. They have faded by then. */
export const RING_SIGHT = 32;

/** Lays out stretches of open water, from one section of the creek to the next, for the rain to fall on. */
export function seedRings(line: Section[], floorHeight: PlaceMap['floorHeight']) {
  const stretches = creekInstances(line.length);
  for (const [i, a] of line.slice(0, -1).entries()) {
    const b = line[i + 1]!;
    const run = Math.hypot(b.x - a.x, b.z - a.z);
    const wide = (a.left + a.right + b.left + b.right) / 2;
    if (run < 0.01 || wide < 0.2) continue;
    // The banks are not equally far from the line of the survey
    const side = (a.right - a.left + b.right - b.left) / 4;
    const x = (a.x + b.x) / 2 - a.tz * side;
    const z = (a.z + b.z) / 2 + a.tx * side;
    const y = (a.y + b.y) / 2;
    // It is dry under a bridge
    if (floorHeight(x, z) > y + 0.5) continue;
    stretches.add(
      i,
      Math.max(run, wide) / 2 + 0.75,
      [x, y, z],
      [(b.y - a.y) / run, (b.x - a.x) / run, (b.z - a.z) / run, run, wide],
      Math.max(1, Math.round((run * wide * THICK) / DROPS))
    );
  }
  return stretches.build();
}
