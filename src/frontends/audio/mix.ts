/** What is heard at one moment, before anything makes a sound. */
export type Scene = {
  /** How much of the picture is there, each from 0 to 1. */
  lines: number;
  color: number;
  child: number;
  /** How much there is of leaves overhead, from 0 to 1. */
  canopy: number;
  /** How hard it rains just now, around 1. */
  swell: number;
};

/**
 * On white paper the child hears the patter on the coat and their own steps, close together.
 * The pencil spreads them apart. As the color comes in, detail returns to the sounds further
 * away and the coat recedes a little to make room for them.
 */
export function mixRain({ lines, color, child, canopy, swell }: Scene) {
  const open = 0.4 * lines + 0.6 * color;
  return {
    raincoat: 0.24 - 0.075 * open,
    hood: 0.11 + 0.02 * child,
    pavement: (0.08 * lines + 0.065 * color) * (1 - 0.6 * canopy) * swell,
    leaves: (0.04 * lines + 0.13 * color) * canopy * swell,
    /** How much of the original stereo image is heard around the child. */
    width: 0.15 + 0.85 * open,
    cutoff: 700 * 2 ** (3.5 * open),
    /** Occasional drops on the ground beyond the recorded patter. */
    drops: (2 + 1.5 * color) * swell,
    hall: 0.045 * (1 - lines),
  };
}
