import {
  HILLS,
  type Chart,
  type Hills,
  type PlaceMap,
  type ReadAsset,
  type WholePlace,
} from '../../place/load.ts';
import { markWaterline } from './meshes/shore.ts';

/** The heights of the ground, and the pictures that say what covers it. */
export function createMaps(device: GPUDevice, { area, heights }: PlaceMap) {
  const { COPY_DST, TEXTURE_BINDING, RENDER_ATTACHMENT } = GPUTextureUsage;
  const map = (label: string, format: GPUTextureFormat, size: [number, number], usage = 0) =>
    device.createTexture({ label, size, format, usage: COPY_DST | TEXTURE_BINDING | usage });
  const fill = (texture: GPUTexture, data: GPUAllowSharedBufferSource, bytes: number) => {
    const { width, height } = texture;
    device.queue.writeTexture({ texture }, data, { bytesPerRow: width * bytes }, [width, height]);
  };

  const [wide, deep] = [area.columns - 1, area.rows - 1];
  const ground = map('Heights', 'r32float', [area.columns, area.rows]);
  fill(ground, heights, 4);
  const covers = map('Cover', 'rgba8unorm', [wide * 2, deep * 2]);
  const damps = map('Damp', 'rgba8unorm', [wide, deep]);
  // An image is drawn into its texture, not copied
  const tones = map('Tone', 'rgba8unorm', [wide * 2, deep * 2], RENDER_ATTACHMENT);
  const skyline = map('Skyline', 'r32float', [HILLS.columns, 1]);
  const slopes = map('Hills', 'rgba8unorm', [HILLS.columns, HILLS.rows]);
  /** In the order the shaders bind them. How large those of the creek are is not known yet. */
  const all = [ground, covers, damps, tones, skyline, slopes];
  const creek = ['Creek current', 'Sheltered water'].map((label) => map(label, 'rgba8unorm', [1, 1]));
  return {
    get all() {
      return [...all, ...creek];
    },
    /** Fills in what is on the ground, once the place is whole. Groups that bind the maps have to be made again. */
    lay({ cover }: WholePlace, { current, pockets }: { current: Chart; pockets: Chart }) {
      fill(ground, heights, 4);
      fill(covers, cover.data, cover.channels);
      for (const [i, chart] of [current, pockets].entries()) {
        const { width, height, data, channels } = chart;
        const { label } = creek[i]!;
        creek[i]!.destroy();
        fill((creek[i] = map(label, 'rgba8unorm', [width, height])), data, channels);
      }
    },
    /** Fills in how damp and how green the ground is, and with it where the grass grows. */
    layDamp(place: PlaceMap, damp: Chart) {
      markWaterline(place, damp);
      fill(damps, damp.data, damp.channels);
    },
    layHills({ skyline: heights, picture }: Hills) {
      fill(skyline, heights, 4);
      fill(slopes, picture.data, picture.channels);
    },
    layTone(tone: ImageBitmap) {
      device.queue.copyExternalImageToTexture({ source: tone }, { texture: tones }, [
        tone.width,
        tone.height,
      ]);
      tone.close();
    },
  };
}

/** The color of the ground from the air. */
export async function loadTone(read: ReadAsset) {
  return createImageBitmap(new Blob([await read('tone.webp')]), {
    colorSpaceConversion: 'none',
    premultiplyAlpha: 'none',
  });
}
