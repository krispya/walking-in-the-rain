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
 * How loud each part of the rain is. It is a light rain, so what is heard is the patter of it close
 * by, over hardly any hiss. On white paper it falls only on the child, which is what gives them a
 * shape, and each drop and step rings in an empty room. With the lines the rain is heard on the
 * ground, dull at first. The color opens it up, and brings in the leaves. The child is painted last,
 * and then the rain is on the hood and round the ears.
 */
export function mixRain({ lines, color, child, canopy, swell }: Scene) {
  return {
    raincoat: 0.2 + 0.04 * lines + 0.04 * color,
    hood: 0.14 + 0.1 * lines + 0.14 * color + 0.2 * child,
    pavement: (0.01 + 0.12 * lines + 0.2 * color) * (1 - 0.5 * canopy) * swell,
    leaves: (0.05 * lines + 0.5 * color) * canopy * swell,
    /** The highest pitch that gets through, in hertz. */
    cutoff: 650 * 2 ** (1.5 * lines + 3.4 * color),
    /** Drops close by that are heard one at a time, to the second. */
    drops: (3 + 2 * lines + 2 * color) * swell,
    /** How much of the empty room there is. */
    hall: 0.42 * (1 - lines) ** 1.5,
  };
}
