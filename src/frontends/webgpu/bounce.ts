import { mat4, vec3, type Vec3 } from 'math';
import { aimFrame, CHILD, FRAME_FLOATS } from './frame.ts';
import { drawFullscreen, type Gpu } from './gpu.ts';
import {
  DEPTH_FORMAT,
  GLOSS_FORMAT,
  HDR_FORMAT,
  VELOCITY_FORMAT,
  type Layouts,
  type Pipelines,
} from './pipelines.ts';
import type { Quality } from './quality.ts';
import { drawScenery, type Scenery } from './scenery.ts';
import { createSight } from './sight.ts';

/** Pixels along each side of what the child sees. */
const SIZE = 16;
/** Everything is taken to be this many times further off when choosing how much of it to draw. */
const COARSE = 12;
const SPARSE = 40;
/** Metres past which it is only the color of the sky and the haze. */
const REACH = 130;
/** How high up the child the light is gathered, as a share of their height. */
const HEIGHT = 0.62;

/** The six ways to look, and which way is up in each. In step with bounce.wgsl. */
const SIDES: [ahead: Vec3, up: Vec3][] = [
  [
    [1, 0, 0],
    [0, 1, 0],
  ],
  [
    [-1, 0, 0],
    [0, 1, 0],
  ],
  [
    [0, 1, 0],
    [0, 0, 1],
  ],
  [
    [0, -1, 0],
    [0, 0, 1],
  ],
  [
    [0, 0, 1],
    [0, 1, 0],
  ],
  [
    [0, 0, -1],
    [0, 1, 0],
  ],
];

export type Bounce = ReturnType<typeof createBounce>;

/**
 * The light the world throws on the child. It is gathered from a small picture of each side of them,
 * one side at a time, since it changes no faster than they walk.
 */
export function createBounce({ device }: Gpu, layouts: Layouts, quality: Quality) {
  const { RENDER_ATTACHMENT, TEXTURE_BINDING } = GPUTextureUsage;
  const { samples } = quality;
  const textures: GPUTexture[] = [];
  const texture = (label: string, format: GPUTextureFormat, size: number[], sampleCount = 1) => {
    const usage = sampleCount > 1 ? RENDER_ATTACHMENT : RENDER_ATTACHMENT | TEXTURE_BINDING;
    const created = device.createTexture({ label, size, format, sampleCount, usage });
    textures.push(created);
    return created;
  };
  const sides = texture('Sides', HDR_FORMAT, [SIZE, SIZE, SIDES.length]);
  const light = texture('Bounce', HDR_FORMAT, [SIDES.length, 1]);
  const lightView = light.createView();
  // The scene is drawn as it always is, and all but its color is thrown away
  const flat = [SIZE, SIZE];
  const color = samples > 1 ? texture('Side', HDR_FORMAT, flat, samples).createView() : undefined;
  const isTemporal = quality.steps.length > 0 && quality.upscaling === 'temporal';
  const spare = [HDR_FORMAT, isTemporal ? VELOCITY_FORMAT : null, GLOSS_FORMAT].map(
    (format): GPURenderPassColorAttachment | null =>
      format && {
        view: texture('Spare', format, flat, samples).createView(),
        loadOp: 'clear',
        storeOp: 'discard',
      }
  );
  const depth = texture('Side depth', DEPTH_FORMAT, flat, samples).createView();
  const colors = SIDES.map((_, baseArrayLayer): GPURenderPassColorAttachment => {
    const view = sides.createView({ dimension: '2d', baseArrayLayer, arrayLayerCount: 1 });
    return color
      ? { view: color, resolveTarget: view, loadOp: 'clear', storeOp: 'discard' }
      : { view, loadOp: 'clear', storeOp: 'store' };
  });

  const frames = SIDES.map(() =>
    device.createBuffer({
      label: 'Side frame',
      size: FRAME_FLOATS * 4,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    })
  );
  const sidesGroup = device.createBindGroup({
    layout: layouts.sides,
    entries: [{ binding: 0, resource: sides.createView({ dimension: '2d-array' }) }],
  });
  const frameData = new Float32Array(FRAME_FLOATS);
  const projection = mat4.perspectiveZO(mat4.create(), Math.PI / 2, 1, 0.1, 900);
  const view = mat4.create();
  const eye = vec3.create();
  const target = vec3.create();
  let turn = 0;

  return {
    light: lightView,
    /** The buffers that stand in for the frame uniform, for a group to be made of each. */
    frames,
    /** Looks one way, or every way if the child has only just come to be here. */
    gather(
      encoder: GPUCommandEncoder,
      pipelines: Pipelines,
      groups: GPUBindGroup[],
      shadeGroup: GPUBindGroup,
      scenery: Scenery,
      frame: Float32Array,
      isCut: boolean
    ) {
      const due = isCut ? SIDES.keys().toArray() : [turn++ % SIDES.length];
      vec3.set(eye, frame[CHILD]!, frame[CHILD + 1]! + frame[CHILD + 3]! * HEIGHT, frame[CHILD + 2]!);
      for (const i of due) {
        const [ahead, up] = SIDES[i]!;
        mat4.lookAt(view, eye, vec3.add(target, eye, ahead), up);
        mat4.multiply(view, projection, view);
        aimFrame(frameData, frame, view, eye, SIZE, COARSE, SPARSE);
        device.queue.writeBuffer(frames[i]!, 0, frameData);
        const pass = encoder.beginRenderPass({
          label: 'Side',
          colorAttachments: [colors[i]!, ...spare],
          depthStencilAttachment: {
            view: depth,
            depthClearValue: 1,
            depthLoadOp: 'clear',
            depthStoreOp: 'discard',
          },
        });
        pass.setBindGroup(0, groups[i]!);
        pass.setBindGroup(1, shadeGroup);
        drawScenery(pass, pipelines, scenery, createSight(view), eye, {
          sparse: SPARSE,
          coarse: COARSE,
          reach: REACH,
          isRough: true,
        });
        pass.setPipeline(pipelines.sky);
        drawFullscreen(pass);
        pass.end();
      }
      const pass = encoder.beginRenderPass({
        label: 'Bounce',
        colorAttachments: [{ view: lightView, loadOp: 'load', storeOp: 'store' }],
      });
      pass.setPipeline(isCut ? pipelines.bounce.whole : pipelines.bounce.eased);
      pass.setBindGroup(0, sidesGroup);
      drawFullscreen(pass);
      pass.end();
    },
    destroy() {
      for (const buffer of frames) buffer.destroy();
      for (const target of textures) target.destroy();
    },
  };
}
