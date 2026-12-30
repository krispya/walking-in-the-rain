import { mat4, vec3, type Vec3 } from 'math';
import type { PlaceMap } from '../../place/load.ts';
import { aimFrame, CHILD, FRAME_FLOATS, SUN, SUN_VIEWS } from './frame.ts';
import { drawFullscreen } from './gpu.ts';
import { DEPTH_FORMAT, type Layouts, type Pipelines } from './pipelines.ts';
import type { Quality } from './quality.ts';
import { drawScenery, type Scenery } from './scenery.ts';
import { createSight } from './sight.ts';
import { aimSun, TO_SUN } from './sun.ts';

/** The color of the ground in the first three, and how much of the sun gets down to it. */
export const SOIL_FORMAT: GPUTextureFormat = 'rgba8unorm-srgb';
/** Metres that the largest patch of ground a surface can be lit by is across, as a power of two. */
const WIDEST = 5;
/** Until it is known: grass, over half of it in the sun. */
const GRASS = { r: 0.12, g: 0.17, b: 0.045, a: 0.55 };

/** Pixels along each side of the sun's view of a part of the place. */
const VIEW_SIZE = 1024;
/** Metres along each side of a part, at most. */
const PART = 178;
/** How far the sun's view of one reaches to either side of the middle, across the light and up it. */
const REACH = { across: 128, along: 66 };
/** How far toward the sun its middle is, for the trees that throw their shadows in from there. */
const AHEAD = 35;

/** A part of the ground, in metres from the corner of the place, that the sun looks at in one go. */
export type Part = { left: number; top: number; width: number; height: number };

/** Cuts the place up into parts small enough for one view each. */
export function cutParts({ columns, rows }: Pick<PlaceMap['area'], 'columns' | 'rows'>) {
  const [wide, deep] = [columns - 1, rows - 1];
  const [across, down] = [Math.ceil(wide / PART), Math.ceil(deep / PART)];
  const edge = (i: number, count: number, size: number) => Math.round((i * size) / count);
  return Array.from({ length: across * down }, (_, n): Part => {
    const [i, j] = [n % across, Math.floor(n / across)];
    const [left, top] = [edge(i, across, wide), edge(j, down, deep)];
    return {
      left,
      top,
      width: edge(i + 1, across, wide) - left,
      height: edge(j + 1, down, deep) - top,
    };
  });
}

/** Writes the sun's view of a part of the place, and returns the middle of its ground. */
export function aimPart(
  out: Float32Array,
  part: Part,
  place: Pick<PlaceMap, 'area' | 'groundHeight'>
) {
  const x = place.area.west + part.left + part.width / 2;
  const z = place.area.north + part.top + part.height / 2;
  const middle: Vec3 = [x, place.groundHeight(x, z), z];
  aimSun(out, vec3.scaleAndAdd(vec3.create(), middle, TO_SUN, AHEAD), REACH, VIEW_SIZE);
  return middle;
}

export type Soil = ReturnType<typeof createSoil>;

/**
 * What the ground gives back of the light that falls on it, for whatever stands there to be lit from
 * below by the grass, the road or the shade it stands in. It is the same all through the walk, so it is
 * worked out once, a point for every metre. Each smaller size is of wider patches, for what is further up.
 */
export function createSoil(device: GPUDevice, { area }: Pick<PlaceMap, 'area'>) {
  const { RENDER_ATTACHMENT, TEXTURE_BINDING } = GPUTextureUsage;
  const texture = device.createTexture({
    label: 'Soil',
    size: [area.columns - 1, area.rows - 1],
    format: SOIL_FORMAT,
    mipLevelCount: WIDEST + 1,
    usage: RENDER_ATTACHMENT | TEXTURE_BINDING,
  });
  const levels = Array.from({ length: texture.mipLevelCount }, (_, baseMipLevel) =>
    texture.createView({ baseMipLevel, mipLevelCount: 1 })
  );
  const encoder = device.createCommandEncoder();
  for (const view of levels) {
    const attachment = { view, clearValue: GRASS, loadOp: 'clear', storeOp: 'store' } as const;
    encoder.beginRenderPass({ label: 'Soil', colorAttachments: [attachment] }).end();
  }
  device.queue.submit([encoder.finish()]);

  return {
    view: texture.createView(),
    destroy: () => texture.destroy(),
    /**
     * Works it out, once all there is to throw a shadow is there. The GPU gets one part at a time and
     * then a frame of the walk, for all of them at once would hold the picture up.
     */
    async lay(
      layouts: Layouts,
      pipelines: Pipelines,
      scenery: Scenery,
      { sparse }: Quality,
      groupFrame: (buffer: GPUBuffer) => GPUBindGroup
    ) {
      const { place } = scenery;
      const buffer = device.createBuffer({
        label: 'Soil frame',
        size: FRAME_FLOATS * 4,
        usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
      });
      const depth = device.createTexture({
        label: 'Soil shade',
        size: [VIEW_SIZE, VIEW_SIZE],
        format: DEPTH_FORMAT,
        usage: RENDER_ATTACHMENT | TEXTURE_BINDING,
      });
      const smoothly = { magFilter: 'linear', minFilter: 'linear' } as const;
      const frameGroup = groupFrame(buffer);
      const shadeGroup = device.createBindGroup({
        layout: layouts.soil,
        entries: [
          { binding: 0, resource: depth.createView({ dimension: '2d-array' }) },
          { binding: 1, resource: device.createSampler({ ...smoothly, compare: 'less-equal' }) },
        ],
      });
      const frame = new Float32Array(FRAME_FLOATS);
      // The view that shadows far off are drawn in
      const far = frame.subarray(SUN_VIEWS + 16, SUN_VIEWS + 32);
      const view = mat4.create();
      frame.set(TO_SUN, SUN);
      try {
        for (const part of cutParts(place.area)) {
          const middle = aimPart(far, part, place);
          for (let k = 0; k < 16; k++) view[k] = far[k]!;
          aimFrame(frame, frame, view, middle, VIEW_SIZE, 1, Math.min(sparse, 1e9));
          // How much of a tree is drawn goes by how far it is from the child
          frame.set(middle, CHILD);
          device.queue.writeBuffer(buffer, 0, frame);
          const encoder = device.createCommandEncoder();
          const shade = encoder.beginRenderPass({
            label: 'Soil shade',
            colorAttachments: [],
            depthStencilAttachment: {
              view: depth.createView(),
              depthClearValue: 1,
              depthLoadOp: 'clear',
              depthStoreOp: 'store',
            },
          });
          shade.setBindGroup(0, frameGroup);
          drawScenery(shade, pipelines, scenery, createSight(far), middle, { shade: 1, sparse });
          shade.end();
          const pass = encoder.beginRenderPass({
            label: 'Soil',
            colorAttachments: [{ view: levels[0]!, loadOp: 'load', storeOp: 'store' }],
          });
          pass.setPipeline(pipelines.soil);
          pass.setBindGroup(0, frameGroup);
          pass.setBindGroup(1, shadeGroup);
          pass.setScissorRect(part.left, part.top, part.width, part.height);
          drawFullscreen(pass);
          pass.end();
          device.queue.submit([encoder.finish()]);
          await device.queue.onSubmittedWorkDone();
        }
        const encoder = device.createCommandEncoder();
        const sampler = device.createSampler(smoothly);
        for (let i = 1; i < levels.length; i++) {
          const pass = encoder.beginRenderPass({
            label: 'Soil spread',
            colorAttachments: [{ view: levels[i]!, loadOp: 'clear', storeOp: 'store' }],
          });
          pass.setPipeline(pipelines.spread);
          pass.setBindGroup(
            0,
            device.createBindGroup({
              layout: layouts.glow,
              entries: [
                { binding: 0, resource: levels[i - 1]! },
                { binding: 1, resource: sampler },
              ],
            })
          );
          drawFullscreen(pass);
          pass.end();
        }
        device.queue.submit([encoder.finish()]);
      } finally {
        buffer.destroy();
        depth.destroy();
      }
    },
  };
}
