import { createActions, type World } from 'koota';
import type { Vec3 } from 'math';
import { BlocksView, BoxCollider, MeshCollider } from '../physics/traits.ts';
import { Transform } from '../spatial/traits.ts';
import type { Spells } from '../stream/breather.ts';
import { findOpening, WALLS, type PlaceMap, type WholePlace } from './load.ts';
import { createWayBack, markWithin, soundCreek, traceShore } from './roam.ts';
import { Homeward, IsEdge, Place } from './traits.ts';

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
/** How far in from where the ground stops nobody gets any further, and how high and deep that goes. */
const EDGE = 1;
const EDGE_HEIGHT = 60;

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

/** Lays the squares of ground that are asked for, each a metre across, over so many rows of them. */
function layGround(
  { area, heights }: PlaceMap,
  isWanted: (i: number, j: number) => boolean,
  from = 0,
  to = area.rows - 1
) {
  const { columns, west, north } = area;
  const names = new Int32Array(columns * (to - from + 1)).fill(-1);
  const positions: number[] = [];
  const indices: number[] = [];
  const corner = (i: number, j: number) => {
    const at = (j - from) * columns + i;
    if (names[at] === -1) {
      names[at] = positions.length / 3;
      positions.push(west + i, heights[j * columns + i]!, north + j);
    }
    return names[at]!;
  };
  for (let j = from; j < to; j++) {
    for (let i = 0; i < columns - 1; i++) {
      if (!isWanted(i, j)) continue;
      const a = corner(i, j);
      const b = corner(i, j + 1);
      const c = corner(i + 1, j);
      const d = corner(i + 1, j + 1);
      indices.push(a, b, c, c, b, d);
    }
  }
  return { positions: new Float32Array(positions), indices: new Uint32Array(indices) };
}

/** Rows of ground laid in one go, and things stood on it. */
const ROWS = 60;
const THINGS = 150;

/**
 * Lays the rest of the ground, and puts whatever near the walk a body cannot go through on it. Somebody
 * is walking already, so it goes a little at a time, with a frame between one yield and the next. The `posts` are
 * whatever else stands on it that is round and in the way, and how far out each goes.
 */
export function* settle(
  world: World,
  place: WholePlace,
  posts: readonly [x: number, z: number, radius: number][]
): Spells<void> {
  const { area } = place;
  const within = yield* markWithin(place, MARGIN);
  const { i, j, wide, deep } = findOpening(place);
  const isOpen = (u: number, v: number) => u >= i && u < i + wide - 1 && v >= j && v < j + deep - 1;
  const isLeft = (u: number, v: number) => within[v * area.columns + u]! > 0 && !isOpen(u, v);
  for (let row = 0; row < area.rows - 1; row += ROWS) {
    const piece = layGround(place, isLeft, row, Math.min(area.rows - 1, row + ROWS));
    if (piece.indices.length) world.spawn(MeshCollider(piece));
    yield;
  }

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
  yield;
  const depths = soundCreek(place);
  for (const [a, b] of yield* traceShore(place, depths)) {
    if (!isNear(a[0], a[2])) continue;
    const deep = (p: Vec3): Vec3 => [p[0], p[1] - SHORE_HEIGHT, p[2]];
    solid.wall(deep(a), deep(b), SHORE_HEIGHT * 2);
  }
  yield;
  world.spawn(MeshCollider(solid.build()));
  yield;
  world.spawn(BlocksView, MeshCollider(high.build()));
  yield;

  for (const [x, z] of place.hydrants) {
    world.spawn(
      Transform({ position: [x, place.groundHeight(x, z) + HYDRANT[1], z] }),
      BoxCollider({ halfExtents: HYDRANT })
    );
  }
  // Some trees lean over the path, and what the lidar took for the middle of one is in the way
  const standing = posts.filter(
    ([x, z, radius]) => isNear(x, z) && place.nearest(x, z).across >= 1.2 + radius
  );
  for (const [n, [x, z, radius]] of standing.entries()) {
    if (n % THINGS === 0) yield;
    world.spawn(
      Transform({ position: [x, place.groundHeight(x, z) + 1, z] }),
      BoxCollider({ halfExtents: [radius, 1.5, radius] })
    );
  }
  yield;
  world.add(Homeward({ wayBack: yield* createWayBack(place, within, depths, standing, walls) }));
  world.query(IsEdge).destroyAll();
}

export const placeActions = createActions((world) => ({
  /** Puts the ground underfoot where the walk begins, and keeps whoever is on it from leaving that. */
  open: (place: PlaceMap) => {
    world.add(Place(place));
    const { i, j, wide, deep } = findOpening(place);
    const isOpen = (u: number, v: number) => u >= i && u < i + wide - 1 && v >= j && v < j + deep - 1;
    world.spawn(MeshCollider(layGround(place, isOpen)));
    const edge = createSolid();
    const [west, north] = [place.area.west + i + EDGE, place.area.north + j + EDGE];
    const [east, south] = [west + wide - 1 - 2 * EDGE, north + deep - 1 - 2 * EDGE];
    const corners = [
      [west, -EDGE_HEIGHT, north],
      [east, -EDGE_HEIGHT, north],
      [east, -EDGE_HEIGHT, south],
      [west, -EDGE_HEIGHT, south],
    ] as [Vec3, Vec3, Vec3, Vec3];
    for (const [n, corner] of corners.entries())
      edge.wall(corner, corners[(n + 1) % 4]!, 2 * EDGE_HEIGHT);
    world.spawn(IsEdge, MeshCollider(edge.build()));
  },
}));
