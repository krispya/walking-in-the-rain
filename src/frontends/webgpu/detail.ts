import { LEAST_MASS_DABS, MASS_DABS } from './crowns.ts';

/**
 * How much of each thing is drawn at a distance. `sparse` is where a tier begins to draw less than
 * all of it, in metres. The shaders do the same sums, so that what is left out here has already
 * shrunk to nothing there: see clumpShare, leafletCount and finest in plants.wgsl.
 */

/** The fewest dabs round a point. What is inside the crowns shows between them. See crowns.ts. */
export const LEAST_LEAF_DABS = 2;

/** Dabs of leaf round each point the lidar struck. */
export const leafDabs = (most: number, away: number) =>
  Math.min(most, Math.max(LEAST_LEAF_DABS, most * (15 / Math.max(away, 15)) ** 0.92));

/** How many of the clumps are in the far shadow map, where the crowns throw most of the shadow. */
export const FAR_SHADE_SHARE = 0.5;

/** Dabs of dark in the middle of a crown. */
export const massDabs = (away: number) =>
  Math.max(LEAST_MASS_DABS, MASS_DABS * (15 / Math.max(away, 15)) ** 0.92);

/** Metres across a clump of leaves near the walk. The survey has fewer and larger ones further from it. */
export const CLUMP = 0.8;

/**
 * How many times as large a clump is as those near the walk. A tree made of a few large ones is
 * already as coarse as it can be from afar, so for how much of it to draw it is taken to be that much
 * nearer. With most of them gone as well there would be nothing left of it but shards.
 */
export const grainOf = (size: number) => Math.max(1, size / CLUMP);

/** How many of the clumps in a block, once each has as few dabs as it can. */
export const clumpShare = (away: number, sparse: number) =>
  Math.min(1, 1.2 * Math.min(1, (2 * sparse) / Math.max(away, 1)) ** 1.1);

/** Whether a sprig is so far off that a plain dab will do for it, with nothing cut out. */
export const isDab = (away: number, sparse: number) => away > 2 * sparse;

/**
 * The same for the dark inside the crowns. What a plain dab hides costs nothing to paint, but nearer
 * than this its corners show between the leaves.
 */
export const isMassDab = (away: number, sparse: number) =>
  Number.isFinite(sparse) ? isDab(away, sparse) : away > 18;

/** Pairs of leaflets along the frond of a palm. */
export const leafletCount = (most: number, away: number, sparse: number) =>
  Math.min(most, Math.max(7, (most * sparse * 0.6) / Math.max(away, 1)));

/** The radius of the thinnest limb worth drawing. Past `sparse` a twig is thinner than a pixel. */
export const finestLimb = (away: number, sparse: number) =>
  Number.isFinite(sparse) ? away * 0.0004 : 0;

/** How far off a twig shows, and the shoots that its leaves are on, which are thinner. */
export const twigSight = (sparse: number) => (Number.isFinite(sparse) ? 0.75 * sparse : 42);
export const SHOOT_SIGHT = 0.55;
/**
 * The same for a twig that others are on, and for the stems of a bush. Where less is drawn that would
 * hang in the air without them, when there are only a few clumps of it to see.
 */
export const stemSight = (sparse: number) =>
  Number.isFinite(sparse) ? 1.8 * sparse : twigSight(sparse);
/** The radius of the thinnest of those. See twigs.ts. */
export const STEM = 0.0058;
/** Shoots to a clump of leaves. See shootOf in plants.wgsl. */
export const SHOOTS = 5;

/** Sides to a limb. */
export const limbSides = (away: number, sparse: number) =>
  away > 2 * sparse ? 3 : away > 0.6 * sparse ? 4 : 7;

/** The squares of ground are a metre wide, then two, four and eight, by this power of two. */
export const groundLevel = (away: number, sparse: number) =>
  away < sparse ? 0 : away < 2.2 * sparse ? 1 : away < 4.5 * sparse ? 2 : 3;

/**
 * How many blades of grass there are to go round, of all that stand close by. It is more than one
 * where every blade is there with room to spare. See stays in grassVertex.
 */
export const bladeShare = (away: number, thins: number) => (thins / Math.max(away, 0.1)) ** 1.7;

/** How many times that share a blade can be from the first and still show a little. */
export const LAST_BLADE = 1.35;

/**
 * Tiles of grass are drawn together with others that need about as many blades. Each level has fewer
 * than the one before, by the square root of two.
 */
export const BLADE_LEVELS = 16;
export const bladeLevel = (away: number, thins: number) =>
  Math.min(
    BLADE_LEVELS - 1,
    Math.max(0, Math.floor(-2 * Math.log2(LAST_BLADE * bladeShare(away, thins))))
  );
export const bladesAt = (level: number, most: number) => Math.ceil(most * 2 ** (-level / 2));

/** The order to draw things in so that however few are drawn, they are spread evenly. */
export function spreadOrder(count: number) {
  const bits = Math.ceil(Math.log2(Math.max(count, 2)));
  const flip = (i: number) => {
    let flipped = 0;
    for (let bit = 0; bit < bits; bit++) if (i & (1 << bit)) flipped |= 1 << (bits - 1 - bit);
    return flipped;
  };
  return Array.from({ length: 1 << bits }, (_, i) => flip(i)).filter((i) => i < count);
}
