export type Lawn = {
  /** Metres to a tuft. */
  cell: number;
  /**
   * How far from the eye it starts to come up and is all there, and where it starts to go and is all
   * gone. Each lawn comes up while the one before goes. See rise() in plants.wgsl.
   */
  inner: number;
  full: number;
  fades: number;
  reach: number;
  /**
   * Metres past which there are fewer and fewer blades, and wider ones. Each stands where it did and
   * goes at a distance of its own, so that nobody sees where.
   */
  thins?: number;
  /** Whether a tuft is a card with a picture of a whole clump on it, and not blades. */
  isCards?: boolean;
};

/**
 * How much of the picture a device is asked to draw. The tier is chosen once, when the page
 * loads, and decides everything that is built into a pipeline or an asset. Within a tier
 * that upscales, the resolution governor moves along `steps` while the app runs.
 */
export type Quality = {
  name: 'full' | 'mobile';
  /** The drawing buffer never exceeds this pixel ratio or these long and short sides. */
  maxPixelRatio: number;
  maxBuffer: readonly [number, number];
  /**
   * How a frame drawn below the display size is brought up to it. Temporal rebuilds detail
   * and smooth edges from the frames before. Spatial sharpens each frame on its own, so
   * its edges are only as smooth as the scene pass made them.
   */
  upscaling: 'spatial' | 'temporal';
  /**
   * How the upscaler writes its display-size passes: drawn as fullscreen triangles, or
   * stored from compute passes.
   */
  displayPasses: 'render' | 'compute';
  /** Samples in each pixel of the scene pass. */
  samples: 1 | 4;
  /**
   * The sizes the resolution governor moves between, finest first: display size over the size the
   * scene is drawn at. Empty draws every display pixel and skips the upscaler. The canvas is the
   * same size at all of them, for Safari never quite gets over a change of that.
   */
  steps: readonly number[];
  /** The step to begin on. */
  step: number;
  /** Pixels along a side of each of the sun's shadow maps. */
  shadeSize: number;
  /** Pixels along a side of the sprigs that leaves are cut out by. */
  sprigSize: 128 | 256;
  /** The most dabs of leaf round a point the lidar struck, and blades of grass in a tuft. */
  leaves: number;
  /** The same in the shadow map near the child. */
  shadeLeaves: number;
  blades: number;
  /** The grass in rings round the eye, coarser further out. */
  lawns: readonly Lawn[];
  /** Tufts along each side of the squares it is drawn in. A power of two. */
  tile: 8 | 16;
  /** Metres past which plants and ground are drawn with less and less. See detail.ts. */
  sparse: number;
  /**
   * How many times further off everything is taken to be when it comes to how much of it to draw.
   * A phone draws a fifth as many pixels across as a desk does, so a leaf ten metres off is no
   * larger on it than one at twenty is there. Fewer, larger dabs also keep the phone cooler: in the
   * thick of the trees the leaves were half of all it drew.
   */
  coarse: number;
  /** Drops in the air round the camera at any one time. */
  drops: number;
  /** The file the child is in. A phone has one with a fifth of the triangles. */
  child: 'child.bin' | 'child-light.bin';
  /** The seed of the strokes that child is painted in. See strokes.ts. */
  brush: number;
  /**
   * How many frames go by between one drawing and the next of the shadows near the child, and of
   * what lies on each side of them. Neither is ever drawn in the same frame as the other, or as
   * the shadows further off, unless it is every frame.
   */
  shadePace: number;
  sidePace: number;
  /**
   * The same for the shadows further off. Those of trees hardly stir from there, but cars that drive
   * by have theirs drawn every four frames all the same.
   */
  farShadePace: number;
};

export const FULL: Quality = {
  name: 'full',
  maxPixelRatio: Infinity,
  maxBuffer: [2560, 1440],
  upscaling: 'spatial',
  displayPasses: 'render',
  samples: 4,
  steps: [],
  step: 0,
  shadeSize: 2048,
  sprigSize: 256,
  leaves: 26,
  shadeLeaves: 13,
  blades: 8,
  lawns: [{ cell: 0.17, inner: 0, full: 0, fades: 50, reach: 80, thins: 6 }],
  tile: 16,
  sparse: Infinity,
  coarse: 1,
  drops: 9000,
  child: 'child.bin',
  brush: 3,
  shadePace: 1,
  sidePace: 1,
  farShadePace: 4,
};

export const MOBILE: Quality = {
  name: 'mobile',
  maxPixelRatio: 2,
  maxBuffer: [1920, 1080],
  upscaling: 'temporal',
  displayPasses: 'render',
  samples: 1,
  steps: [1.5, 1.75, 2, 2.5, 3],
  step: 2,
  shadeSize: 1024,
  sprigSize: 128,
  leaves: 9,
  shadeLeaves: 3,
  blades: 6,
  // So few blades leave the ground bare far off. Nobody sees round a clump there, and a card of one
  // costs less than they do.
  lawns: [
    { cell: 0.17, inner: 0, full: 0, fades: 6, reach: 11 },
    { isCards: true, cell: 0.38, inner: 5, full: 9, fades: 17, reach: 27 },
    { isCards: true, cell: 0.8, inner: 15, full: 23, fades: 60, reach: 85 },
  ],
  tile: 8,
  sparse: 40,
  coarse: 2.2,
  drops: 4000,
  child: 'child-light.bin',
  brush: 13,
  shadePace: 2,
  sidePace: 4,
  farShadePace: 16,
};

const TIERS: Record<string, Quality> = { full: FULL, mobile: MOBILE };

/**
 * A device held in the hand starts on the mobile tier and anything with a mouse gets the
 * full picture. The address can override the guess with `?quality=full` or `?quality=mobile`,
 * compare the two ways of upscaling with `?upscaling=spatial` or `?upscaling=temporal`,
 * and time the upscaler's compute form with `?passes=compute`.
 */
export function pickQuality(): Quality {
  const query = new URLSearchParams(location.search);
  const handheld = matchMedia('(pointer: coarse) and (hover: none)').matches;
  const tier = TIERS[query.get('quality') ?? ''] ?? (handheld ? MOBILE : FULL);
  const upscaling = query.get('upscaling');
  const passes = query.get('passes');
  return {
    ...tier,
    upscaling: upscaling === 'spatial' || upscaling === 'temporal' ? upscaling : tier.upscaling,
    displayPasses: passes === 'render' || passes === 'compute' ? passes : tier.displayPasses,
  };
}

/** The largest pixel ratio that keeps the drawing buffer within the limits of the tier. */
export function getPixelRatio(quality: Quality, width: number, height: number, device: number) {
  const [long, short] = quality.maxBuffer;
  return Math.min(
    device,
    quality.maxPixelRatio,
    long / Math.max(width, height),
    short / Math.min(width, height)
  );
}

/**
 * The GPU work of a step relative to the others. Most of a frame is the scene, which grows
 * with the pixels it is drawn at. The rest is the same for all of them.
 */
export const getStepCost = (ratio: number) => 1 / (ratio * ratio) + 0.13;

/** The size the scene is drawn at before it is upscaled to the display. */
export function getRenderSize(width: number, height: number, ratio: number): [number, number] {
  return [Math.max(1, Math.floor(width / ratio)), Math.max(1, Math.floor(height / ratio))];
}
