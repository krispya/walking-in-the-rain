// Sounds made from nothing. Each writes samples from -1 to 1, so they can be heard without a browser.

const TAU = Math.PI * 2;

/**
 * A drop that lands in standing water. What rings is the bubble it takes under: the smaller it is
 * the higher it sings, and the pitch climbs as it nears the surface. The formulas are from van den
 * Doel, "Physically Based Models for Liquid Sounds". The radius is in metres.
 */
export function bubble(rate: number, radius: number, rise: number) {
  const pitch = 3 / radius;
  const damping = 0.13 / radius + 0.0072 * radius ** -1.5;
  const samples = new Float32Array(Math.ceil((rate * 6.5) / damping));
  let phase = 0;
  for (let i = 0; i < samples.length; i++) {
    const t = i / rate;
    phase += (TAU * pitch * (1 + rise * damping * t)) / rate;
    const attack = 1 - Math.exp(-t * 900);
    samples[i] = 0.75 * Math.sin(phase) * Math.exp(-damping * t) * attack;
  }
  return samples;
}

/**
 * A light drop pattering on cloth, a leaf or damp ground: a soft, double-smoothed brush of noise
 * with the sharpness of its edge from 0 to 1, over a gentle pitch-dropping impact body, in hertz.
 */
export function tap(rate: number, note: number, edge: number, random: () => number) {
  const samples = new Float32Array(Math.ceil(rate * 0.045));
  const decay = 260 + 440 * edge;
  const alpha = 0.09 + 0.28 * edge;
  let h1 = 0;
  let h2 = 0;
  let phase = 0;
  for (let i = 0; i < samples.length; i++) {
    const t = i / rate;
    h1 += (random() * 2 - 1 - h1) * alpha;
    h2 += (h1 - h2) * alpha;
    phase += (TAU * note * (0.82 + 0.24 * Math.exp(-180 * t))) / rate;
    const body = Math.sin(phase) * Math.exp(-(130 + 100 * edge) * t) * (1 - edge * 0.55);
    const attack = 1 - Math.exp(-t * (750 + 850 * edge));
    samples[i] = (h2 * Math.exp(-decay * t) * 1.3 + body * 0.42) * attack;
  }
  return samples;
}

/** Noise with no pitch and no end. */
export function hiss(rate: number, seconds: number, random: () => number) {
  return Float32Array.from({ length: Math.ceil(rate * seconds) }, () => random() * 2 - 1);
}

/** The soft, warm echo of an empty room, for one ear. It darkens smoothly as it dies away. */
export function emptiness(rate: number, seconds: number, random: () => number) {
  const samples = new Float32Array(Math.ceil(rate * seconds));
  const onset = Math.round(rate * 0.022);
  const bloom = Math.max(1, Math.round(rate * 0.035));
  let h1 = 0;
  let h2 = 0;
  let energy = 0;
  for (let i = onset; i < samples.length; i++) {
    const along = i / samples.length;
    const cut = 0.14 - 0.11 * along;
    h1 += (random() * 2 - 1 - h1) * cut;
    h2 += (h1 - h2) * cut;
    const rise = Math.min(1, (i - onset) / bloom);
    samples[i] = h2 * rise * Math.exp(-6.9 * along);
    energy += samples[i]! ** 2;
  }
  const scale = 1 / Math.sqrt(energy);
  for (let i = onset; i < samples.length; i++) samples[i]! *= scale;
  return samples;
}
