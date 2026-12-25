/// <reference types="node" />
// Makes the child that a phone draws out of the one that scripts/child.py models: the same figure in
// about a fifth of the triangles. On a phone they are some four hundred pixels tall.
//
//   node scripts/child-light.ts
//
// Reads scripts/raw/child/child.bin and writes child-light.bin next to it, laid out the same way. Then
// scripts/pack.ts packs the two of them for the app.
import { readFileSync, writeFileSync } from 'node:fs';
import { MeshoptSimplifier } from 'meshoptimizer/simplifier';

const STRIDE = 24;
const SHARE = 0.2;
/** How far a surface may move, as a share of how tall they are. */
const ERROR = 0.004;
/** What it costs to turn a normal, and to lose how open to the air a fold is. */
const WEIGHTS = [0.35, 0.35, 0.35, 0.25];

const folder = new URL('raw/child/', import.meta.url);
const file = readFileSync(new URL('child.bin', folder));
const [vertexCount, indexCount] = [file.readUInt32LE(0), file.readUInt32LE(4)];
const vertices = file.subarray(8, 8 + vertexCount * STRIDE);
const indices = new Uint32Array(indexCount);
for (let i = 0; i < indexCount; i++) indices[i] = file.readUInt32LE(8 + vertexCount * STRIDE + i * 4);

const positions = new Float32Array(vertexCount * 3);
const attributes = new Float32Array(vertexCount * WEIGHTS.length);
for (let v = 0; v < vertexCount; v++) {
  for (let k = 0; k < 3; k++) positions[v * 3 + k] = vertices.readFloatLE(v * STRIDE + k * 4);
  for (let k = 0; k < 4; k++)
    attributes[v * 4 + k] = vertices.readInt16LE(v * STRIDE + 12 + k * 2) / 32767;
}

await MeshoptSimplifier.ready;
const target = Math.floor((indexCount * SHARE) / 3) * 3;
const [light, error] = MeshoptSimplifier.simplifyWithAttributes(
  indices,
  positions,
  3,
  attributes,
  WEIGHTS.length,
  WEIGHTS,
  null,
  target,
  ERROR
);

// Only the corners that are still used, in the order they come up
const places = new Map<number, number>();
const kept = Uint32Array.from(light, (index) => {
  if (!places.has(index)) places.set(index, places.size);
  return places.get(index)!;
});
const out = Buffer.alloc(8 + places.size * STRIDE + kept.byteLength);
out.writeUInt32LE(places.size, 0);
out.writeUInt32LE(kept.length, 4);
for (const [from, to] of places)
  vertices.copy(out, 8 + to * STRIDE, from * STRIDE, (from + 1) * STRIDE);
Buffer.from(kept.buffer).copy(out, 8 + places.size * STRIDE);
writeFileSync(new URL('child-light.bin', folder), out);
console.log(
  `${indexCount / 3} triangles to ${kept.length / 3}, ${vertexCount} corners to ${places.size}, ` +
    `off by ${error.toFixed(4)}, ${out.length >> 10} KB`
);
