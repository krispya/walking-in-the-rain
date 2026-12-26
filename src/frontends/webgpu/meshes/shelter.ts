import { vec3, type Vec3 } from 'math';
import type { WholePlace } from '../../../place/load.ts';

/**
 * How much of the sky the roofs keep off what is under them: the back of a porch, the top of a wall below
 * the eaves. The eye may not see the roof that does it, so this cannot be told from the picture alone.
 */

/** Cells to a metre that the roofs are laid out in. */
const FINE = 2;
/** What build.py says is a roof. */
const ROOFS = new Set([0, 2]);
/** How steeply a wall looks up, how far to either side, and how far a roof can be to matter, in metres. */
const RISES = [0.35, 0.65, 1.1, 1.9];
const TURNS = [-0.7, 0, 0.7];
const REACH = 3.2;
/** Roofs that stand out less than this are eaves, which the picture has shade enough for. */
const DEEP = 0.9;
const LOOKS = 9;
/** Sides shorter than this are never cut, in metres, nor are those along which the shade changes less. */
const SHORTEST = 0.8;
const STEP = 0.25;
/** How many times over a piece is halved at most. */
const MOST_CUTS = 8;

/** The houses are many, so it stops for breath between them. */
export function* createShelter({ area, houses }: Pick<WholePlace, 'area' | 'houses'>) {
  const { west, north } = area;
  const [columns, rows] = [area.columns * FINE, area.rows * FINE];
  /** The lowest roof over each cell. */
  const roofs = new Float32Array(columns * rows).fill(Infinity);
  const cellAt = (x: number, z: number) => {
    const [i, j] = [Math.floor((x - west) * FINE), Math.floor((z - north) * FINE)];
    return i < 0 || j < 0 || i >= columns || j >= rows ? -1 : j * columns + i;
  };
  for (const [n, { kind, corners }] of houses.entries()) {
    if (n % 200 === 0) yield;
    if (!ROOFS.has(kind)) continue;
    const [a, b, c] = corners;
    const wide = Math.max(
      Math.hypot(b[0] - a[0], b[2] - a[2]),
      Math.hypot(c[0] - a[0], c[2] - a[2]),
      Math.hypot(c[0] - b[0], c[2] - b[2])
    );
    const steps = Math.ceil(wide * FINE * 1.5) || 1;
    for (let i = 0; i <= steps; i++) {
      for (let j = 0; i + j <= steps; j++) {
        const [u, v] = [i / steps, j / steps];
        const on = (k: 0 | 1 | 2) => a[k] + (b[k] - a[k]) * u + (c[k] - a[k]) * v;
        const cell = cellAt(on(0), on(2));
        if (cell >= 0) roofs[cell] = Math.min(roofs[cell]!, on(1));
      }
    }
  }
  const roofAt = (x: number, z: number) => roofs[cellAt(x, z)] ?? Infinity;

  /** Whether a roof is in the way of whoever looks up from there. */
  function isHid([x, y, z]: Readonly<Vec3>, dx: number, dz: number, rise: number) {
    const far = Math.min(REACH, REACH / rise);
    let isUnder = false;
    for (let k = 0.5; k <= LOOKS; k++) {
      const s = (far * k) / LOOKS;
      const roof = roofAt(x + dx * s, z + dz * s);
      if (roof === Infinity) isUnder = false;
      else if (y + rise * s < roof) isUnder = true;
      else if (isUnder) return true;
    }
    return false;
  }

  /** How much of the sky there is to see from a wall that faces some way, from 0 to 1. */
  function openAt(p: Readonly<Vec3>, [nx, , nz]: Readonly<Vec3>) {
    let hid = 0;
    for (const turn of TURNS) {
      const [c, s] = [Math.cos(turn), Math.sin(turn)];
      const [dx, dz] = [nx * c - nz * s, nx * s + nz * c];
      const roof = roofAt(p[0] + (dx * DEEP) / c, p[2] + (dz * DEEP) / c);
      if (roof < p[1] || roof === Infinity) continue;
      for (const rise of RISES) if (isHid(p, dx, dz, rise)) hid++;
    }
    return 1 - hid / (TURNS.length * RISES.length);
  }

  return {
    openAt,
    /** The same from a floor. */
    openOver(p: Readonly<Vec3>) {
      let hid = roofAt(p[0], p[2]) > p[1] + 0.3 && roofAt(p[0], p[2]) < p[1] + REACH + 0.6 ? 2 : 0;
      for (let k = 0; k < 8; k++)
        if (isHid(p, Math.cos((k * Math.PI) / 4), Math.sin((k * Math.PI) / 4), 0.9)) hid++;
      return 1 - hid / 10;
    },
    /** Which way a wall faces, for its corners may go round either way: to the side with no house on it. */
    outward([x, , z]: Readonly<Vec3>, [nx, , nz]: Readonly<Vec3>): Vec3 {
      const covered = (side: number) => roofAt(x + nx * side, z + nz * side) < Infinity;
      return covered(-1.6) && !covered(1.6) ? [nx, 0, nz] : [-nx, 0, -nz];
    },
    /** Whether there is a roof so close over any of these that the shade of it shows on them. */
    isNear(corners: readonly Readonly<Vec3>[]) {
      const [xs, ys, zs] = ([0, 1, 2] as const).map((k) => corners.map((p) => p[k]));
      const [low, high] = [Math.min(...ys!), Math.max(...ys!)];
      for (let x = Math.min(...xs!) - 1; x <= Math.max(...xs!) + 1.4; x += 1 / FINE) {
        for (let z = Math.min(...zs!) - 1; z <= Math.max(...zs!) + 1.4; z += 1 / FINE) {
          const roof = roofAt(x, z);
          if (roof > low && roof < high + REACH) return true;
        }
      }
      return false;
    },
  };
}

/**
 * Cuts a triangle up wherever the shade changes along one of its sides, and calls back with what is left.
 * It goes by the sides alone, so another that shares one is cut in the same places and no gap opens.
 */
export function cutUp(
  [a, b, c]: readonly Vec3[],
  openAt: (p: Vec3) => number,
  add: (a: Vec3, b: Vec3, c: Vec3) => void
) {
  const isUneven = (p: Vec3, q: Vec3) => {
    if (vec3.distance(p, q) < SHORTEST) return false;
    let [low, high] = [1, 0];
    for (let k = 0; k <= 4; k++) {
      const open = openAt(vec3.lerp(vec3.create(), p, q, k / 4));
      [low, high] = [Math.min(low, open), Math.max(high, open)];
    }
    return high - low > STEP;
  };
  const cut = (a: Vec3, b: Vec3, c: Vec3, cuts = 0) => {
    // The longest of the uneven sides goes first, or the pieces turn into slivers
    const sides = (
      [
        [a, b, c],
        [b, c, a],
        [c, a, b],
      ] as const
    )
      .filter(([p, q]) => isUneven(p, q))
      .sort(([p, q], [r, s]) => vec3.distance(r, s) - vec3.distance(p, q));
    if (!sides[0] || cuts === MOST_CUTS) return add(a, b, c);
    const [p, q, far] = sides[0];
    const half = vec3.lerp(vec3.create(), p, q, 0.5);
    cut(p, half, far, cuts + 1);
    cut(half, q, far, cuts + 1);
  };
  cut(a!, b!, c!);
}
