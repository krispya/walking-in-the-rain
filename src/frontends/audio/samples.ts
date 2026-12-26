// In step with scripts/sound.py, which cuts these out of field recordings.

/** Extra sound at either end of a loop, in seconds. */
const MARGIN = 0.2;
/** Seconds from one footstep in a recording to the next, and how many there are. */
export const SLOT = 0.5;
export const TAKES = 8;

export const LOOPS = ['pavement', 'leaves', 'raincoat', 'hood', 'creek'] as const;
export const SURFACES = ['path', 'paving', 'grass', 'bridge'] as const;
export type Surface = (typeof SURFACES)[number];
const NAMES = [...LOOPS, ...SURFACES, 'splash', 'calls'] as const;
export type SampleName = (typeof NAMES)[number];
export type Samples = Partial<Record<SampleName, AudioBuffer>>;

/** Fetches every recording. Each can be heard as soon as it is here, and is only missed if it fails. */
export function loadSamples(
  context: BaseAudioContext,
  onLoad: (name: SampleName, buffer: AudioBuffer) => void
) {
  return Promise.all(
    NAMES.map(async (name) => {
      try {
        const response = await fetch(`assets/sound/${name}.mp3`, { priority: 'low' });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        onLoad(name, await context.decodeAudioData(await response.arrayBuffer()));
      } catch (error) {
        console.warn(`Could not load the sound of ${name}`, error);
      }
    })
  );
}

/** Any take but the one before, each as likely as the next. */
export function chooseTake(previous: number, random: number) {
  if (previous < 0) return Math.floor(random * TAKES);
  const pick = Math.floor(random * (TAKES - 1));
  return pick >= previous ? pick + 1 : pick;
}

/** Some decoders leave some silence at each end of a file. */
export const takeOffset = (take: number, duration: number) =>
  take * SLOT + Math.max(0, duration - TAKES * SLOT) / 2;

/** The recordings run for whole seconds between margins. Ignore any decoder padding. */
export const loopSeconds = (duration: number) => Math.round(duration - 2 * MARGIN);

/**
 * Plays a loop for good. It goes round from inside one margin to inside the other, so it has no seam
 * even where a decoder has shifted it a little.
 */
export function startLoop(
  context: BaseAudioContext,
  buffer: AudioBuffer,
  out: AudioNode,
  { rate = 1, at = 0 } = {}
) {
  const source = context.createBufferSource();
  source.buffer = buffer;
  source.loop = true;
  source.loopStart = MARGIN;
  source.loopEnd = MARGIN + loopSeconds(buffer.duration);
  source.playbackRate.value = rate;
  source.connect(out);
  source.start(0, MARGIN + at);
  return source;
}
