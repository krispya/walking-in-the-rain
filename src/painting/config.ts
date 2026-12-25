/**
 * Metres walked by which each part of the picture has begun and is finished. It starts as white
 * paper: the lines come first, then the colour runs out over them, and the child is painted last.
 */
export const LINES = [5, 26] as const;
export const COLOR = [19, 64] as const;
export const CHILD = [60, 88] as const;

/** Where to stand in the walk to see each stage: white, drawn, coloured, and the child painted. */
export const STAGES = [0, 23, 61, 90] as const;

/** Seconds for the paint to follow the walk, and for the rain to wash it out. */
export const SOAK = 0.9;
export const WASH = 1.5;

/** The wash reaches the distant hills and sky last, then the brush moves to the child. */
export function skyWash(color: number, child: number) {
  const t = Math.min(1, Math.max(0, (color - 0.68) / 0.24));
  return t * t * (3 - 2 * t) * (1 - child * child * (3 - 2 * child));
}
