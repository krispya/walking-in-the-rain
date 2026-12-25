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
    samples[i] = Math.sin(phase) * Math.exp(-damping * t) * Math.min(1, t * 2500);
  }
  return samples;
}

/**
 * A drop that breaks on something: a burst of noise with the sharpness of its edge from 0 to 1, over
 * the dull note of whatever it hit, in hertz.
 */
export function tap(rate: number, note: number, edge: number, random: () => number) {
  const samples = new Float32Array(Math.ceil(rate * 0.06));
  const decay = 950 - 650 * (1 - edge);
  let held = 0;
  for (let i = 0; i < samples.length; i++) {
    const t = i / rate;
    const noise = random() * 2 - 1;
    held += (noise - held) * (0.12 + 0.6 * edge);
    const body = Math.sin(TAU * note * t) * Math.exp(-150 * t) * (1 - edge * 0.75);
    samples[i] = (held * Math.exp(-decay * t) + body * 0.6) * Math.min(1, t * 4000);
  }
  return samples;
}

/** Noise with no pitch and no end. */
export function hiss(rate: number, seconds: number, random: () => number) {
  return Float32Array.from({ length: Math.ceil(rate * seconds) }, () => random() * 2 - 1);
}

/** The echo of a wide empty room, for one ear. It darkens as it dies away. */
export function emptiness(rate: number, seconds: number, random: () => number) {
  const samples = new Float32Array(Math.ceil(rate * seconds));
  const onset = Math.round(rate * 0.024);
  let held = 0;
  let energy = 0;
  for (let i = onset; i < samples.length; i++) {
    const along = i / samples.length;
    held += (random() * 2 - 1 - held) * (0.42 - 0.34 * along);
    samples[i] = held * Math.exp(-6.9 * along);
    energy += samples[i]! ** 2;
  }
  const scale = 1 / Math.sqrt(energy);
  for (let i = onset; i < samples.length; i++) samples[i]! *= scale;
  return samples;
}
