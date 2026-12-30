import type { Vec3 } from 'math';
import { holdBreath, type Breathe } from '../stream/breather.ts';
import { countColumns, readColumns, type Column } from './columns.ts';
import { creekProfile, lowerCreek } from './creek.ts';
import { endLimbs } from './limbs.ts';
import { findNearby } from './nearby.ts';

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
  /** Lines painted on the asphalt, and gutters let into it. A dash is how long each one is, and how far on the next begins. */
  paint: {
    color: 'white' | 'yellow' | 'blue' | 'concrete';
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
  /** and lanterns, each on top of a black post. */
  lanterns: [x: number, z: number, height: number][];
  hydrants: [x: number, z: number][];
  /** What is planted in a front yard, and how far across each is. */
  agaves: [x: number, z: number, across: number][];
  /** The surface of the creek and the half-width of the strip covering its high banks. */
  creek: [x: number, y: number, z: number, half: number][];
  /** Boards to the height of a man, or white rails that can be seen through. */
  fences: { kind: 'board' | 'rail'; points: Vec3[] }[];
  /** The middle of the street that cars are seen on, from the north to the south. */
  traffic: [x: number, z: number][];
  /** Where each palm stands, how high its crown reaches, how far out, and how far down from the top. */
  palms: [x: number, y: number, z: number, height: number, reach: number, depth: number][];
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
export type PlaceMap = ReturnType<typeof layMap>;
/** The same with all there is on the ground. */
export type WholePlace = Awaited<ReturnType<typeof loadWhole>>;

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
async function readChart(
  file: ArrayBuffer,
  width: number,
  most = 255,
  breathe = holdBreath
): Promise<Chart> {
  const channels = countColumns(file);
  let data = new Uint8Array(0);
  let k = 0;
  for (const column of readColumns(file)) {
    await breathe();
    if (!k) data = new Uint8Array(column.length * channels);
    for (let i = 0; i < column.length; i++) data[i * channels + k] = (column[i]! * 255) / most;
    k++;
    await breathe();
  }
  return { width, height: data.length / channels / width, channels, data };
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

/**
 * All of the ground is in opening.bin, but only so many metres apart, and in steps so many times larger.
 * Round the first of the walk it is there in full as well, for somebody is on it before the rest of it
 * has come.
 */
export const OPENING = { apart: 4, coarse: 8, ahead: 100, room: 44 };

/** Which of the ground is there in full from the first: the first point across and down, and how many. */
export function findOpening({ route, area: { west, north, columns, rows } }: Survey) {
  const { ahead, room } = OPENING;
  const first = route.slice(0, ahead);
  const [xs, zs] = [first.map(([x]) => x - west), first.map(([, z]) => z - north)];
  const [i, j] = [xs, zs].map((v) => Math.max(0, Math.floor(Math.min(...v) - room)));
  return {
    i: i!,
    j: j!,
    wide: Math.min(columns, Math.ceil(Math.max(...xs) + room)) - i!,
    deep: Math.min(rows, Math.ceil(Math.max(...zs) + room)) - j!,
  };
}

/** Points that are so far apart over so many metres, with one at either end. */
export const countApart = (long: number) => Math.ceil((long - 1) / OPENING.apart) + 1;

/** In steps of two millimetres from a height of 140 metres, and the game counts from 150. */
const toHeight = (step: number) => step / 500 - 10;

/** Reads the ground as well as it is known at first. In step with scripts/pack.ts. */
function readOpening(file: ArrayBuffer, survey: Survey) {
  const { columns, rows } = survey.area;
  const [broad, full] = [...readColumns(file)] as [Column, Column];
  const heights = new Float32Array(columns * rows);
  const across = countApart(columns);
  for (let j = 0; j < rows; j++) {
    const v = Math.min(countApart(rows) - 1.001, j / OPENING.apart);
    const above = Math.floor(v) * across;
    for (let i = 0; i < columns; i++) {
      const u = Math.min(across - 1.001, i / OPENING.apart);
      const at = above + Math.floor(u);
      const [s, t] = [u % 1, v % 1];
      const top = broad[at]! * (1 - s) + broad[at + 1]! * s;
      const bottom = broad[at + across]! * (1 - s) + broad[at + across + 1]! * s;
      heights[j * columns + i] = toHeight((top * (1 - t) + bottom * t) * OPENING.coarse);
    }
  }
  const { i, j, wide } = findOpening(survey);
  for (const [k, step] of full.entries())
    heights[(j + Math.floor(k / wide)) * columns + i + (k % wide)] = toHeight(step);
  return heights;
}

function layMap(survey: Survey, heights: Float32Array<ArrayBuffer>) {
  const { route, area, decks } = survey;
  const { west, north, columns, rows } = area;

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
    length,
    heights,
    /**
     * How far inside the edge of the trail, the asphalt, the concrete and the creek bed it is. Not there
     * until the place is whole.
     */
    cover: undefined as Chart | undefined,
    /** How green the ground is, how deep in the shade of trees and how thick with grass. Not there until loadGrowth is done. */
    damp: undefined as Chart | undefined,
    /** Not there until then either. */
    hills: undefined as Hills | undefined,
    groundHeight,
    floorHeight,
    pointAt,
    yawAt,
    nearest,
  };
}

/** Loads all that it takes to set out on white paper. */
export async function loadOpening(read: ReadAsset, surveyed = loadSurvey(read)) {
  const [survey, file] = await Promise.all([surveyed, read('opening.bin')]);
  return layMap(survey, readOpening(file, survey));
}

/**
 * Loads the ground in full and all that is built on it, and makes the place that is there already whole.
 * The trees and the colors of the ground come later.
 */
export async function loadWhole(
  read: ReadAsset,
  opened: PlaceMap | Promise<PlaceMap>,
  breathe = holdBreath
) {
  const [place, ...files] = await Promise.all([
    opened,
    ...['ground.bin', 'cover.bin', 'houses.bin', 'hydrant.bin'].map(read),
  ]);
  const [groundFile, coverFile, housesFile, hydrantFile] = files as [
    ArrayBuffer,
    ArrayBuffer,
    ArrayBuffer,
    ArrayBuffer,
  ];
  const { area, heights, groundHeight, floorHeight } = place;
  const cover = await readChart(coverFile, (area.columns - 1) * 2, 255, breathe);
  const houses = readHouses(housesFile, area);
  const hydrant = readModel(hydrantFile);
  await breathe();
  const [packed] = readColumns(groundFile);
  await breathe();
  // All at once from here, for somebody may be standing on it
  for (const [i, step] of packed!.entries()) heights[i] = toHeight(step);
  const channel = creekProfile(place.creek, groundHeight);
  const creek = lowerCreek(place, heights, groundHeight, floorHeight);
  return Object.assign(place, { channel, creek, cover, houses, hydrant });
}

/** Loads the whole of it at once. */
export const loadPlace = (read: ReadAsset, surveyed?: Promise<Survey>) =>
  loadWhole(read, loadOpening(read, surveyed));

/**
 * Loads what does not show until there is something on the paper: how damp the ground is, with the trees
 * that the walk begins among, and then the rest of the trees with the hills behind them. Those are only
 * asked for when the first are here, not to share the line with them.
 */
export function loadGrowth(
  read: ReadAsset,
  placed: PlaceMap | Promise<PlaceMap>,
  breathe = holdBreath
) {
  const ask = (...names: string[]) => Promise.all([placed, ...names.map(read)]);
  const first = ask('leaves-near.bin', 'limbs-near.bin', 'damp.bin');
  const others = first.then(() => ask('leaves-far.bin', 'limbs-far.bin', 'hills.bin'));
  const loadNear = async () => {
    const [place, leaves, limbs, file] = await first;
    const damp = await readChart(file!, place.area.columns - 1, 63, breathe);
    Object.assign(place, { damp });
    return { trees: await readTrees(place, 'near', leaves!, limbs!, breathe), damp };
  };
  const loadFar = async () => {
    const [place, leaves, limbs, file] = await others;
    const hills = readHills(file!);
    Object.assign(place, { hills });
    return { trees: await readTrees(place, 'far', leaves!, limbs!, breathe), hills };
  };
  return { near: loadNear(), far: loadFar() };
}

/** Some of the trees: the columns of their leaves and of their wood, and which records are in each block. */
export type Trees = Awaited<ReturnType<typeof readTrees>>;

async function readTrees(
  { route, area, leaves, limbs }: PlaceMap,
  part: 'near' | 'far',
  leavesFile: ArrayBuffer,
  limbsFile: ArrayBuffer,
  breathe: Breathe
) {
  const nearby = findNearby({ route, area });
  const isIn = (isNear: (block: Block) => boolean) => (block: Block) =>
    isNear(block) === (part === 'near');
  const read = async (file: ArrayBuffer) => {
    const columns: Column[] = [];
    for (const column of readColumns(file)) {
      columns.push(column);
      await breathe();
    }
    return columns;
  };
  return {
    leaves: { columns: await read(leavesFile), blocks: closeUp(leaves.filter(isIn(nearby.leaves))) },
    limbs: {
      columns: endLimbs(await read(limbsFile)) as Column[],
      blocks: closeUp(limbs.filter(isIn(nearby.limbs))),
    },
  };
}

/** The same blocks with nothing between the records of one and those of the next. */
function closeUp(blocks: Block[]) {
  let at = 0;
  return blocks.map(([block, , count]): Block => [block, (at += count) - count, count]);
}

type Records = { columns: Column[]; blocks: Block[] };

/** Puts the records of some blocks after those of others. */
export function joinRecords(parts: Records[]): Records {
  const [first, ...others] = parts as [Records, ...Records[]];
  if (!others.length) return first;
  const columns = first.columns.map((column, k) => {
    const all = parts.map((part) => part.columns[k]!);
    const length = all.reduce((sum, part) => sum + part.length, 0);
    const joined = new (column.constructor as Uint16ArrayConstructor)(length);
    let at = 0;
    for (const part of all) {
      joined.set(part, at);
      at += part.length;
    }
    return joined;
  });
  return { columns, blocks: closeUp(parts.flatMap(({ blocks }) => blocks)) };
}
