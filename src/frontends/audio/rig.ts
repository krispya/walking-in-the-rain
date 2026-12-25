import type { Footsteps } from './footsteps.ts';
import { createFootsteps } from './footsteps.ts';
import type { Ground } from './ground.ts';
import { createRain, type Rain } from './rain.ts';
import { loadSamples, startLoop, type SampleName, type Samples } from './samples.ts';
import { createScape, type Scape } from './scape.ts';
import { emptiness, hiss } from './synth.ts';

/** What every voice is made with, and where it can be sent. */
export type Desk = {
  context: AudioContext;
  samples: Samples;
  /** Noise to cut other sounds out of. */
  hiss: AudioBuffer;
  /** Whatever is out in the picture. It is dull until there is some color in it. */
  world: BiquadFilterNode;
  /** The coat and the child's own steps. */
  close: GainNode;
  center: GainNode;
  stereo: GainNode;
  /** A faint reflection while the paper is still white. */
  hall: GainNode;
};

export type AudioRig = Desk & {
  master: GainNode;
  isMuted: boolean;
  /** What the child walks on. It is missed until its pictures have been read. */
  ground?: Ground;
  rain: Rain;
  scape: Scape;
  footsteps: Footsteps;
};

/** Puts samples in a buffer, with a channel for each. */
export function toBuffer(context: BaseAudioContext, ...channels: Float32Array[]) {
  const buffer = context.createBuffer(channels.length, channels[0]!.length, context.sampleRate);
  for (const [i, samples] of channels.entries())
    buffer.copyToChannel(samples as Float32Array<ArrayBuffer>, i);
  return buffer;
}

/** A node with its settings, to go on the line it is connected in. */
export function makeGain(context: BaseAudioContext, gain = 0) {
  const node = context.createGain();
  node.gain.value = gain;
  return node;
}

export function makeFilter(
  context: BaseAudioContext,
  type: BiquadFilterType,
  hertz: number,
  q = type === 'bandpass' ? 1 : -3
) {
  const node = context.createBiquadFilter();
  node.type = type;
  node.frequency.value = hertz;
  node.Q.value = q;
  return node;
}

/** Lets a setting drift to a new value, over about three times as many seconds as given. */
export function ease(param: AudioParam, value: number, now: number, seconds: number) {
  param.setTargetAtTime(value, now, seconds);
}

/** One set of voices, for as long as the page is open. */
export function createAudioRig(): AudioRig {
  // A phone in silent mode mutes a page unless it says that it plays something
  try {
    const { audioSession } = navigator as Navigator & { audioSession?: { type: string } };
    if (navigator.maxTouchPoints > 0 && audioSession) audioSession.type = 'playback';
  } catch {
    // It keeps the session the browser gave it
  }
  const context = new AudioContext({ latencyHint: 'interactive' });
  const { sampleRate } = context;

  // Drops and footsteps are sharp. This holds the few that land together under the top.
  const limiter = context.createDynamicsCompressor();
  limiter.threshold.value = -9;
  limiter.knee.value = 6;
  limiter.ratio.value = 12;
  limiter.attack.value = 0.002;
  limiter.release.value = 0.16;
  const master = makeGain(context);
  master.connect(limiter).connect(context.destination);

  const world = makeFilter(context, 'lowpass', 700);
  world.connect(master);

  // Blend the two ears together at first. The center stays at the same level as they spread apart.
  const close = makeGain(context, 1);
  const center = makeGain(context, 1);
  center.channelCount = 1;
  center.channelCountMode = 'explicit';
  const stereo = makeGain(context);
  close.connect(center).connect(master);
  close.connect(stereo).connect(master);

  const hall = makeGain(context);
  const room = context.createConvolver();
  room.normalize = false;
  const thin = makeFilter(context, 'highpass', 110);
  const warm = makeFilter(context, 'lowpass', 1100);
  const ear = () => emptiness(sampleRate, 0.55, Math.random);
  room.buffer = toBuffer(context, ear(), ear());
  hall.connect(thin).connect(warm).connect(room).connect(close);

  const desk: Desk = {
    context,
    samples: {},
    hiss: toBuffer(context, hiss(sampleRate, 11, Math.random)),
    world,
    close,
    center,
    stereo,
    hall,
  };
  const rig: AudioRig = {
    ...desk,
    master,
    isMuted: false,
    rain: createRain(desk),
    scape: createScape(desk),
    footsteps: createFootsteps(),
  };

  // Let the recordings drift apart so the same drops don't keep landing together.
  const loops: Partial<Record<SampleName, AudioNode[]>> = {
    ...rig.rain.beds,
    creek: rig.scape.creek.map(({ panner }) => panner),
  };
  void loadSamples(context, (name, buffer) => {
    rig.samples[name] = buffer;
    for (const [i, out] of (loops[name] ?? []).entries()) {
      const rate = (i === 0 ? 1 : 0.937) * (0.985 + 0.03 * Math.random());
      startLoop(context, buffer, out, { rate, at: i * 7.3 });
    }
  });
  return rig;
}
