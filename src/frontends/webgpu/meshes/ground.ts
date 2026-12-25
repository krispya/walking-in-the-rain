import type { PlaceMap } from '../../../place/load.ts';
import type { Mesh } from './builder.ts';

/** How far the ground goes on past the edge of the survey, and how many steps it takes to. */
const BEYOND = [6, 18, 45, 100, 220, 460];

/** The first index and how many, for something that is indexed in several ways. */
export type IndexRange = [first: number, count: number];

/**
 * The ground is a grid of corners a metre apart in each block, and the shader looks up how high each
 * of them is. This indexes one block at four sizes of square: a metre, two, four and eight. All of
 * them go round the edge a metre at a time, so that there is no gap between blocks of two sizes.
 */
export function indexGround(block: number) {
  const indices: number[] = [];
  const at = (i: number, j: number) => j * (block + 1) + i;
  const ranges = [0, 1, 2, 3].map((level): IndexRange => {
    const first = indices.length;
    const step = 1 << level;
    // At the finest there is nothing between the edge and the rest
    const rim = level ? step : 0;
    for (let j = rim; j < block - rim; j += step) {
      for (let i = rim; i < block - rim; i += step) {
        const [a, b] = [at(i, j), at(i + step, j)];
        const [c, d] = [at(i, j + step), at(i + step, j + step)];
        indices.push(a, c, b, b, c, d);
      }
    }
    if (!level) return [first, indices.length - first];
    // Round each side in turn, from the fine steps of the edge to the coarse ones within it
    const sides: ((along: number, inward: number) => number)[] = [
      (s, t) => at(s, t),
      (s, t) => at(block - t, s),
      (s, t) => at(block - s, block - t),
      (s, t) => at(t, block - s),
    ];
    for (const side of sides) {
      let inner = step;
      for (let s = 0; s < block; s++) {
        // The nearest corner within, once the edge has gone halfway past the one before
        while (inner < block - step && s >= inner + step / 2) {
          indices.push(side(s, 0), side(inner, step), side(inner + step, step));
          inner += step;
        }
        indices.push(side(s, 0), side(inner, step), side(s + 1, 0));
      }
      while (inner < block - step) {
        indices.push(side(block, 0), side(inner, step), side(inner + step, step));
        inner += step;
      }
    }
    return [first, indices.length - first];
  });
  return { indices: new Uint16Array(indices), ranges };
}

/** Rings of ground round the outside, so that the world does not end at a cliff. */
export function buildBeyond({ area, heights }: PlaceMap): Mesh {
  const { columns, rows, west, north } = area;
  const rim: [i: number, j: number][] = [];
  const step = 10;
  for (let i = 0; i < columns - 1; i += step) rim.push([i, 0]);
  for (let j = 0; j < rows - 1; j += step) rim.push([columns - 1, j]);
  for (let i = columns - 1; i > 0; i -= step) rim.push([i, rows - 1]);
  for (let j = rows - 1; j > 0; j -= step) rim.push([0, j]);
  const vertices: number[] = [];
  const indices: number[] = [];
  const count = rim.length;
  for (const [ring, far] of [0, ...BEYOND].entries()) {
    for (const [k, [i, j]] of rim.entries()) {
      const out = [
        i === 0 ? -1 : i === columns - 1 ? 1 : 0,
        j === 0 ? -1 : j === rows - 1 ? 1 : 0,
      ] as const;
      const height = heights[j * columns + i]!;
      vertices.push(west + i + out[0] * far, height - (ring ? 0 : 0.05), north + j + out[1] * far);
      vertices.push(0, 1, 0, 0, 0);
      if (!ring) continue;
      const a = (ring - 1) * count + k;
      const b = (ring - 1) * count + ((k + 1) % count);
      indices.push(a, a + count, b, b, a + count, b + count);
    }
  }
  return { vertices: new Float32Array(vertices), indices: new Uint32Array(indices) };
}
