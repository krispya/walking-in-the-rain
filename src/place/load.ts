import type { Vec3 } from 'math';
import { readColumns } from './columns.ts';

/** A range of records in one block of ground: which block, the first record and how many. */
export type Block = [block: number, first: number, count: number];

/** What scripts/place/build.py wrote to place.json. x is to the east, y up and z to the south. */
export type Survey = {
  /** The corner of the ground in the north-west, how many metres it goes on for, and the size of a block. */
  area: { west: number; north: number; columns: number; rows: number; block: number };
  /** A point for every metre of the walk. */
  route: [x: number, z: number][];
  decks: { kind: 'foot' | 'road'; width: number; points: Vec3[] }[];
  /** Lines painted in the church lot, from one end to the other. */
  stripes: [x0: number, z0: number, x1: number, z1: number][];
  /** The middles of the streets with lines painted on them. */
  streets: { width: number; points: [x: number, z: number][] }[];
  /** The surface of the creek, and half its width. */
  creek: [x: number, y: number, z: number, half: number][];
  /** Boards to the height of a man, or white rails that can be seen through. */
  fences: { kind: 'board' | 'rail'; points: Vec3[] }[];
  /** The middle of the street that cars are seen on, from the north to the south. */
  traffic: [x: number, z: number][];
  /** Where each palm stands, and how high its crown reaches. */
  palms: [x: number, y: number, z: number, height: number][];
  tanks: [x: number, y: number, z: number, radius: number, height: number][];
  /** Trees near enough to the walk to bump into. */
  trunks: [x: number, z: number, radius: number][];
  leaves: Block[];
  limbs: Block[];
};

/** Reads a file of public/assets/place by its name. */
export type ReadAsset = (name: string) => Promise<ArrayBuffer>;

/** One corner of a wall or a roof, in metres. */
export const HOUSE_BYTES = 8;
export const HOUSE_WALL = 1;
export const SHED_WALL = 4;

/** A picture of the place from above, with so many bytes to a point of it. */
export type Chart = {
  width: number;
  height: number;
  channels: number;
  data: Uint8Array<ArrayBuffer>;
};

/** The ground, the way over it, and where things stand. */
export type PlaceMap = Awaited<ReturnType<typeof loadPlace>>;
/** The files of the trees, which scenery.ts makes something of. */
export type Growth = Awaited<ReturnType<typeof loadGrowth>>;

/** Turns whole numbers from the files back into metres. In step with packed() in build.py. */
export function unpack(area: Survey['area'], x: number, y: number, z: number): Vec3 {
  return [area.west + x / 64, y / 256 - 10, area.north + z / 64];
}

/** Lays the columns of a file side by side, as a picture. The numbers in it go up to `most`. */
function readChart(file: ArrayBuffer, width: number, most = 255): Chart {
  const columns = [...readColumns(file)];
  const channels = columns.length;
  const data = new Uint8Array(columns[0]!.length * channels);
  for (const [k, column] of columns.entries()) {
    for (let i = 0; i < column.length; i++) data[i * channels + k] = (column[i]! * 255) / most;
  }
  return { width, height: columns[0]!.length / width, channels, data };
}

export async function loadSurvey(read: ReadAsset) {
  return JSON.parse(new TextDecoder().decode(await read('place.json'))) as Survey;
}

/** Loads all that it takes to walk. The trees and the colors of the ground come later. */
export async function loadPlace(read: ReadAsset, surveyed = loadSurvey(read)) {
  const [survey, groundFile, coverFile, houses] = await Promise.all([
    surveyed,
    read('ground.bin'),
    read('cover.bin'),
    read('houses.bin'),
  ]);
  const { route, area, decks } = survey;
  const { west, north, columns, rows } = area;
  const [packed] = readColumns(groundFile);
  // In steps of two millimetres from a height of 140 metres, and the game counts from 150
  const heights = Float32Array.from(packed!, (h) => h / 500 - 10);

  /** The height of the bare ground. */
  function groundHeight(x: number, z: number) {
    const u = Math.min(columns - 1.001, Math.max(0, x - west));
    const v = Math.min(rows - 1.001, Math.max(0, z - north));
    const i = Math.floor(u);
    const j = Math.floor(v);
    const at = j * columns + i;
    const top = heights[at]! + (heights[at + 1]! - heights[at]!) * (u - i);
    const below = at + columns;
    const bottom = heights[below]! + (heights[below + 1]! - heights[below]!) * (u - i);
    return top + (bottom - top) * (v - j);
  }

  /** The height of what a foot comes down on, which over the creek is a bridge. */
  function floorHeight(x: number, z: number) {
    for (const { points, width } of decks) {
      for (let i = 0; i < points.length - 1; i++) {
        const [ax, ay, az] = points[i]!;
        const [bx, by, bz] = points[i + 1]!;
        const dx = bx - ax;
        const dz = bz - az;
        const t = ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz);
        if (t < 0 || t > 1) continue;
        if (Math.hypot(x - ax - dx * t, z - az - dz * t) > width / 2) continue;
        return Math.max(ay + (by - ay) * t, groundHeight(x, z));
      }
    }
    return groundHeight(x, z);
  }

  const length = route.length - 1;

  /** Where the walk is after so many metres. */
  function pointAt(along: number): [x: number, z: number] {
    const s = Math.min(length - 0.001, Math.max(0, along));
    const i = Math.floor(s);
    const [ax, az] = route[i]!;
    const [bx, bz] = route[i + 1]!;
    return [ax + (bx - ax) * (s - i), az + (bz - az) * (s - i)];
  }

  /** The yaw that faces along the walk, taken over a few metres so that it turns smoothly. */
  function yawAt(along: number, over = 2) {
    const middle = Math.min(length - over, Math.max(over, along));
    const [ax, az] = pointAt(middle - over);
    const [bx, bz] = pointAt(middle + over);
    return Math.atan2(ax - bx, az - bz);
  }

  /** How far along the walk the nearest point of it is, looking near a guess when there is one. */
  function nearest(x: number, z: number, guess?: number) {
    const from = guess === undefined ? 0 : Math.max(0, Math.floor(guess) - 12);
    const to = guess === undefined ? length : Math.min(length, Math.ceil(guess) + 12);
    let along = from;
    let across = Infinity;
    for (let i = from; i < to; i++) {
      const [ax, az] = route[i]!;
      const [bx, bz] = route[i + 1]!;
      const dx = bx - ax;
      const dz = bz - az;
      const t = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
      const away = Math.hypot(x - ax - dx * t, z - az - dz * t);
      if (away < across) {
        across = away;
        along = i + t;
      }
    }
    return { along, across };
  }

  return {
    ...survey,
    length,
    heights,
    /** How far inside the edge of the trail, the asphalt, the concrete and the creek bed it is. */
    cover: readChart(coverFile, (columns - 1) * 2),
    /** How green the ground is, and how deep in the shade of trees. Not there until loadGrowth is done. */
    damp: undefined as Chart | undefined,
    /** Triangles of the houses, HOUSE_BYTES to a corner. */
    houses,
    groundHeight,
    floorHeight,
    pointAt,
    yawAt,
    nearest,
  };
}

/** Loads what does not show until there is something on the paper. */
export async function loadGrowth(read: ReadAsset, place: PlaceMap) {
  const [leaves, limbs, damp] = await Promise.all(['leaves.bin', 'limbs.bin', 'damp.bin'].map(read));
  place.damp = readChart(damp!, place.area.columns - 1, 63);
  return { leaves: leaves!, limbs: limbs! };
}
