import { mulberry32 } from 'math/random';
import { CREEK_DROP, creekProfile } from '../../../place/creek.ts';
import type { Chart, WholePlace } from '../../../place/load.ts';
import { backwaters, followBank, pool } from './backwaters.ts';
import type { Builder } from './builder.ts';
import { seedFoam } from './foam.ts';
import { stoneBeds } from './riffles.ts';
import { seedRings } from './rings.ts';
import { seedShore } from './shore.ts';

/** Samples per metre on a strip unrolled along the creek. */
export const CURRENT_SCALE = 8;

/** Number of shells, from the tips of the moss down to the wet stone. */
export const mossLayers = (samples: number) => (samples === 1 ? 5 : 10);

/**
 * The survey goes downhill. Give the water two coordinates in metres, along the current and
 * across it. The second is stored as a share of the strip, with the middle at one half.
 */
export function* addCreek(
  builder: Builder,
  { creek, channel, groundHeight, floorHeight }: WholePlace
) {
  const shapes = mulberry32.create(931);
  const shape = () => mulberry32.sample(shapes);
  const sections = creekProfile(creek, groundHeight);
  const along = sections.at(-1)!.along;
  const span = 2 * Math.ceil(Math.max(...sections.map((s) => s.half)) + 1);
  // Keep texel centres aligned at half resolution, even at the very end of the creek.
  const width = 2 * Math.ceil((along * CURRENT_SCALE) / 2);
  const height = span * CURRENT_SCALE;
  const data = new Uint8Array(width * height * 4);
  // A neutral current has no deflection, broken water or shade.
  for (let i = 0; i < data.length; i += 4) data[i] = data[i + 1] = 128;
  const current = { width, height, channels: 4, data };

  yield;
  const pockets = backwaters(width, height);
  yield;
  const scale = CURRENT_SCALE / 2;
  for (const hand of [-1, 1]) {
    const bank = sections.map(({ x, along, left, right }) => ({
      x,
      along,
      bank: hand < 0 ? left : right,
    }));
    followBank(pockets, scale, bank, hand);
    yield;
  }
  let last: [number, number] | undefined;
  for (const { x, y, z, half, along, tx, tz } of sections) {
    const edge = (side: number) => {
      builder.kind('water', 0.5 + side / span, along);
      return builder.vertex([x - tz * side, y, z + tx * side], [0, 1, 0]);
    };
    const pair: [number, number] = [edge(half), edge(-half)];
    if (last) {
      builder.triangle(last[0], pair[0], last[1]);
      builder.triangle(last[1], pair[0], pair[1]);
    }
    last = pair;
  }

  const moss: number[] = [];
  // Rock formations span the old channel. Only foam and greenery follow the receding banks.
  const stones = stoneBeds(channel, groundHeight, CREEK_DROP);
  for (const { x, y, z, along, side, radius, top, depth } of stones) {
    yield;
    rock(builder, shape, moss, x, y, z, radius, top, depth);
    if (depth <= -0.04 || radius <= 0.14) continue;
    addEddy(current, along, side, radius, top);
    if (radius <= 0.38 || top <= 0.035) continue;
    // The two sides of a boulder's wake turn against each other.
    for (const sign of [-1, 1]) {
      const main = sign * side >= 0;
      const reach = main ? 1.58 : 1.04;
      const strength = Math.min(1, radius * 1.14) * (main ? 0.98 : 0.61);
      pool(
        pockets,
        scale,
        along + radius * (main ? 2.5 : 2),
        side + sign * radius * 0.78,
        radius * reach,
        radius * (main ? 0.93 : 0.66),
        -sign,
        strength
      );
    }
  }
  const foam = seedFoam(sections, stones, pockets, scale);
  const shore = yield* seedShore(sections, groundHeight, current, pockets, CURRENT_SCALE);
  const rings = seedRings(sections, floorHeight);
  return { current, pockets, moss: new Uint32Array(moss), foam, shore, rings };
}

/** A water-worn stone with a broad tilted face and an uneven shoulder, rooted in the bed. */
function rock(
  builder: Builder,
  roll: () => number,
  moss: number[],
  x: number,
  y: number,
  z: number,
  radius: number,
  top: number,
  depth: number
) {
  // Use size as a proxy for stability. Leave loose cobbles and dry gravel bare.
  // The upper half of the share marks a colonised stone. Both halves keep its tint.
  const tint = roll();
  const turn = roll();
  const settled = radius >= 0.23 && depth >= 0.035 && top > 0.015;
  const holdsMoss = settled && turn < Math.min(0.72, radius * 1.16);
  builder.kind('rock', (holdsMoss ? 0.5 : 0) + 0.49 * tint, y);
  const sides = radius > 0.3 ? 9 : 5;
  const angle = turn * 2 * Math.PI;
  const narrow = 0.62 + roll() * 0.38;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const lean = 0.4 * (roll() - 0.5);
  const slope = 0.09 + 0.094 * roll();
  const cap = builder.vertex([x + lean * radius, y + top, z], [0, 1, 0]);
  for (let j = 0; j < sides; j++) {
    const t = (j + 0.45 * roll()) * ((2 * Math.PI) / sides);
    const c = Math.cos(t);
    const s = Math.sin(t);
    const dx = c * cos - s * sin * narrow;
    const dz = c * sin + s * cos * narrow;
    const r = radius * (0.82 + 0.23 * roll());
    const shoulder = 0.41 + roll() * 0.21;
    builder.vertex([x + dx * r, y - depth - radius * 0.65, z + dz * r], [dx, 0, dz]);
    const bevel = 0.42 + roll() * 0.18;
    builder.vertex([x + dx * r, y + top - r * bevel, z + dz * r], [dx, 0.22, dz]);
    builder.vertex(
      [
        x + (dx * 0.84 + lean * 0.45) * r,
        y + top - r * (bevel * 0.54 + lean * dx * 0.65),
        z + dz * 0.84 * r,
      ],
      [dx, 0.89, dz]
    );
    builder.vertex(
      [
        x + (dx * shoulder + lean) * r,
        y + top - r * (slope + lean * dx + 0.085 * dz),
        z + dz * shoulder * r,
      ],
      [dx * 0.5, 1, dz * 0.5]
    );
  }
  const face = (a: number, b: number, c: number) => {
    builder.triangle(a, b, c);
    // Near the eye we draw the nap over these same triangles, right up to the waterline.
    if (holdsMoss) moss.push(a, b, c);
  };
  for (let j = 0; j < sides; j++) {
    const a = cap + 1 + 4 * j;
    const b = cap + 1 + 4 * ((j + 1) % sides);
    for (let k = 0; k < 3; k++) {
      face(a + k, a + k + 1, b + k);
      face(a + k + 1, b + k + 1, b + k);
    }
    face(a + 3, cap, b + 3);
  }
}

/**
 * Bend the streamlines around a rock once, when it is laid. Red and green offset the moving
 * brushwork, blue catches foam at the lip and in the wake, alpha shades the gravel underneath.
 */
export function addEddy(
  { width, height, data }: Chart,
  along: number,
  side: number,
  radius: number,
  top: number
) {
  const cx = along * CURRENT_SCALE;
  const cy = side * CURRENT_SCALE + height / 2;
  const r = radius * CURRENT_SCALE;
  const breaks = Math.min(1, Math.max(0, 0.42 + top / radius));
  const push = (at: number, shift: number) =>
    Math.max(0, Math.min(255, Math.round(data[at]! + shift * 128)));
  const left = Math.max(0, Math.floor(cx - 3 * r));
  const right = Math.min(width, Math.ceil(cx + 7 * r));
  const low = Math.max(0, Math.floor(cy - 3 * r));
  const high = Math.min(height, Math.ceil(cy + 3 * r));
  for (let j = low; j < high; j++) {
    for (let i = left; i < right; i++) {
      const x = (i + 0.5 - cx) / r;
      const y = (j + 0.5 - cy) / r;
      const d = Math.sqrt(x * x + y * y);
      const k = (j * width + i) * 4;
      // Potential flow around a cylinder, faded back into the undisturbed stream.
      const bend = (breaks * radius * Math.min(1, Math.max(0, (3 - d) * 0.65))) / Math.max(1, d * d);
      data[k] = push(k, bend * x);
      data[k + 1] = push(k + 1, -bend * y);
      const lip = Math.max(0, 1 - Math.abs(d - 0.95) * 2.3);
      const tail = Math.max(0, Math.min(x, 1 - x / 7));
      const wake = tail * Math.max(0, 1 - Math.abs(Math.abs(y) - 0.8 + 0.11 * x) * 1.25);
      // The water breaks harder where two wakes meet in a narrow gap.
      const prior = data[k + 2]!;
      const froth = 255 * breaks * Math.max(lip * 0.87, wake);
      data[k + 2] = Math.min(255, Math.max(prior, froth) + 0.32 * Math.min(prior, froth));
      data[k + 3] = Math.max(data[k + 3]!, 255 * Math.max(0, 1 - Math.max(0, d - 0.66)));
    }
  }
}
