import { HILLS, type Chart, type Hills, type PlaceMap, type ReadAsset } from '../../place/load.ts';

/** How many times to ask for a file before giving up on it, and how long to wait in between. */
const TRIES = 4;
const PATIENCE = 700;

/** Reads a file of the app over the network. A phone out walking loses its signal now and then. */
export async function readAsset(path: string, priority: RequestPriority = 'auto') {
  for (let tried = 1; ; tried++) {
    try {
      const response = await fetch(`assets/${path}`, { priority });
      if (response.ok) return await response.arrayBuffer();
      throw new Error(`${path} did not load: ${response.status}`);
    } catch (error) {
      if (tried === TRIES) throw error;
      await new Promise((resolve) => setTimeout(resolve, PATIENCE * tried));
    }
  }
}

export const readPlaceFile: ReadAsset = (name) => readAsset(`place/${name}`);

/** The heights of the ground, and the pictures that say what covers it. */
export function createMaps(device: GPUDevice, { area, heights, cover }: PlaceMap) {
  const { COPY_DST, TEXTURE_BINDING, RENDER_ATTACHMENT } = GPUTextureUsage;
  const map = (label: string, format: GPUTextureFormat, size: [number, number], usage = 0) =>
    device.createTexture({ label, size, format, usage: COPY_DST | TEXTURE_BINDING | usage });
  const fill = (texture: GPUTexture, data: GPUAllowSharedBufferSource, bytes: number) => {
    const { width, height } = texture;
    device.queue.writeTexture({ texture }, data, { bytesPerRow: width * bytes }, [width, height]);
  };

  const ground = map('Heights', 'r32float', [area.columns, area.rows]);
  fill(ground, heights, 4);
  const covers = map('Cover', 'rgba8unorm', [cover.width, cover.height]);
  fill(covers, cover.data, cover.channels);
  const damps = map('Damp', 'rgba8unorm', [area.columns - 1, area.rows - 1]);
  // An image is drawn into its texture, not copied
  const tones = map('Tone', 'rgba8unorm', [cover.width, cover.height], RENDER_ATTACHMENT);
  const skyline = map('Skyline', 'r32float', [HILLS.columns, 1]);
  const slopes = map('Hills', 'rgba8unorm', [HILLS.columns, HILLS.rows]);
  return {
    /** In the order the shaders bind them. */
    all: [ground, covers, damps, tones, skyline, slopes],
    /** Fills in those that are only wanted once there is something on the paper. */
    color(damp: Chart, hills: Hills, tone: ImageBitmap) {
      fill(damps, damp.data, damp.channels);
      fill(skyline, hills.skyline, 4);
      fill(slopes, hills.picture.data, hills.picture.channels);
      device.queue.copyExternalImageToTexture({ source: tone }, { texture: tones }, [
        tone.width,
        tone.height,
      ]);
      tone.close();
    },
  };
}

/** The color of the ground from the air. */
export async function loadTone() {
  return createImageBitmap(new Blob([await readPlaceFile('tone.webp')]), {
    colorSpaceConversion: 'none',
    premultiplyAlpha: 'none',
  });
}
