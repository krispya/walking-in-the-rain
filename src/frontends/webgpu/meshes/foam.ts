import { mulberry32 } from 'math/random';
import { creekInstances } from './reaches.ts';
import type { Backwaters } from './backwaters.ts';
import type { Section, Stone } from './riffles.ts';

/** One instance is a small raft. The vertex shader gives each of its bubbles a separate life. */
export const bubblesPerRaft = (samples: number) => (samples === 1 ? 7 : 14);

/** Lay out sources once along the stream. Only the few metres near the eye need drawing. */
export function seedFoam(line: Section[], stones: Stone[], pockets: Backwaters, scale: number) {
  const state = mulberry32.create(1024);
  const roll = () => mulberry32.sample(state);
  const rafts = creekInstances(line.length);

  // The sign of the length selects a wake (-), an eddy (+), or a stranded raft (0).
  // The sign across the stream is which way it turns or which side of the rock it skirts.
  // With zero width the bubbles have escaped into the open current.
  function source(along: number, side: number, length: number, width: number, count: number) {
    let i = 0;
    let end = line.length - 1;
    while (end - i > 1) {
      const mid = (i + end) >> 1;
      if (line[mid]!.along > along) end = mid;
      else i = mid;
    }
    const a = line[i]!;
    const b = line[end]!;
    if (along < a.along || along >= b.along) return;
    const t = (along - a.along) / (b.along - a.along);
    const dx = b.x - a.x - (b.tz - a.tz) * side;
    const dz = b.z - a.z + (b.tx - a.tx) * side;
    const run = Math.hypot(dx, dz);
    if (run < 0.01) return;
    const x = a.x - a.tz * side + dx * t;
    const z = a.z + a.tx * side + dz * t;
    const y = a.y + (b.y - a.y) * t;
    rafts.add(
      i,
      Math.abs(length) + 0.75,
      [x, y, z],
      [(b.y - a.y) / run, dx / run, dz / run, length, width],
      count
    );
  }

  for (const { along, side, radius, depth, top } of stones) {
    if (radius < 0.17 || depth < 0.015 || top < -0.04) continue;
    for (const hand of [-1, 1]) {
      const reach = Math.min(3.4, radius * (3.1 + roll() * 2.3));
      source(along, side, -reach, hand * radius, Math.round(radius * reach * (9 + roll() * 9)));
    }
  }
  for (const { along, side, length, radius, turn, strength } of pockets.turns) {
    source(along, side, length, radius * turn, Math.ceil(68 * length * radius * strength));
    // A few loose strings leave the downstream side of the larger turns.
    if (radius * strength > 0.35) {
      source(along + 0.55 * length, side - turn * radius, -4.5, 0, 3);
    }
  }
  // Settle in irregular patches. Leave clear gaps even on the most sheltered bank.
  for (let i = 0; i < pockets.width; i++) {
    const along = (i + roll()) / scale;
    for (let j = 0; j < pockets.height; j++) {
      const k = (j * pockets.width + i) * 4;
      const quiet = pockets.data[k + 3]! / 255;
      if (quiet < 0.14 || roll() > quiet * quiet * 0.84) continue;
      const side = (j + roll() - pockets.height / 2) / scale;
      source(along, side, 0, quiet, 1 + Math.floor(quiet * roll() * 8));
    }
  }
  return rafts.build();
}
