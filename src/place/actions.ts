import { createActions } from 'koota';
import type { Vec3 } from 'math';
import { BlocksView, BoxCollider, MeshCollider } from '../physics/traits.ts';
import { Transform } from '../spatial/traits.ts';
import { WALLS, type PlaceMap } from './load.ts';
import { createWayBack, markWithin, soundCreek, traceShore } from './roam.ts';
import { Homeward, Place } from './traits.ts';

/** How far past where anyone can go there is still something to stand on, and to bump into. */
const MARGIN = 4;
const FENCE_HEIGHT = 1.85;
const RAIL_HEIGHT = 1.2;
/** How high whatever keeps a child out of the water goes, and how far down into it. */
const SHORE_HEIGHT = 1.5;
/** How far down it is from any bridge to the ground, at the most. */
const UNDER_BRIDGE = 8;
/** Half as wide and half as high as a hydrant. */
const HYDRANT: Vec3 = [0.12, 0.38, 0.12];
/** The same for the trunk of a palm. */
const PALM = 0.36;

/** Gathers triangles that stop a body from either side. */
function createSolid() {
  const positions: number[] = [];
  const indices: number[] = [];
  return {
    triangle(a: Vec3, b: Vec3, c: Vec3) {
      const first = positions.length / 3;
      positions.push(...a, ...b, ...c);
      indices.push(first, first + 1, first + 2, first, first + 2, first + 1);
    },
    wall(a: Vec3, b: Vec3, height: number) {
      const up = (p: Vec3): Vec3 => [p[0], p[1] + height, p[2]];
      this.triangle(a, b, up(b));
      this.triangle(a, up(b), up(a));
    },
    build: () => ({
      positions: new Float32Array(positions),
      indices: new Uint32Array(indices),
    }),
  };
}

/** The ground that there is any way to stand on, a metre to a square. */
function layGround({ area, heights }: PlaceMap, within: Uint8Array) {
  const { columns, rows, west, north } = area;
  const names = new Int32Array(columns * rows).fill(-1);
  const positions: number[] = [];
  const indices: number[] = [];
  const corner = (i: number, j: number) => {
    const at = j * columns + i;
    if (names[at] === -1) {
      names[at] = positions.length / 3;
      positions.push(west + i, heights[at]!, north + j);
    }
    return names[at]!;
  };
  for (let j = 0; j < rows - 1; j++) {
    for (let i = 0; i < columns - 1; i++) {
      if (!within[j * columns + i]) continue;
      const a = corner(i, j);
      const b = corner(i, j + 1);
      const c = corner(i + 1, j);
      const d = corner(i + 1, j + 1);
      indices.push(a, b, c, c, b, d);
    }
  }
  return { positions: new Float32Array(positions), indices: new Uint32Array(indices) };
}

export const placeActions = createActions((world) => ({
  /** Puts the ground underfoot, and whatever near the walk a body cannot go through. */
  settle: (place: PlaceMap) => {
    world.add(Place(place));
    const { area } = place;
    const within = markWithin(place, MARGIN);
    world.spawn(MeshCollider(layGround(place, within)));

    const solid = createSolid();
    // What a camera can look over is kept apart from what it cannot
    const high = createSolid();
    const isNear = (x: number, z: number) =>
      within[Math.round(z - area.north) * area.columns + Math.round(x - area.west)]! > 0;
    const walls: [Vec3, Vec3][] = [];
    for (const { points, width } of place.decks) {
      for (let i = 0; i < points.length - 1; i++) {
        const [a, b] = [points[i]!, points[i + 1]!];
        const length = Math.hypot(b[0] - a[0], b[2] - a[2]);
        const x = ((b[2] - a[2]) / length) * (width / 2);
        const z = (-(b[0] - a[0]) / length) * (width / 2);
        const edge = (p: Vec3, side: number): Vec3 => [p[0] + x * side, p[1], p[2] + z * side];
        solid.triangle(edge(a, -1), edge(a, 1), edge(b, 1));
        solid.triangle(edge(a, -1), edge(b, 1), edge(b, -1));
        for (const side of [-1, 1]) {
          const [from, to] = [edge(a, side), edge(b, side)];
          solid.wall(from, to, RAIL_HEIGHT);
          // Nobody gets in under a bridge
          solid.wall(from, to, -UNDER_BRIDGE);
          walls.push([from, to]);
        }
      }
    }
    for (const { kind, points } of place.fences) {
      const [side, height] = kind === 'rail' ? [solid, RAIL_HEIGHT] : [high, FENCE_HEIGHT];
      for (let i = 0; i < points.length - 1; i++) {
        side.wall(points[i]!, points[i + 1]!, height);
        walls.push([points[i]!, points[i + 1]!]);
      }
    }
    for (const { kind, corners } of place.houses) {
      if (!WALLS.has(kind)) continue;
      const [a, b, c] = corners;
      if (!isNear(a[0], a[2])) continue;
      high.triangle(a, b, c);
      walls.push([a, b], [b, c]);
    }
    const depths = soundCreek(place);
    for (const [a, b] of traceShore(place, depths)) {
      if (!isNear(a[0], a[2])) continue;
      const deep = (p: Vec3): Vec3 => [p[0], p[1] - SHORE_HEIGHT, p[2]];
      solid.wall(deep(a), deep(b), SHORE_HEIGHT * 2);
    }
    world.spawn(MeshCollider(solid.build()));
    world.spawn(BlocksView, MeshCollider(high.build()));

    for (const [x, z] of place.hydrants) {
      world.spawn(
        Transform({ position: [x, place.groundHeight(x, z) + HYDRANT[1], z] }),
        BoxCollider({ halfExtents: HYDRANT })
      );
    }
    // Some lean over the path, and what the lidar took for the middle of the tree is in the way
    const palms = place.palms.map(([x, , z]): [number, number, number] => [x, z, PALM]);
    const trunks = [...place.trunks, ...palms].filter(
      ([x, z, radius]) => isNear(x, z) && place.nearest(x, z).across >= 1.2 + radius
    );
    for (const [x, z, radius] of trunks) {
      world.spawn(
        Transform({ position: [x, place.groundHeight(x, z) + 1, z] }),
        BoxCollider({ halfExtents: [radius, 1.5, radius] })
      );
    }
    world.add(Homeward({ wayBack: createWayBack(place, within, depths, trunks, walls) }));
  },
}));
