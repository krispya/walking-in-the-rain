import { vec3, type Vec3 } from 'math';

/** The way to the sun: low in the north-east, ahead of the child for most of the walk. */
export const TO_SUN = vec3.normalize(vec3.create(), [0.81, 0.42, -0.43]);

/** How far out the sun's near and far shadow maps reach, and how far ahead of the child they sit. */
export const SHADES = [
  { radius: 15, ahead: 8 },
  { radius: 88, ahead: 62 },
] as const;

/** Half of how deep a shadow map is along the light, in metres. */
const DEPTH = 150;

const side = vec3.normalize(vec3.create(), vec3.cross(vec3.create(), [0, 1, 0], TO_SUN));
const up = vec3.cross(vec3.create(), TO_SUN, side);

/**
 * Writes the view from the sun onto a square of the world, by columns. It only moves by whole
 * pixels, so that the edges of shadows do not crawl as the child walks.
 */
export function aimSun(out: Float32Array, middle: Vec3, radius: number, pixels: number) {
  const pixel = (radius * 2) / pixels;
  const x = Math.round(vec3.dot(side, middle) / pixel) * pixel;
  const y = Math.round(vec3.dot(up, middle) / pixel) * pixel;
  const z = vec3.dot(TO_SUN, middle);
  for (let k = 0; k < 3; k++) {
    out[k * 4] = side[k]! / radius;
    out[k * 4 + 1] = up[k]! / radius;
    out[k * 4 + 2] = -TO_SUN[k]! / (DEPTH * 2);
    out[k * 4 + 3] = 0;
  }
  out[12] = -x / radius;
  out[13] = -y / radius;
  out[14] = z / (DEPTH * 2) + 0.5;
  out[15] = 1;
}
