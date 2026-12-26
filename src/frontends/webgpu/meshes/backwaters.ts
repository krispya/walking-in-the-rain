type Turn = {
  along: number;
  side: number;
  length: number;
  radius: number;
  turn: number;
  strength: number;
};
export type Backwaters = ReturnType<typeof backwaters>;

/**
 * Gravel bars read from references/aerial/1993-06-12-usgs-whole-walk.jpg, in metres from
 * the survey origin. Only the reach and side, since the western bend has moved. The actual
 * waterline comes from the heights of the bed. Facing downstream, positive is the north bank.
 */
const BARS = [
  [-482, 18, 1],
  [-446, 16, -1],
  [-288, 24, -1],
  [-207, 18, 1],
  [-133, 21, -1],
] as const;

export function gravelBar(x: number, hand: number) {
  return BARS.reduce(
    (m, [at, reach, side]) => (hand === side ? Math.max(m, 1 - Math.abs(x - at) / reach) : m),
    0
  );
}

/** A coarser map laid over the current. RG locate a point around a turn, B says how much
 * of the water turns back, and A where bubbles settle against the gravel. */
export function backwaters(width: number, height: number) {
  width = Math.ceil(width / 2);
  height = Math.ceil(height / 2);
  const data = new Uint8Array(width * height * 4);
  for (let i = 0; i < data.length; i += 4) data[i] = data[i + 1] = 128;
  return { width, height, channels: 4, data, turns: [] as Turn[] };
}

/** A sheltered oval. Reverse its cross-stream axis to turn the other way. */
export function pool(
  { width, height, data, turns }: Backwaters,
  scale: number,
  along: number,
  side: number,
  length: number,
  radius: number,
  turn: number,
  strength: number
) {
  const cx = along * scale;
  const cy = height / 2 + side * scale;
  const rx = length * scale;
  const ry = radius * scale;
  const left = Math.max(0, Math.floor(cx - rx));
  const right = Math.min(width, Math.ceil(cx + rx));
  const low = Math.max(0, Math.floor(cy - ry));
  const high = Math.min(height, Math.ceil(cy + ry));
  // Keep distinct centres. Interpolating between two strong turns stretches the bubbles into lines.
  for (let j = low; j < high; j++) {
    for (let i = left; i < right; i++) {
      if (data[(j * width + i) * 4 + 2]! < 48) continue;
      if (((i + 0.5 - cx) / rx) ** 2 + ((j + 0.5 - cy) / ry) ** 2 < 0.92) return;
    }
  }
  turns.push({ along, side, length, radius, turn, strength });
  for (let j = low; j < high; j++) {
    for (let i = left; i < right; i++) {
      const u = (i + 0.5 - cx) / rx;
      const v = (j + 0.5 - cy) / ry;
      const weight = Math.min(1, (1 - u * u - v * v) * 1.8) * strength;
      const k = (j * width + i) * 4;
      if (weight * 255 <= data[k + 2]!) continue;
      // Weight the offsets too, so they still point at the same centre when filtered at the rim.
      data[k] = Math.round(128 + 127 * u * weight);
      data[k + 1] = Math.round(128 + 127 * v * weight * turn);
      data[k + 2] = Math.round(255 * weight);
    }
  }
}

type Bank = { x: number; along: number; bank: number };

/** The current detaches where the bank draws away from it. It reattaches a few metres on. */
export function followBank(map: Backwaters, scale: number, sections: Bank[], hand: number) {
  const { width, height, data } = map;
  let next = 0;
  let previousShelter = 0;
  for (let k = 1; k < sections.length; k++) {
    const { x, along, bank } = sections[k]!;
    const before = sections[k - 1]!;
    const narrow = Math.min(before.bank, sections[Math.max(0, k - 2)]!.bank);
    const bar = gravelBar(x, hand);
    const shelter = Math.min(1, 0.55 * bar + 0.72 * Math.max(0, bank - narrow));
    if (along > next && shelter > 0.36 && bank > 1.5) {
      const radius = 0.55 + 0.65 * shelter;
      pool(
        map,
        scale,
        along,
        (bank - radius) * hand,
        1.65 * radius,
        radius,
        hand,
        0.55 + 0.42 * shelter
      );
      next = along + 3.6 * radius;
    }
    const start = Math.round(before.along * scale);
    const end = Math.round(along * scale);
    for (let i = start; i < Math.min(width, end); i++) {
      const t = (i + 0.5 - start) / (end - start);
      const edge = before.bank + (bank - before.bank) * t;
      const quiet = previousShelter + (shelter - previousShelter) * t;
      const cy = height / 2 + edge * hand * scale;
      for (
        let j = Math.max(0, Math.floor(cy - 2 * scale));
        j < Math.min(height, cy + 2 * scale);
        j++
      ) {
        const inward = (hand * (cy - j - 0.5)) / scale;
        const fringe = Math.max(0, 1 - Math.abs(inward - 0.32) / (0.72 + quiet * 0.84));
        const alpha = (j * width + i) * 4 + 3;
        data[alpha] = Math.max(data[alpha]!, Math.round(255 * fringe * (0.5 + 0.5 * quiet)));
      }
    }
    previousShelter = shelter;
  }
}
