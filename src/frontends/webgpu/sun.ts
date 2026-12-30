import { vec3, type Vec3 } from 'math';

/** The way to the sun: low in the north-east, ahead of the child for most of the walk. */
export const TO_SUN = vec3.normalize(vec3.create(), [0.81, 0.42, -0.43]);

/**
 * How far the sun's near and far shadow maps reach either way from the child, across the light and
 * up it. The sun is so low that a map covers more than twice as much of the ground along the light.
 * The child stands in the middle of them whichever way the camera turns, or their edges would sweep
 * over the ground with it.
 */
export const SHADES = [
  { across: 22, along: 15 },
  { across: 112, along: 72 },
] as const;

/** Half of how deep a shadow map is along the light, in metres. */
const DEPTH = 150;

const side = vec3.normalize(vec3.create(), vec3.cross(vec3.create(), [0, 1, 0], TO_SUN));
const up = vec3.cross(vec3.create(), TO_SUN, side);

/**
 * Writes the view from the sun onto a square of the world, by columns. It only moves by whole
 * pixels, so that the edges of shadows do not crawl as the child walks.
 */
export function aimSun(
  out: Float32Array,
  middle: Vec3,
  { across, along }: { across: number; along: number },
  pixels: number
) {
  const snap = (at: number, pixel: number) => Math.round(at / pixel) * pixel;
  const x = snap(vec3.dot(side, middle), (across * 2) / pixels);
  const y = snap(vec3.dot(up, middle), (along * 2) / pixels);
  const z = vec3.dot(TO_SUN, middle);
  for (let k = 0; k < 3; k++) {
    out[k * 4] = side[k]! / across;
    out[k * 4 + 1] = up[k]! / along;
    out[k * 4 + 2] = -TO_SUN[k]! / (DEPTH * 2);
    out[k * 4 + 3] = 0;
  }
  out[12] = -x / across;
  out[13] = -y / along;
  out[14] = z / (DEPTH * 2) + 0.5;
  out[15] = 1;
}
