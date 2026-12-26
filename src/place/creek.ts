import type { Survey } from './load.ts';

/** Metres below the high water in build.py on this rainy walk. */
export const CREEK_DROP = 0.18;

type Height = (x: number, z: number) => number;

/** Measure the bed and both banks perpendicular to the current, at the given waterline. */
export function creekProfile(creek: Survey['creek'], groundHeight: Height) {
  let along = 0;
  return creek.map(([x, y, z, half], i) => {
    const before = creek[Math.max(0, i - 1)]!;
    const after = creek[Math.min(creek.length - 1, i + 1)]!;
    const dx = after[0] - before[0];
    const dz = after[2] - before[2];
    const length = Math.hypot(dx, dz) || 1;
    along += Math.hypot(x - before[0], z - before[2]);
    const tx = dx / length;
    const tz = dz / length;
    const floor = (side: number) => groundHeight(x - tz * side, z + tx * side);
    const bank = (hand: number) => {
      let d = 0;
      while (d < half && floor(d * hand) < y) d += 0.2;
      return d;
    };
    // Average the central three metres so a single pothole cannot make a riffle.
    let bed = 0;
    for (let j = -3; j <= 3; j++) bed += floor(j * 0.5) / 7;
    return { x, y, z, half, along, tx, tz, bed, left: bank(-1), right: bank(1) };
  });
}

export type Section = ReturnType<typeof creekProfile>[number];

/** Keep a shallow channel through the bridges where the survey fills in the bed. */
export function lowerCreek(
  survey: Survey,
  heights: Float32Array,
  groundHeight: Height,
  floorHeight: Height
) {
  const { west, north, columns, rows } = survey.area;
  // build.py maps the creek after heavy rain. Keep that footprint for the gravel bars
  // and let the shape of the bed decide where a lower surface meets each bank.
  const creek: Survey['creek'] = survey.creek.map(([x, y, z, half]) => [x, y - CREEK_DROP, z, half]);

  // A rounded trough under the road bridge leaves the deck and deeper pools alone.
  for (const [x, y, z] of creek) {
    const bed = groundHeight(x, z);
    if (bed < y - 0.1 || floorHeight(x, z) <= bed) continue;
    const u = x - west;
    const v = z - north;
    for (let j = Math.max(0, Math.ceil(v - 3)); j <= Math.min(rows - 1, v + 3); j++) {
      for (let i = Math.max(0, Math.ceil(u - 3)); i <= Math.min(columns - 1, u + 3); i++) {
        const r2 = (i - u) ** 2 + (j - v) ** 2;
        const at = j * columns + i;
        heights[at] = Math.min(heights[at]!, y - 0.16 + 0.04 * r2);
      }
    }
  }
  return creek;
}
