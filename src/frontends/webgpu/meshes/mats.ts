import type { Chart, PlaceMap } from '../../../place/load.ts';
import { VERTEX_FLOATS } from '../gpu.ts';
import type { Range } from '../scenery.ts';
import { emptyBox, growBox } from '../sight.ts';
import type { Section } from './riffles.ts';

export type Patch = { along: number; side: number; spread: number; phase: number };

// Metres to either side of the centre of the longest tangle, along the current.
const REACH = 1.85;

/** Accumulate one floating patch on the cross-section at 'along'. */
function gather(field: Float32Array, patch: Patch, along: number, scale: number) {
  const height = field.length / 3;
  const dx = (along - patch.along) / (0.8 + (REACH - 0.8) * patch.spread);
  if (Math.abs(dx) >= 1) return;
  const radius = (0.54 + 0.58 * patch.spread) * scale;
  const center = height / 2 + patch.side * scale - 0.5;
  const low = Math.max(0, Math.ceil(center - radius));
  const high = Math.min(height - 1, Math.floor(center + radius));
  const sin = Math.sin(patch.phase);
  const cos = Math.cos(patch.phase);
  for (let j = low; j <= high; j++) {
    const dz = (j - center) / radius;
    const f = 1 - dx * dx - dz * dz;
    if (f <= 0) continue;
    // A single patch peaks at one. Only overlapping patches can close a gap.
    // The two derivatives follow the small downstream and sideways excursions
    // of each patch, so a narrow join can open again as its neighbours drift.
    const at = 3 * j;
    field[at]! += f * f;
    field[at + 1]! += 4 * f * (dx * 0.046 * cos - dz * 0.085 * sin);
    field[at + 2]! += 4 * f * (dx * 0.046 * sin + dz * 0.085 * cos);
  }
}

/**
 * Where several tangles meet, let their fringes interlock into a common surface.
 * Work a cross-section at a time on the same grid as the flow around the rocks.
 * Keep just the two rows of indices needed to join the next strip of triangles.
 */
export function* gatherMats(
  patches: Patch[],
  line: Section[],
  ground: PlaceMap['groundHeight'],
  { width, height, data }: Chart,
  scale: number
) {
  const vertices: number[] = [];
  const indices: number[] = [];
  const blocks: Range[] = [];
  const field = new Float32Array(3 * height);
  let previous = new Int32Array(height).fill(-1);
  let row = new Int32Array(height);
  let block = { box: emptyBox(), first: 0, count: 0 };
  let section = 0;
  let start = 0;
  const ordered = patches.toSorted((a, b) => a.along - b.along);
  const rises: boolean[] = [];
  function triangle(a: number, b: number, c: number) {
    if (a < 0 || b < 0 || c < 0) return;
    if (rises[a] || rises[b] || rises[c]) indices.push(a, b, c);
  }

  // The patches stretch downstream, so sample twice as finely across the current.
  for (let i = 0; i < width; i += 2) {
    if (i % 32 === 0) yield;
    const along = (i + 0.5) / scale;
    while (section + 1 < line.length && line[section + 1]!.along <= along) section++;
    const a = line[section]!;
    const b = line[section + 1];
    if (!b) break;
    const t = (along - a.along) / (b.along - a.along);
    const mix = (lo: number, hi: number) => lo + (hi - lo) * t;
    const y = mix(a.y, b.y);
    const half = mix(a.half, b.half);

    field.fill(0);
    while (start < ordered.length && ordered[start]!.along < along - REACH) start++;
    for (let k = start; k < ordered.length; k++) {
      const patch = ordered[k]!;
      if (patch.along > along + REACH) break;
      gather(field, patch, along, scale);
    }

    if (i % (10 * scale) === 0) {
      block = { box: emptyBox(), first: indices.length, count: 0 };
    }
    row.fill(-1);
    for (let j = 0; j < height; j++) {
      const at = 3 * j;
      const mass = field[at]!;
      if (mass < 0.34) continue;
      const side = (j + 0.5 - height / 2) / scale;
      if (Math.abs(side) > half) continue;
      const x = mix(a.x - a.tz * side, b.x - b.tz * side);
      const z = mix(a.z + a.tx * side, b.z + b.tx * side);
      const depth = y - ground(x, z);
      const c = 4 * (j * width + i);
      const shelter = Math.max(
        0,
        Math.min(
          1,
          depth / 0.046,
          (0.345 - depth) / 0.16,
          (0.41 - data[c + 2]! / 255) * 4,
          (0.78 - data[c + 3]! / 255) * 3
        )
      );
      const amount = Math.min(mass, 3.1) * shelter;
      // Keep a submerged edge where the shallows suddenly run dry.
      // A cropped mesh there would leave a straight cut through the mat.
      row[j] = vertices.length / VERTEX_FLOATS;
      const sine = field[at + 1]! * shelter;
      const cosine = field[at + 2]! * shelter;
      vertices.push(x, y, z, amount, sine, cosine, along, side);
      // Omit triangles whose corners stay submerged for the entire cycle.
      rises.push(amount + Math.hypot(sine, cosine) > 1.1);
      growBox(block.box, [x, y, z], 0.38);
      if (!j) continue;
      const left = previous[j - 1]!,
        right = previous[j]!,
        bottom = row[j - 1]!,
        top = row[j]!;
      triangle(left, bottom, right);
      triangle(right, bottom, top);
    }
    if (!block.count && indices.length > block.first) blocks.push(block);
    block.count = indices.length - block.first;
    [previous, row] = [row, previous];
  }
  return { vertices: new Float32Array(vertices), indices: new Uint32Array(indices), blocks };
}
