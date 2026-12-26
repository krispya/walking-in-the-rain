import { mulberry32 } from 'math/random';
import type { Chart, PlaceMap } from '../../../place/load.ts';
import { gravelBar } from './backwaters.ts';
import { gatherMats, type Patch } from './mats.ts';
import { creekInstances } from './reaches.ts';
import type { Section } from './riffles.ts';

/** Give the ground the level of the nearest cross-section of water. The fourth
 * channel of damp is spare. Eight metres spans the whole fall of the survey. */
export function markWaterline({ area, creek }: PlaceMap, damp: Chart) {
  const { width, height, data } = damp;
  const nearest = new Float32Array(width * height).fill(Infinity);
  for (const [x, y, z, half] of creek) {
    const u = x - area.west - 0.5;
    const v = z - area.north - 0.5;
    const reach = half + 9;
    for (let j = Math.max(0, Math.floor(v - reach)); j <= Math.min(height - 1, v + reach); j++) {
      for (let i = Math.max(0, Math.floor(u - reach)); i <= Math.min(width - 1, u + reach); i++) {
        const k = j * width + i;
        const d = (i - u) ** 2 + (j - v) ** 2;
        if (d >= nearest[k]!) continue;
        nearest[k] = d;
        data[4 * k + 3] = Math.round((0.5 + y / 8) * 255);
      }
    }
  }
}

/** A crown with a shoulder, and a skirt which disappears into the gravel or the water. */
export const SHORE_SIDES = 9;
export function indexShore() {
  const indices = [];
  for (let j = 0; j < SHORE_SIDES; j++) {
    const a = 1 + 2 * j;
    const b = 1 + 2 * ((j + 1) % SHORE_SIDES);
    indices.push(0, b, a, a, b, b + 1, a, b + 1, a + 1);
  }
  return new Uint16Array(indices);
}

/** Loose gravel on the low shelves, and islands of filamentous growth in the
 * quiet water just below them. A positive height sits on land, a negative one floats. */
export function* seedShore(
  line: Section[],
  ground: PlaceMap['groundHeight'],
  current: Chart,
  pockets: Chart,
  scale: number
) {
  const state = mulberry32.create(4791);
  const roll = () => mulberry32.sample(state);
  const packing = mulberry32.create(302);
  const shore = creekInstances(line.length);
  const patches: Patch[] = [];
  const cell = 0.19;
  const slopeAt = (i: number) =>
    (line[i + 1]!.y - line[i]!.y) / (line[i + 1]!.along - line[i]!.along);

  function mat(
    i: number,
    x: number,
    water: number,
    z: number,
    tx: number,
    tz: number,
    along: number,
    side: number
  ) {
    const slope = slopeAt(i);
    const sizeFactor = roll();
    const spread = 0.13 + sizeFactor * 0.24;
    const count = 6 + Math.floor(roll() * 12);
    const tint = roll();
    patches.push({
      along: along + 0.18 * spread,
      side,
      spread: sizeFactor,
      phase: tint * Math.PI * 2,
    });
    for (let j = 0; j < count; j++) {
      const tail = j / count;
      const run = (tail - 0.3) * spread * (1.5 + 1.7 * tail);
      const across = spread * (roll() - 0.5) * (1.4 - 0.66 * tail);
      const px = x + tx * run - tz * across;
      const pz = z + tz * run + tx * across;
      const level = water + slope * run;
      const depth = level - ground(px, pz);
      if (depth < 0.012 || depth > 0.33) continue;
      const size = (0.052 + roll() * 0.164) * (1.0 - 0.44 * tail);
      const rise = (0.012 + roll() * 0.027) * (1.0 - 0.48 * tail);
      const breadth = size * (0.23 + 0.62 * roll());
      shore.add(i, size * 2.2, [px, level, pz], [-rise, tx * size, tz * size, breadth, tint]);
      if (j % 3 !== 0) continue;
      // Fine trailing strands cross the spaces between neighbouring lobes.
      const length = 0.64 * size + 0.068;
      const offset = (j % 2 ? 1 : -1) * breadth * 0.48;
      const u = px + tx * size - tz * offset;
      const v = pz + tz * size + tx * offset;
      const h = level + slope * size;
      if (h - ground(u, v) > 0.008)
        shore.add(
          i,
          length * 2,
          [u, h, v],
          [-0.009, tx * length, tz * length, 0.009 + 0.011 * tint, tint]
        );
    }
  }

  for (let i = 0; i < line.length - 1; i++) {
    yield;
    const a = line[i]!;
    const b = line[i + 1]!;
    const before = line[Math.max(0, i - 3)]!;
    const after = line[Math.min(line.length - 1, i + 3)]!;
    const bend = before.tx * after.tz - before.tz * after.tx;
    const steps = Math.ceil((b.along - a.along) / cell);
    for (const hand of [-1, 1]) {
      const bar = Math.min(1, Math.max(gravelBar(a.x, hand), hand * bend * 3.6));
      for (let step = 0; step < steps; step++) {
        const t = (step + roll()) / steps;
        const mix = (lo: number, hi: number) => lo + (hi - lo) * t;
        const bank = hand < 0 ? mix(a.left, b.left) : mix(a.right, b.right);
        const along = mix(a.along, b.along);
        const water = mix(a.y, b.y);
        const tx = mix(a.tx, b.tx);
        const tz = mix(a.tz, b.tz);
        const width = 1.28 + bar * 5.6;
        const inward = Math.min(3.4, bank);
        for (let k = 0; k * cell < width + inward; k++) {
          const out = (k + roll()) * cell - inward;
          const side = hand * (bank + out);
          const x = mix(a.x, b.x) - tz * side;
          const z = mix(a.z, b.z) + tx * side;
          const y = ground(x, z);
          const high = y - water;
          if (high > 0.49 || high < -0.29) continue;
          if (high >= -0.028) {
            // Flat gravel lobes extend up the beach. Coarser bands trace earlier water levels.
            const shelf = Math.max(0, 1 - Math.max(0, out) / width);
            const band = 0.5 + 0.5 * Math.cos(high * 42 + 1.8 * Math.sin(along * 0.61));
            if (roll() > (0.22 + 0.7 * bar) * (0.4 + 0.6 * band) * shelf) continue;
            if (Math.abs(ground(x - tz * hand * 0.48, z + tx * hand * 0.48) - y) > 0.18) continue;
            const size = (0.021 + 0.079 * roll() ** 2) * (0.77 + 0.46 * band);
            const yaw = Math.atan2(tz, tx) + (roll() - 0.5) * 2.96;
            const shift = cell * (mulberry32.sample(packing) - 0.5);
            const px = x + tx * shift;
            const pz = z + tz * shift;
            const h = ground(px, pz);
            shore.add(
              i,
              size * 1.3,
              [px, h, pz],
              [
                size * (0.31 + 0.36 * roll()),
                Math.cos(yaw) * size,
                Math.sin(yaw) * size,
                size * (0.54 + 0.39 * roll()),
                h - water,
              ]
            );
            continue;
          }
          if (Math.abs(side) > mix(a.half, b.half) - 0.28) continue;
          const u = Math.floor(along * scale);
          const v = Math.floor(current.height / 2 + side * scale);
          const c = 4 * (v * current.width + u);
          const q = 4 * ((v >> 1) * pockets.width + (u >> 1));
          const quiet = pockets.data[q + 3]! / 255;
          const turbulence = current.data[c + 2]! / 255;
          const rock = current.data[c + 3]! / 255;
          if (turbulence > 0.32 || rock > 0.72) continue;
          const light = 1 + high / 0.29;
          const shelter = 0.07 + 0.65 * quiet + 0.21 * bar + 0.28 * rock;
          if (roll() > 0.22 * light * shelter) continue;
          mat(i, x, water, z, tx, tz, along, side);
        }
      }
    }
  }
  return { ...shore.build(), mats: yield* gatherMats(patches, line, ground, current, scale) };
}
