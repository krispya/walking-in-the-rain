import { readColumns } from '../../../stream/columns.ts';
import type { Mesh } from './builder.ts';

/**
 * How a vertex of the child is laid out: where it is, its normal with how open it is to the air in w,
 * then the two parts it moves with, how much it goes with the first, and what it is made of.
 */
export const CHILD_LAYOUT: GPUVertexBufferLayout = {
  arrayStride: 24,
  attributes: [
    { shaderLocation: 0, offset: 0, format: 'float32x3' },
    { shaderLocation: 1, offset: 12, format: 'snorm16x4' },
    { shaderLocation: 2, offset: 20, format: 'uint8x4' },
  ],
};

/** The child in his jacket, standing with his hands in its pockets, as scripts/pack.ts packed him. The shader poses him. */
export function readChild(file: ArrayBuffer): Mesh {
  const columns = [...readColumns(file)];
  const places = columns.slice(0, 3);
  const normals = columns.slice(3, 7);
  const skin = columns.slice(7, 11);
  const [low, high] = columns.slice(11) as [Uint16Array, Uint16Array];
  const count = places[0]!.length;
  const vertices = new Float32Array(count * 6);
  const shorts = new Int16Array(vertices.buffer);
  const bytes = new Uint8Array(vertices.buffer);
  for (let v = 0; v < count; v++) {
    for (let k = 0; k < 3; k++) vertices[v * 6 + k] = places[k]![v]! / 10000 - 2;
    for (let k = 0; k < 4; k++) {
      shorts[v * 12 + 6 + k] = (normals[k]![v]! - 127) * 258;
      bytes[v * 24 + 20 + k] = skin[k]![v]!;
    }
  }
  return { vertices, indices: Uint32Array.from(low, (index, i) => index | (high[i]! << 16)) };
}
