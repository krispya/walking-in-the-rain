/** The least and the most of x, y and z that something takes up. */
export type Box = [
  west: number,
  low: number,
  north: number,
  east: number,
  high: number,
  south: number,
];

/** Says whether any of a box may be in a view. */
export type Sight = (box: Readonly<Box>) => boolean;

/** Made from the matrix that takes the world to a view's clip space. */
export function createSight(m: ArrayLike<number>): Sight {
  const planes: [number, number, number, number][] = [];
  for (const axis of [0, 1]) {
    for (const sign of [-1, 1]) {
      planes.push([0, 4, 8, 12].map((k) => m[k + 3]! + sign * m[k + axis]!) as never);
    }
  }
  return ([west, low, north, east, high, south]) =>
    // The corner furthest to the inside of each plane settles it
    planes.every(
      ([a, b, c, d]) =>
        a * (a > 0 ? east : west) + b * (b > 0 ? high : low) + c * (c > 0 ? south : north) + d > 0
    );
}

export const emptyBox = (): Box => [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];

/** Makes a box large enough to hold a point, with some room round it. */
export function growBox(box: Box, point: ArrayLike<number>, room = 0) {
  for (let k = 0; k < 3; k++) {
    box[k] = Math.min(box[k]!, point[k]! - room);
    box[k + 3] = Math.max(box[k + 3]!, point[k]! + room);
  }
}

/** How near the nearest side of a box comes to a point, over the ground. */
export const awayFrom = ([west, , north, east, , south]: Readonly<Box>, x: number, z: number) =>
  Math.hypot(Math.max(0, west - x, x - east), Math.max(0, north - z, z - south));
