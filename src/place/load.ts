import type { Vec3 } from 'math';
import { readColumns, type Column } from './columns.ts';
import { creekProfile, lowerCreek } from './creek.ts';

/** A range of records in one block of ground: which block, the first record and how many. */
export type Block = [block: number, first: number, count: number];

/** What scripts/place/build.py wrote to place.json. x is to the east, y up and z to the south. */
export type Survey = {
  /** The corner of the ground in the north-west, how many metres it goes on for, and the size of a block. */
  area: { west: number; north: number; columns: number; rows: number; block: number };
  /** A point for every metre of the walk. */
  route: [x: number, z: number][];
  /** The bridges, and on the one for cars how wide the walk is on the west and on the east. */
  decks: {
    kind: 'foot' | 'road';
    width: number;
    walks: [west: number, east: number] | null;
    points: Vec3[];
  }[];
  /** Lines painted on the asphalt. A dash is how long each one is, and how far on the next begins. */
  paint: {
    color: 'white' | 'yellow' | 'blue';
    width: number;
    dash?: [long: number, every: number];
    points: [x: number, z: number][];
  }[];
  /** Arrows on the asphalt, turned from the east toward the north. */
  arrows: [x: number, z: number, turn: number][];
  /** Low edges of concrete between the asphalt and what is beside it. */
  curbs: { isRed: boolean; points: [x: number, z: number][] }[];
  /** Lamps on poles, and which way the arm of one goes that hangs over the street. */
  lamps: [x: number, z: number, height: number, arm: number | null][];
  hydrants: [x: number, z: number][];
  /** What is planted in a front yard, and how far across each is. */
  agaves: [x: number, z: number, across: number][];
  /** The surface of the creek and the half-width of the strip covering its high banks. */
  creek: [x: number, y: number, z: number, half: number][];
  /** Boards to the height of a man, or white rails that can be seen through. */
  fences: { kind: 'board' | 'rail'; points: Vec3[] }[];
  /** The middle of the street that cars are seen on, from the north to the south. */
  traffic: [x: number, z: number][];
  /** Where each palm stands, and how high its crown reaches. */
  palms: [x: number, y: number, z: number, height: number][];
  /** The same for the one that has fans and not fronds. Its trunk is among the limbs. */
  fanPalms: [x: number, y: number, z: number, height: number][];
  tanks: [x: number, y: number, z: number, radius: number, height: number][];
  /** Trees near enough to the walk to bump into. */
  trunks: [x: number, z: number, radius: number][];
  leaves: Block[];
  limbs: Block[];
};

/** Reads a file of public/assets/place by its name. */
export type ReadAsset = (name: string) => Promise<ArrayBuffer>;

/** The kinds of triangle that nobody can walk through: walls of plaster, of boards and of brick, and hedges. */
export const WALLS: ReadonlySet<number> = new Set([1, 4, 11, 13]);

/** A picture of the place from above, with so many bytes to a point of it. */
export type Chart = {
  width: number;
  height: number;
  channels: number;
  data: Uint8Array<ArrayBuffer>;
};

/** The picture of the hills round the valley that scripts/place/hills.py takes, and the steps its skyline is in. */
export const HILLS = { columns: 4096, rows: 64, steep: 50000 };

/** The hills all the way round, clockwise from 30 degrees east of north. */
export type Hills = {
  /** The tangent of how high they stand over the horizon in each direction. */
  skyline: Float32Array<ArrayBuffer>;
  /** From there down to the horizon: how light they are, how far off, how near an oak and how misty. */
  picture: Chart;
};

/** The ground, the way over it, and where things stand. */
export type PlaceMap = Awaited<ReturnType<typeof loadPlace>>;
/** The files of the trees, which scenery.ts makes something of. */
export type Growth = Awaited<ReturnType<typeof loadGrowth>>;

/** Turns whole numbers from the files back into metres. In step with packed() in build.py. */
export function unpack(area: Survey['area'], x: number, y: number, z: number): Vec3 {
  return [area.west + x / 64, y / 256 - 10, area.north + z / 64];
}

/** The triangles of the houses: the corners of each, what it is of, and the colors of its house. */
function readHouses(file: ArrayBuffer, area: Survey['area']) {
  const [x, y, z, back, kinds, tints] = [...readColumns(file)] as [
    Column,
    Column,
    Column,
    Column,
    Column,
    Column,
  ];
  let newest = 0;
  const at = Array.from(back, (count) => (count ? newest - count : newest++));
  const corner = (i: number) => unpack(area, x[at[i]!]!, y[at[i]!]!, z[at[i]!]!);
  return Array.from(kinds, (kind, i) => ({
    kind,
    tint: tints[i]!,
    corners: [corner(i * 3), corner(i * 3 + 1), corner(i * 3 + 2)] as [Vec3, Vec3, Vec3],
  }));
}

/** A thing modeled once, to stand wherever there is one like it. */
export type Model = {
  positions: Vec3[];
  normals: Vec3[];
  /** How much of the sky each corner sees, from 0 to 1, and which of its materials it is of. */
  open: number[];
  stuff: number[];
  indices: Column;
};

function readModel(file: ArrayBuffer): Model {
  const columns = [...readColumns(file)];
  const [x, y, z, nx, ny, nz, open, stuff] = columns as [
    ...[Column, Column, Column],
    ...[Column, Column, Column],
    Column,
    Column,
  ];
  const meters = (v: number) => v / 10000 - 2;
  const way = (v: number) => v / 127 - 1;
  return {
    positions: Array.from(x, (_, i) => [meters(x[i]!), meters(y[i]!), meters(z[i]!)]),
    normals: Array.from(x, (_, i) => [way(nx[i]!), way(ny[i]!), way(nz[i]!)]),
    open: Array.from(open, (v) => v / 255),
    stuff: Array.from(stuff),
    indices: columns[8]!,
  };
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

function readHills(file: ArrayBuffer): Hills {
  const [skyline, ...layers] = [...readColumns(file)] as [Column, ...Column[]];
  const { columns: width, rows: height, steep } = HILLS;
  const channels = layers.length;
  const data = new Uint8Array(width * height * channels);
  for (const [k, layer] of layers.entries())
    for (let i = 0; i < layer.length; i++) data[i * channels + k] = layer[i]!;
  return {
    skyline: Float32Array.from(skyline, (v) => v / steep),
    picture: { width, height, channels, data },
  };
}

export async function loadSurvey(read: ReadAsset) {
  return JSON.parse(new TextDecoder().decode(await read('place.json'))) as Survey;
}

/** Loads all that it takes to walk. The trees and the colors of the ground come later. */
export async function loadPlace(read: ReadAsset, surveyed = loadSurvey(read)) {
  const [survey, groundFile, coverFile, housesFile, hydrantFile] = await Promise.all([
    surveyed,
    read('ground.bin'),
    read('cover.bin'),
    read('houses.bin'),
    read('hydrant.bin'),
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

  /**
   * The height of what a foot comes down on, which over the creek is a bridge. A bridge that is higher
   * than `head` is overhead, and does not count.
   */
  function floorHeight(x: number, z: number, head = Infinity) {
    for (const { points, width } of decks) {
      for (let i = 0; i < points.length - 1; i++) {
        const [ax, ay, az] = points[i]!;
        const [bx, by, bz] = points[i + 1]!;
        const dx = bx - ax;
        const dz = bz - az;
        const t = ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz);
        if (t < 0 || t > 1) continue;
        if (Math.hypot(x - ax - dx * t, z - az - dz * t) > width / 2) continue;
        const deck = ay + (by - ay) * t;
        if (deck > head) continue;
        return Math.max(deck, groundHeight(x, z));
      }
    }
    return groundHeight(x, z);
  }

  const channel = creekProfile(survey.creek, groundHeight);
  const creek = lowerCreek(survey, heights, groundHeight, floorHeight);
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

  /** Which point of the walk is nearest, looking near a guess when there is one, and on which side of it this is. */
  function nearest(x: number, z: number, guess?: number) {
    const from = guess === undefined ? 0 : Math.max(0, Math.floor(guess) - 12);
    const to = guess === undefined ? length : Math.min(length, Math.ceil(guess) + 12);
    let along = from;
    let across = Infinity;
    let isLeft = false;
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
        isLeft = (x - ax - dx * t) * dz > (z - az - dz * t) * dx;
      }
    }
    return { along, across, isLeft };
  }

  return {
    ...survey,
    channel,
    creek,
    length,
    heights,
    /** How far inside the edge of the trail, the asphalt, the concrete and the creek bed it is. */
    cover: readChart(coverFile, (columns - 1) * 2),
    /** How green the ground is, how deep in the shade of trees and how thick with grass. Not there until loadGrowth is done. */
    damp: undefined as Chart | undefined,
    /** Not there until then either. */
    hills: undefined as Hills | undefined,
    houses: readHouses(housesFile, area),
    hydrant: readModel(hydrantFile),
    groundHeight,
    floorHeight,
    pointAt,
    yawAt,
    nearest,
  };
}

/** Loads what does not show until there is something on the paper. */
export async function loadGrowth(read: ReadAsset, place: PlaceMap) {
  const [leaves, limbs, damp, hills] = await Promise.all(
    ['leaves.bin', 'limbs.bin', 'damp.bin', 'hills.bin'].map(read)
  );
  place.damp = readChart(damp!, place.area.columns - 1, 63);
  place.hills = readHills(hills!);
  return { leaves: leaves!, limbs: limbs! };
}
