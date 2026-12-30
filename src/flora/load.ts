import { layDamp, raiseHills, type PlaceMap, type ReadAsset, type Survey } from '../place/load.ts';
import { holdBreath, type Breathe } from '../stream/breather.ts';
import { readColumns, type Column } from '../stream/columns.ts';
import { endLimbs } from './limbs.ts';
import { findNearby } from './nearby.ts';

/** A range of records in one block of ground: which block, the first record and how many. */
export type Block = [block: number, first: number, count: number];

/** What place.json says of all that grows there. */
export type Planting = {
  /** Where each palm stands, how high its crown reaches, how far out, and how far down from the top. */
  palms: [x: number, y: number, z: number, height: number, reach: number, depth: number][];
  /** The same for the one that has fans and not fronds. Its trunk is among the limbs. */
  fanPalms: [x: number, y: number, z: number, height: number][];
  /** What is planted in a front yard, and how far across each is. */
  agaves: [x: number, z: number, across: number][];
  /** Trees near enough to the walk to bump into. */
  trunks: [x: number, z: number, radius: number][];
  leaves: Block[];
  limbs: Block[];
};

/** Reads that out of the survey. It is in the same file as the rest, for one comes sooner than two. */
export function readPlanting(survey: Survey): Planting {
  const { palms, fanPalms, agaves, trunks, leaves, limbs } = survey as Survey & Planting;
  return { palms, fanPalms, agaves, trunks, leaves, limbs };
}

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
    const damp = await layDamp(place, file!, breathe);
    return { trees: await readTrees(place, 'near', leaves!, limbs!, breathe), damp };
  };
  const loadFar = async () => {
    const [place, leaves, limbs, file] = await others;
    const hills = raiseHills(place, file!);
    return { trees: await readTrees(place, 'far', leaves!, limbs!, breathe), hills };
  };
  return { near: loadNear(), far: loadFar() };
}

/** Some of the trees: the columns of their leaves and of their wood, and which records are in each block. */
export type Trees = Awaited<ReturnType<typeof readTrees>>;

async function readTrees(
  place: PlaceMap,
  part: 'near' | 'far',
  leavesFile: ArrayBuffer,
  limbsFile: ArrayBuffer,
  breathe: Breathe
) {
  const { leaves, limbs } = readPlanting(place);
  const nearby = findNearby(place);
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
