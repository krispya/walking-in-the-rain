import type { Vec3 } from 'math';
import { mulberry32 } from 'math/random';
import type { LimbColumns } from '../../flora/limbs.ts';
import { joinRecords, type Block, type Planting, type Trees } from '../../flora/load.ts';
import { unpack, type PlaceMap, type WholePlace } from '../../place/load.ts';
import { workInSpells, type Breathe } from '../../stream/breather.ts';
import type { Column } from '../../stream/columns.ts';
import { gatherMasses, LEAF_WORDS, LEAST_MASS_DABS, MASS_DABS } from './crowns.ts';
import {
  BLADE_LEVELS,
  bladeLevel,
  bladesAt,
  clumpShare,
  FAR_SHADE_SHARE,
  finestLimb,
  grainOf,
  groundLevel,
  isDab,
  isMassDab,
  LEAST_LEAF_DABS,
  leafDabs,
  leafletCount,
  limbSides,
  massDabs,
  SHOOT_SIGHT,
  stemSight,
  SHOOTS,
  twigSight,
} from './detail.ts';
import { openBuffer } from './gpu.ts';
import type { Mesh } from './meshes/builder.ts';
import { mossLayers } from './meshes/creek.ts';
import { bubblesPerRaft } from './meshes/foam.ts';
import { buildBeyond, indexGround } from './meshes/ground.ts';
import {
  FRONDS,
  growFronds,
  indexBlades,
  indexFrond,
  indexLimbs,
  indexQuads,
  joinLimbs,
  LIMB_WORDS,
  PINNAE,
} from './meshes/plants.ts';
import { DROPS, RING_SIDE, RING_SIGHT } from './meshes/rings.ts';
import { indexShore } from './meshes/shore.ts';
import { sortByBlock, type Structures } from './meshes/structures.ts';
import type { OpeningPipelines, Pipelines } from './pipelines.ts';
import type { Lawn, Quality } from './quality.ts';
import { awayFrom, emptyBox, growBox, type Box, type Sight } from './sight.ts';
import { SHADES } from './sun.ts';
import { gatherWood, growTwigs, type Wood } from './twigs.ts';

/** Past this the lidar was not read for trees, and there are none to draw. */
const LEAF_SIGHT = 420;
/** Room round the middle of a clump for its leaves, and round a limb for the wind to move it. */
const LEAF_ROOM = 4;
const LIMB_ROOM = 0.6;
/** Room round the head of a palm for its fronds. */
const FROND_ROOM = 7;
/** A limb leaves no mark in a shadow if its radius is less than this share of a pixel of it. */
const TWIG = 0.3;
/** How many tiles of grass could be in sight. */
const countTiles = (lawns: readonly Lawn[], tile: number) =>
  lawns.reduce((sum, { cell, reach }) => sum + (Math.ceil((2 * reach) / (cell * tile)) + 1) ** 2, 0);

export type MeshBuffers = { vertices: GPUBuffer; indices: GPUBuffer; count: number };
export type Scenery = Awaited<ReturnType<typeof createScenery>>;
/** Records or indices that are drawn together, the room they take up between them and, for leaves, their grainOf. */
export type Range = { box: Box; first: number; count: number; grain?: number };

export function createUploads(device: GPUDevice) {
  const buffers: GPUBuffer[] = [];
  /** Makes a buffer to be filled in before it is unmapped. */
  const open = (label: string, bytes: number, usage: GPUBufferUsageFlags) => {
    const size = Math.ceil(bytes / 4) * 4;
    const buffer = device.createBuffer({ label, size, usage, mappedAtCreation: true });
    buffers.push(buffer);
    return buffer;
  };
  const upload = (label: string, data: ArrayBufferView, usage: GPUBufferUsageFlags) => {
    const buffer = open(label, data.byteLength, usage);
    new Uint8Array(openBuffer(buffer)).set(
      new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
    );
    buffer.unmap();
    return buffer;
  };
  return {
    open,
    upload,
    uploadMesh: (label: string, { vertices, indices }: Mesh): MeshBuffers => ({
      vertices: upload(`${label} vertices`, vertices, GPUBufferUsage.VERTEX),
      indices: upload(`${label} indices`, indices, GPUBufferUsage.INDEX),
      count: indices.length,
    }),
    destroy() {
      for (const buffer of buffers) buffer.destroy();
    },
  };
}

/** Notes the room a block takes up, from the least and the most of each number in its records. */
function createMeasure(area: PlaceMap['area'], room: number) {
  const least: Vec3 = [Infinity, Infinity, Infinity];
  const most: Vec3 = [0, 0, 0];
  return {
    note(x: number, y: number, z: number) {
      least[0] = Math.min(least[0], x);
      least[1] = Math.min(least[1], y);
      least[2] = Math.min(least[2], z);
      most[0] = Math.max(most[0], x);
      most[1] = Math.max(most[1], y);
      most[2] = Math.max(most[2], z);
    },
    box() {
      const box = emptyBox();
      for (const corner of [least, most]) growBox(box, unpack(area, ...corner), room);
      return box;
    },
  };
}

type Uploads = ReturnType<typeof createUploads>;

/** Lays out the clumps of leaves as LEAF_LAYOUT has them. In step with scripts/pack.ts. */
async function growLeaves(
  { open }: Uploads,
  { area, groundHeight }: PlaceMap,
  { columns, blocks }: Trees['leaves'],
  wood: Wood,
  breathe: Breathe
) {
  const [x, y, z, kind, size, facingX, facingY, facingZ, bare, tree, up] = columns as [
    Column,
    ...Column[],
  ] &
    Record<number, Column>;
  const buffer = open('Leaves', x.length * LEAF_WORDS * 2, GPUBufferUsage.VERTEX);
  const words = new Uint16Array(openBuffer(buffer));
  const facing = (level: number) => Math.round((level * 254) / 31 - 127) & 255;
  const share = (level: number) => Math.round((level * 255) / 31);
  // Up from where a height of nothing is as it is packed
  const groundAt = (x: number, z: number) => groundHeight(area.west + x, area.north + z) + 10;
  const state = mulberry32.create(5);
  const ranges: Range[] = [];
  const masses: Range[] = [];
  const heaps: Uint16Array[] = [];
  let heaped = 0;
  for (const [, first, count] of blocks) {
    const measure = createMeasure(area, LEAF_ROOM);
    // The file has neighbors next to each other. They are shuffled here, so that any number of them
    // from the first is an even share, and each is told how far down it is for the shader to know
    // when to let it go.
    const order = Uint32Array.from({ length: count }, (_, i) => first + i);
    let largest = 0;
    for (let i = 0; i < count; i++) {
      const other = i + Math.floor(mulberry32.sample(state) * (count - i));
      const from = order[other]!;
      order[other] = order[i]!;
      const at = (first + i) * LEAF_WORDS;
      words[at] = x[from]! * 4;
      words[at + 1] = y![from]! * 16;
      words[at + 2] = z![from]! * 4;
      words[at + 3] = kind![from]! | (size![from]! << 8);
      words[at + 4] = facing(facingX![from]!) | (facing(facingY![from]!) << 8);
      words[at + 5] = facing(facingZ![from]!) | (share(bare![from]!) << 8);
      words[at + 6] = tree![from]! | (share(up![from]!) << 8);
      words[at + 7] = ((i + 0.5) / count) * 65535;
      largest = Math.max(largest, size![from]!);
      measure.note(x[from]! * 4, y![from]! * 16, z![from]! * 4);
    }
    const box = measure.box();
    const grain = grainOf(largest * 0.02);
    ranges.push({ box, first, count, grain });
    await breathe();
    await workInSpells(growTwigs(words, first, count, wood, groundAt), breathe);
    await breathe();
    const heap = gatherMasses(words, first, count);
    // A block of thin brush has none
    if (heap.length) masses.push({ box, first: heaped, count: heap.length / LEAF_WORDS, grain });
    heaps.push(heap);
    heaped += heap.length / LEAF_WORDS;
    await breathe();
  }
  buffer.unmap();
  const massBuffer = open('Masses', heaped * LEAF_WORDS * 2, GPUBufferUsage.VERTEX);
  const all = new Uint16Array(openBuffer(massBuffer));
  let filled = 0;
  for (const heap of heaps) {
    all.set(heap, filled);
    filled += heap.length;
  }
  massBuffer.unmap();
  return { leaves: ranges, leafBuffer: buffer, masses, massBuffer };
}

/** Lays out the wood as LIMB_LAYOUT has it. In step with scripts/pack.ts. */
async function growLimbs(
  { open }: Uploads,
  { area }: PlaceMap,
  [ax, ay, az, bx, by, bz, foot, tip, kind]: LimbColumns,
  blocks: readonly Block[],
  breathe: Breathe
) {
  const buffer = open('Limbs', ax.length * LIMB_WORDS * 2, GPUBufferUsage.VERTEX);
  const words = new Uint16Array(openBuffer(buffer));
  const girths = new Uint16Array(ax.length);
  const ranges: Range[] = [];
  for (const [, first, count] of blocks) {
    const measure = createMeasure(area, LIMB_ROOM);
    // The thickest first, so that from far off the twigs at the end can be left out
    const order = Float64Array.from(
      { length: count },
      (_, i) => (65535 - foot[first + i]!) * count + i
    ).sort();
    for (let i = 0; i < count; i++) {
      const from = first + (order[i]! % count);
      const at = (first + i) * LIMB_WORDS;
      words[at] = ax[from]! * 2;
      words[at + 1] = ay[from]! * 8;
      words[at + 2] = az[from]! * 2;
      words[at + 3] = foot[from]! * 8;
      words[at + 4] = bx[from]! * 2;
      words[at + 5] = by[from]! * 8;
      words[at + 6] = bz[from]! * 2;
      words[at + 7] = tip[from]! * 8;
      words[at + 8] = kind[from]!;
      words[at + 9] = 0;
      girths[first + i] = foot[from]! * 8;
      measure.note(ax[from]! * 2, ay[from]! * 8, az[from]! * 2);
      measure.note(bx[from]! * 2, by[from]! * 8, bz[from]! * 2);
    }
    ranges.push({ box: measure.box(), first, count });
    await breathe();
  }
  joinLimbs(words);
  buffer.unmap();
  return { limbs: ranges, limbBuffer: buffer, girths };
}

/** The radius of a limb too thin to leave a mark on each of the shadow maps. */
export const measureTwigs = ({ sparse, shadeSize }: Quality) =>
  SHADES.map(({ along }) => (Number.isFinite(sparse) ? (along * 2 * TWIG) / shadeSize : 0));

/** The bare ground, a block of it at a time. */
export type Ground = ReturnType<typeof createGround>;

/** Puts on the GPU how the ground is made up. Its heights are in a map. */
export function createGround({ upload }: Uploads, place: PlaceMap) {
  const levels = indexGround(place.area.block);
  return {
    blocks: measureGround(place),
    indices: upload('Ground', levels.indices, GPUBufferUsage.INDEX),
    levels: levels.ranges,
  };
}

/** How much room each block of the ground takes up. */
export function measureGround({ area, heights }: PlaceMap) {
  const across = Math.ceil(area.columns / area.block);
  const down = Math.ceil(area.rows / area.block);
  return Array.from({ length: across * down }, (_, block): Range => {
    const box = emptyBox();
    const [i0, j0] = [(block % across) * area.block, Math.floor(block / across) * area.block];
    for (let j = j0; j <= Math.min(area.rows - 1, j0 + area.block); j++) {
      for (let i = i0; i <= Math.min(area.columns - 1, i0 + area.block); i++) {
        growBox(box, [area.west + i, heights[j * area.columns + i]!, area.north + j]);
      }
    }
    return { box, first: block, count: 1 };
  });
}

/** Puts everything that stands still on the GPU. */
export async function createScenery(
  uploads: Uploads,
  place: WholePlace,
  flora: Planting,
  ground: Ground,
  quality: Quality,
  mesh: Structures,
  breathe: Breathe
) {
  const { upload, uploadMesh } = uploads;
  const { VERTEX, INDEX, COPY_DST } = GPUBufferUsage;
  const { area } = place;
  const limb = indexLimbs();
  const laid = new Int16Array(countTiles(quality.lawns, quality.tile) * 2);
  const structures = sortByBlock(mesh, area);
  await breathe();
  const moss = sortByBlock({ vertices: mesh.vertices, indices: mesh.creek.moss }, area);
  await breathe();
  const tufts = quality.tile ** 2;
  const bubbles = bubblesPerRaft(quality.samples);
  const shore = indexShore();
  return {
    place,
    ground,
    beyond: uploadMesh('Beyond', buildBeyond(place)),
    moss: {
      blocks: moss.blocks,
      indices: upload('Moss', moss.indices, INDEX),
      layers: mossLayers(quality.samples),
    },
    shore: {
      blocks: mesh.creek.shore.blocks,
      buffer: upload('Gravel and floating growth', mesh.creek.shore.data, VERTEX),
      indices: upload('Shore', shore, INDEX),
      count: shore.length,
    },
    mats: {
      ...uploadMesh('Floating mats', mesh.creek.shore.mats),
      blocks: mesh.creek.shore.mats.blocks,
    },
    foam: {
      bubbles,
      blocks: mesh.creek.foam.blocks,
      buffer: upload('Creek bubbles', mesh.creek.foam.data, VERTEX),
    },
    rings: {
      blocks: mesh.creek.rings.blocks,
      buffer: upload('Rings on the creek', mesh.creek.rings.data, VERTEX),
    },
    structures: { ...uploadMesh('Structures', structures), blocks: structures.blocks },
    palms: [...flora.palms, ...flora.fanPalms].map(([x, y, z, height], i): Range => {
      const box = emptyBox();
      growBox(box, [x, y + height - 3.6, z], FROND_ROOM);
      return { box, first: i * FRONDS, count: FRONDS };
    }),
    fronds: upload('Fronds', growFronds(flora), VERTEX),
    trees: undefined as
      (Awaited<ReturnType<typeof growLeaves>> & Awaited<ReturnType<typeof growLimbs>>) | undefined,
    quads: upload('Quads', indexQuads(Math.max(quality.leaves, MASS_DABS, tufts, bubbles)), INDEX),
    leaflets: upload('Leaflets', indexFrond(), INDEX),
    limb: { indices: upload('Limb', limb.indices, INDEX), ranges: limb.ranges },
    blades: upload('Blades', indexBlades(tufts * quality.blades), INDEX),
    /** Where the tiles of grass in sight are, for each of the lawns one after another. */
    tiles: upload('Tiles', laid, VERTEX | COPY_DST),
    laid,
    /** The same tiles while they are sorted by how many blades each needs. */
    levels: Array.from({ length: BLADE_LEVELS }, (): number[] => []),
    lawns: quality.lawns,
    tile: quality.tile,
    mostLeaves: [quality.leaves, quality.shadeLeaves],
    mostBlades: quality.blades,
    twigs: measureTwigs(quality),
    /**
     * Grows the trees, a little at a time, for somebody may be walking already. Those that were there
     * before make way for them, so each time it takes all there are.
     */
    async plant(parts: Trees[], breathe: Breathe) {
      const leaves = joinRecords(parts.map((part) => part.leaves));
      await breathe();
      const limbs = joinRecords(parts.map((part) => part.limbs));
      const wood = gatherWood(limbs.columns as LimbColumns);
      await breathe();
      const trees = {
        ...(await growLeaves(uploads, place, leaves, wood, breathe)),
        ...(await growLimbs(uploads, place, limbs.columns as LimbColumns, limbs.blocks, breathe)),
      };
      for (const old of [this.trees?.leafBuffer, this.trees?.massBuffer, this.trees?.limbBuffer])
        old?.destroy();
      this.trees = trees;
    },
  };
}

export type Extent = {
  /** Which of the sun's shadow maps this is for, if it is one. */
  shade?: number;
  /** How far off less begins to be drawn, and how many times further off everything is taken to be. */
  sparse: number;
  coarse?: number;
  /** Metres past which plants are left out. */
  reach?: number;
  /** Whether only the insides of the crowns are wanted, for so small a picture that no leaf shows. */
  isRough?: boolean;
};

/**
 * Draws whatever of it is in sight, of the eye or of one of the sun's shadow maps. Those leave out
 * the ground, which throws no shadow.
 */
export function drawScenery(
  pass: GPURenderPassEncoder,
  pipelines: Pipelines,
  scenery: Scenery,
  sight: Sight,
  eye: ArrayLike<number>,
  { shade, sparse, coarse = 1, reach = LEAF_SIGHT, isRough = false }: Extent
) {
  const { structures, trees, palms, mostLeaves } = scenery;
  const isShade = shade !== undefined;
  const solids = isShade ? pipelines.shades[shade]! : pipelines.solids;
  const inSight = (ranges: readonly Range[]) => findInSight(ranges, sight, eye, reach, coarse);

  pass.setPipeline(solids.land);
  pass.setVertexBuffer(0, structures.vertices);
  pass.setIndexBuffer(structures.indices, 'uint32');
  for (const { first, count } of inSight(structures.blocks)) pass.drawIndexed(count, 1, first);

  if (!isShade && !isRough) {
    const { moss } = scenery;
    const nearby = findInSight(moss.blocks, sight, eye, 16, 1);
    if (nearby.length) {
      pass.setPipeline(pipelines.moss);
      pass.setIndexBuffer(moss.indices, 'uint32');
      for (const { first, count } of nearby) pass.drawIndexed(count, moss.layers, first);
    }
    const { shore, mats } = scenery;
    const sheets = findInSight(mats.blocks, sight, eye, 26, 1);
    if (sheets.length) {
      pass.setPipeline(pipelines.mats);
      pass.setVertexBuffer(0, mats.vertices);
      pass.setIndexBuffer(mats.indices, 'uint32');
      for (const { first, count } of sheets) pass.drawIndexed(count, 1, first);
    }
    const edge = findInSight(shore.blocks, sight, eye, 26, 1);
    if (edge.length) {
      pass.setPipeline(pipelines.shore);
      pass.setVertexBuffer(0, shore.buffer);
      pass.setIndexBuffer(shore.indices, 'uint16');
      for (const { first, count } of edge) pass.drawIndexed(shore.count, count, 0, 0, first);
    }
  }

  if (trees) {
    const { limb, twigs } = scenery;
    pass.setPipeline(solids.limb);
    pass.setVertexBuffer(0, trees.limbBuffer);
    pass.setIndexBuffer(limb.indices, 'uint16');
    for (const { away, first, count } of inSight(trees.limbs)) {
      const finest = Math.max(finestLimb(away, sparse), isShade ? twigs[shade]! : 0);
      const thick = countThicker(trees.girths, first, count, finest * 8192 * 0.8);
      const [from, indices] = limb.ranges[limbSides(isShade ? away * 2 : away, sparse)]!;
      if (thick) pass.drawIndexed(indices, thick, from, 0, first);
    }

    // Near the child the sun comes through between the leaves
    if (shade !== 0) {
      let pipeline: GPURenderPipeline | undefined;
      pass.setVertexBuffer(0, trees.massBuffer);
      pass.setIndexBuffer(scenery.quads, 'uint16');
      for (const { away, first, count, grain = 1 } of inSight(trees.masses)) {
        const next = !isShade && isMassDab(away, sparse) ? pipelines.dabs.mass : solids.mass;
        if (next !== pipeline) pass.setPipeline((pipeline = next));
        const masses = Math.ceil(count * clumpShare(away / grain, sparse));
        const dabs = isShade ? LEAST_MASS_DABS : Math.ceil(massDabs(away));
        pass.drawIndexed(6 * dabs, masses, 0, 0, first);
      }
    }

    pass.setVertexBuffer(0, trees.leafBuffer);
    pass.setIndexBuffer(scenery.quads, 'uint16');
    const most = [...mostLeaves, LEAST_LEAF_DABS][isShade ? shade + 1 : 0]!;
    const share = shade ? FAR_SHADE_SHARE : 1;
    let pipeline: GPURenderPipeline | undefined;
    for (const { away, first, count, grain = 1 } of isRough ? [] : inSight(trees.leaves)) {
      const next = !isShade && isDab(away / grain, sparse) ? pipelines.dabs.leaf : solids.leaf;
      if (next !== pipeline) pass.setPipeline((pipeline = next));
      const clumps = Math.ceil(count * clumpShare(away / grain, sparse) * share);
      const dabs = Math.ceil(leafDabs(most, away));
      pass.drawIndexed(6 * dabs, clumps, 0, 0, first);
    }

    // What the leaves are on, as far off as anybody sees it
    if (!isShade && !isRough) {
      pass.setPipeline(pipelines.twig);
      const far = twigSight(sparse);
      for (const { away, first, count } of inSight(trees.leaves)) {
        if (away > stemSight(sparse)) break;
        pass.drawIndexed(6 * (away > far * SHOOT_SIGHT ? 1 : 1 + SHOOTS), count, 0, 0, first);
      }
    }
  }

  pass.setPipeline(solids.frond);
  pass.setVertexBuffer(0, scenery.fronds);
  pass.setIndexBuffer(scenery.leaflets, 'uint16');
  for (const { away, first, count } of inSight(palms)) {
    pass.drawIndexed(12 * Math.ceil(leafletCount(PINNAE, away, sparse)), count, 0, 0, first);
  }

  if (isShade) return;
  drawGround(pass, pipelines, scenery, sight, eye, { sparse, coarse, reach });
  const { beyond } = scenery;
  pass.setPipeline(solids.land);
  pass.setVertexBuffer(0, beyond.vertices);
  pass.setIndexBuffer(beyond.indices, 'uint32');
  pass.drawIndexed(beyond.count);
}

/** Whatever is in sight, the nearest first, so that it hides the rest before any is painted. */
function findInSight(
  ranges: readonly Range[],
  sight: Sight,
  eye: ArrayLike<number>,
  reach: number,
  coarse: number
) {
  const shown: (Range & { away: number })[] = [];
  for (const range of ranges) {
    const away = awayFrom(range.box, eye[0]!, eye[2]!);
    if (away < reach && sight(range.box)) shown.push({ ...range, away: away * coarse });
  }
  return shown.sort((a, b) => a.away - b.away);
}

/** Bubbles inherit the depth and reflections of the water. They cast no shadow. */
export function drawFoam(
  pass: GPURenderPassEncoder,
  pipelines: Pipelines,
  scenery: Scenery,
  sight: Sight,
  eye: ArrayLike<number>
) {
  const ranges = findInSight(scenery.foam.blocks, sight, eye, 23, 1);
  if (!ranges.length) return;
  pass.setPipeline(pipelines.foam);
  pass.setVertexBuffer(0, scenery.foam.buffer);
  pass.setIndexBuffer(scenery.quads, 'uint16');
  for (const { first, count } of ranges)
    pass.drawIndexed(6 * scenery.foam.bubbles, count, 0, 0, first);
}

/** Rings where the rain lands on the pools and on the creek, over the finished picture. */
export function drawRings(
  pass: GPURenderPassEncoder,
  pipelines: Pipelines,
  scenery: Scenery,
  sight: Sight,
  eye: ArrayLike<number>
) {
  pass.setPipeline(pipelines.rings.pools);
  pass.draw(4, RING_SIDE * RING_SIDE);
  const ranges = findInSight(scenery.rings.blocks, sight, eye, RING_SIGHT, 1);
  if (!ranges.length) return;
  pass.setPipeline(pipelines.rings.creek);
  pass.setVertexBuffer(0, scenery.rings.buffer);
  pass.setIndexBuffer(scenery.quads, 'uint16');
  for (const { first, count } of ranges) pass.drawIndexed(6 * DROPS, count, 0, 0, first);
}

/** The bare ground, which is all there is to see on white paper: it says where the wet falls. */
export function drawGround(
  pass: GPURenderPassEncoder,
  pipelines: OpeningPipelines,
  { ground }: { ground: Ground },
  sight: Sight,
  eye: ArrayLike<number>,
  { sparse, coarse = 1, reach = LEAF_SIGHT }: Extent
) {
  pass.setPipeline(pipelines.ground);
  pass.setIndexBuffer(ground.indices, 'uint16');
  for (const { away, first, count } of findInSight(ground.blocks, sight, eye, reach, coarse)) {
    const [from, indices] = ground.levels[groundLevel(away, sparse)]!;
    pass.drawIndexed(indices, count, from, 0, first);
  }
}

/** How many of a run of girths, the thickest first, are at least so thick. */
export function countThicker(girths: Uint16Array, first: number, count: number, least: number) {
  let low = 0;
  let high = count;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (girths[first + middle]! >= least) low = middle + 1;
    else high = middle;
  }
  return low;
}

/** Tiles of one lawn, one after another, that are drawn with as many blades or cards each. */
export type Mown = { lawn: number; first: number; count: number; tufts: number };

/** Finds the tiles of each lawn that are in sight, for the GPU. */
export function layGrass(
  queue: GPUQueue,
  { place, lawns, tile, mostBlades, levels, laid: tiles, tiles: buffer }: Scenery,
  sight: Sight,
  eye: ArrayLike<number>
) {
  const mown: Mown[] = [];
  let laid = 0;
  for (const [lawn, { cell, inner, reach, thins = Infinity, isCards }] of lawns.entries()) {
    const wide = cell * tile;
    const half = wide / 2;
    const [x0, z0] = [Math.floor((eye[0]! - reach) / wide), Math.floor((eye[2]! - reach) / wide)];
    const [x1, z1] = [Math.floor((eye[0]! + reach) / wide), Math.floor((eye[2]! + reach) / wide)];
    for (let j = z0; j <= z1; j++) {
      for (let i = x0; i <= x1; i++) {
        const [x, z] = [(i + 0.5) * wide, (j + 0.5) * wide];
        const [dx, dz] = [Math.abs(x - eye[0]!), Math.abs(z - eye[2]!)];
        const away = Math.hypot(Math.max(0, dx - half), Math.max(0, dz - half));
        if (away > reach) continue;
        if (Math.hypot(dx + half, dz + half) < inner) continue;
        // Room for a slope, and for the grass on it to stand up and lean over
        const y = place.groundHeight(x, z);
        const [rise, room] = [half * 1.2 + 1, half + Math.max(0.6, cell * 1.1)];
        if (!sight([x - room, y - rise, z - room, x + room, y + rise, z + room])) continue;
        levels[bladeLevel(away, thins)]!.push(i, j);
      }
    }
    // The nearest have the most blades and come first, to hide those behind
    for (const [level, found] of levels.entries()) {
      if (!found.length) continue;
      const most = tile * tile * (isCards ? 1 : mostBlades);
      tiles.set(found, laid * 2);
      mown.push({ lawn, first: laid, count: found.length / 2, tufts: bladesAt(level, most) });
      laid += found.length / 2;
      found.length = 0;
    }
  }
  if (laid) queue.writeBuffer(buffer, 0, tiles, 0, laid * 2);
  return mown;
}

export function drawGrass(
  pass: GPURenderPassEncoder,
  { grass }: Pipelines,
  { blades, quads, tiles, lawns }: Scenery,
  mown: readonly Mown[]
) {
  pass.setVertexBuffer(0, tiles);
  let last: number | undefined;
  for (const { lawn, first, count, tufts } of mown) {
    const { isCards } = lawns[lawn]!;
    if (lawn !== last) {
      pass.setPipeline(grass[lawn]!);
      pass.setIndexBuffer(isCards ? quads : blades, 'uint16');
      last = lawn;
    }
    pass.drawIndexed(tufts * (isCards ? 6 : 9), count, 0, 0, first);
  }
}
