import { R, type World } from 'koota';
import type { UpscalerCore } from '../../../vendor/upscaler/index.ts';
import { IsActive, View } from '../../camera/traits.ts';
import { LIFETIME, MOST_FOOTPRINTS } from '../../footprints/config.ts';
import { Footprint } from '../../footprints/traits.ts';
import { Painting } from '../../painting/traits.ts';
import { loadGrowth, type PlaceMap, type Survey } from '../../place/load.ts';
import { Time } from '../../time/traits.ts';
import { createBounce, type Bounce } from './bounce.ts';
import { createCars, drawCars, writeCars, type Cars } from './cars.ts';
import { CHILD, FRAME_FLOATS, SUN_VIEWS, writeFrame } from './frame.ts';
import { createGpu, drawFullscreen, type Gpu } from './gpu.ts';
import { createMaps, loadTone, readAsset, readPlaceFile } from './maps.ts';
import { readChild } from './meshes/child.ts';
import { buildStructures } from './meshes/structures.ts';
import {
  BURST_SIDE,
  createLayouts,
  createPipelines,
  DEPTH_FORMAT,
  PRINT_FLOATS,
  type Layouts,
  type Pipelines,
} from './pipelines.ts';
import { createPool, type Pool } from './pool.ts';
import { pickQuality, type Quality } from './quality.ts';
import {
  createScenery,
  createUploads,
  drawFoam,
  drawGrass,
  drawGround,
  drawScenery,
  layGrass,
  measureTwigs,
  type MeshBuffers,
  type Scenery,
} from './scenery.ts';
import { writeShaders } from './shaders/index.ts';
import { createSight } from './sight.ts';
import { pressSprigs } from './sprigs.ts';
import { layStrokes } from './strokes.ts';
import { SHADES } from './sun.ts';
import { createTargets, type Targets } from './targets.ts';

/** Drops thrown off the child at any one time. */
const SPRAY = 420;
/** The shadows far off are drawn again at least once in this many frames while a car drives by. */
const PASSING_PACE = 4;
/** Less of the picture than this does not show. */
const NOTHING = 0.002;
/** How much of it is drawn in lines when the light is worked out, a little before there is any color. */
const LIT = 0.5;
/** How much color there is when the bright parts begin to glow. In step with settled in paint.wgsl. */
const SETTLING = 0.8;

export type RendererContext = {
  gpu: Gpu;
  quality: Quality;
  /** Multisampling of the scene pass. */
  samples: number;
  /** Brings the frame up to display size, on a tier that draws below it. */
  upscaler?: UpscalerCore;
  /** Keeps what a frame is drawn into from one step to the next. */
  pool: Pool;
  /** Index into the tier's steps. Written by the resolution governor. */
  step: number;
  layouts: Layouts;
  pipelines: Pipelines;
  frameGroup: GPUBindGroup;
  /** The sun's shadow maps, one after another, and the group that reads them. */
  shadeViews: GPUTextureView[];
  shadeGroup: GPUBindGroup;
  /** The light the world throws on the child, and the frame as each side of them has it. */
  bounce: Bounce;
  sideGroups: GPUBindGroup[];
  scenery: Scenery;
  cars: Cars;
  buffers: {
    frame: GPUBuffer;
    prints: GPUBuffer;
    child: MeshBuffers;
    strokes: MeshBuffers;
  };
  samplers: { linear: GPUSampler };
  targets: Targets | null;
  /** The size the canvas ought to be, and when it came to be that. */
  sizing: { width: number; height: number; since: number };
  frameData: Float32Array<ArrayBuffer>;
  printData: Float32Array<ArrayBuffer>;
  /** Frames drawn, which says whose turn it is among what is not drawn every time. */
  drawn: number;
  /** Done once the trees and the colors of the ground are here. Until then there is only bare ground. */
  grown: Promise<void>;
  /** Frees whatever stays the same size. */
  release: () => void;
};

/**
 * Only a tier that draws below display size downloads the upscaler. It compiles its passes in the
 * background. Until it is ready, the smaller frame is stretched.
 */
async function loadUpscaler({ device }: Gpu, quality: Quality, memory: Pool) {
  if (!quality.steps.length) return undefined;
  try {
    const { UpscalerCore } = await import('../../../vendor/upscaler/index.ts');
    if (!UpscalerCore.isSupported(device)) return undefined;
    const { displayPasses } = quality;
    const upscaler = new UpscalerCore({ device, memory, motionScale: [1, 1], displayPasses });
    upscaler.settings.sharpness = 0.5;
    return upscaler;
  } catch (error) {
    console.warn('The upscaler is unavailable. Stretching the frame instead.', error);
    return undefined;
  }
}

/** Puts the place on the GPU. The trees and the colors of the ground come after, in their own time. */
function layPlace({ device }: Gpu, place: PlaceMap, quality: Quality) {
  const uploads = createUploads(device);
  const structures = buildStructures(place);
  const scenery = createScenery(uploads, place, quality, structures);
  const maps = createMaps(device, place, structures.creek);
  const grow = async () => {
    try {
      const [growth, tone] = await Promise.all([loadGrowth(readPlaceFile, place), loadTone()]);
      maps.color(place.damp!, place.hills!, tone);
      await scenery.plant(growth);
    } catch (error) {
      console.error('The walk goes on without its trees.', error);
    }
  };
  return { uploads, scenery, maps: maps.all, grown: grow() };
}

/**
 * Loads and compiles what it takes to draw the child on white paper, all of it at once: the shaders
 * only have to know what the survey says, and the ground has to wait for the whole place.
 */
export async function createRenderer(
  canvas: HTMLCanvasElement,
  survey: Survey | Promise<Survey>,
  place: PlaceMap | Promise<PlaceMap>,
  existing?: Gpu,
  quality = pickQuality()
): Promise<RendererContext> {
  const childFile = readAsset(`child/${quality.child}`);
  const opening = existing ?? createGpu(canvas);
  const [gpu, { child, strokes }, laid, compiled] = await Promise.all([
    opening,
    // The strokes are planned while the shaders compile, which takes longer
    childFile.then(readChild).then((child) => ({ child, strokes: layStrokes(child, quality.brush) })),
    Promise.all([opening, place]).then(([gpu, place]) => layPlace(gpu, place, quality)),
    Promise.all([opening, survey]).then(async ([gpu, survey]) => {
      const layouts = createLayouts(gpu.device);
      const pool = createPool(gpu.device);
      const shaders = writeShaders(survey, quality, measureTwigs(quality));
      const [pipelines, upscaler] = await Promise.all([
        createPipelines(gpu, layouts, quality, shaders),
        loadUpscaler(gpu, quality, pool),
      ]);
      return { layouts, pool, pipelines, upscaler };
    }),
  ]);
  const { device } = gpu;
  const { uploads, scenery, maps, grown } = laid;
  const { layouts, pool, pipelines, upscaler } = compiled;

  const printData = new Float32Array(MOST_FOOTPRINTS * PRINT_FLOATS);
  const buffers = {
    frame: device.createBuffer({
      label: 'Frame',
      size: FRAME_FLOATS * 4,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    }),
    prints: device.createBuffer({
      label: 'Footprints',
      size: printData.byteLength,
      usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
    }),
    child: uploads.uploadMesh('Child', child),
    strokes: uploads.uploadMesh('Strokes', strokes),
  };

  const { shadeSize } = quality;
  const shades = device.createTexture({
    label: 'Shades',
    size: [shadeSize, shadeSize, SHADES.length],
    format: DEPTH_FORMAT,
    usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
  });
  const smoothly = { magFilter: 'linear', minFilter: 'linear' } as const;
  const bounce = createBounce(gpu, layouts, quality);
  const sprigs = pressSprigs(device, pipelines.press, quality.sprigSize);
  const mapViews = maps.map((map) => map.createView());
  // Past the edge of the survey the ground is the same again, the other way round
  const mapSampler = device.createSampler({
    ...smoothly,
    mipmapFilter: 'linear',
    addressModeU: 'mirror-repeat',
    addressModeV: 'mirror-repeat',
  });
  const groupFrame = (buffer: GPUBuffer) =>
    device.createBindGroup({
      layout: layouts.frame,
      entries: [
        { binding: 0, resource: { buffer } },
        ...mapViews.map((resource, i) => ({ binding: i + 1, resource })),
        { binding: 9, resource: mapSampler },
      ],
    });

  return {
    gpu,
    quality,
    samples: quality.samples,
    upscaler,
    pool,
    step: quality.step,
    layouts,
    pipelines,
    frameGroup: groupFrame(buffers.frame),
    bounce,
    sideGroups: bounce.frames.map(groupFrame),
    shadeViews: SHADES.map((_, baseArrayLayer) =>
      shades.createView({ dimension: '2d', baseArrayLayer, arrayLayerCount: 1 })
    ),
    shadeGroup: device.createBindGroup({
      layout: layouts.shades,
      entries: [
        { binding: 0, resource: shades.createView({ dimension: '2d-array' }) },
        { binding: 1, resource: device.createSampler({ ...smoothly, compare: 'less-equal' }) },
        { binding: 2, resource: bounce.light },
        { binding: 3, resource: sprigs.createView({ dimension: '2d-array' }) },
      ],
    }),
    scenery,
    cars: createCars(uploads),
    buffers,
    samplers: { linear: device.createSampler(smoothly) },
    targets: null,
    sizing: { width: 0, height: 0, since: 0 },
    frameData: new Float32Array(FRAME_FLOATS),
    printData,
    drawn: 0,
    grown,
    release() {
      uploads.destroy();
      bounce.destroy();
      buffers.frame.destroy();
      buffers.prints.destroy();
      for (const texture of [shades, sprigs, ...maps]) texture.destroy();
    },
  };
}

export function destroyRenderer(renderer: RendererContext) {
  renderer.targets?.release();
  renderer.upscaler?.dispose();
  renderer.pool.clear();
  renderer.release();
}

/** Writes the footprints for the GPU, and returns how many there are. */
function writePrints(renderer: RendererContext, world: World) {
  const { printData, buffers, gpu } = renderer;
  let count = 0;
  world.query(R(Footprint)).each(({ position, yaw, isLeft, age }) => {
    if (count === MOST_FOOTPRINTS) return;
    const at = count++ * PRINT_FLOATS;
    printData[at] = position.$0;
    printData[at + 1] = position.$1;
    printData[at + 2] = position.$2;
    printData[at + 3] = yaw;
    printData[at + 4] = age / LIFETIME;
    printData[at + 5] = isLeft ? 1 : 0;
  });
  if (count) gpu.device.queue.writeBuffer(buffers.prints, 0, printData, 0, count * PRINT_FLOATS);
  return count;
}

export function drawFrame(renderer: RendererContext, world: World) {
  const view = world.queryFirst(View, IsActive)?.get(View);
  if (!view) return;
  const time = world.get(Time)!;

  const { gpu, pipelines, buffers, quality, frameGroup, frameData, scenery, cars } = renderer;
  const { device, canvas } = gpu;
  const { width, height } = canvas;
  if (width === 0 || height === 0) return;

  const ratio = quality.steps[renderer.step] ?? 1;
  const kept = renderer.targets;
  const isResized = kept?.width !== width || kept.height !== height || kept.ratio !== ratio;
  if (isResized) {
    kept?.release();
    renderer.targets = createTargets(renderer, width, height);
    // The step before is likely to be wanted again. A canvas of another size is not.
    renderer.pool.clear(kept?.width === width && kept.height === height);
  }
  const targets = renderer.targets!;
  const upscaler = renderer.upscaler?.isReady ? renderer.upscaler : undefined;
  const upscaled = upscaler && targets.upscaled;

  const { renderWidth, renderHeight } = targets;
  // On the temporal path each frame samples the scene a fraction of a pixel away from the last
  // one. The upscaler knows the offsets and resolves them into the larger image.
  const jitter = upscaled ? upscaler.beginFrame() : null;
  const tick = renderer.drawn++;
  // White paper hides all but where the ground is, and lines alone need no light on them
  const { lines, color, child } = world.get(Painting)!;
  const isBlank = Math.max(lines, color, child) < NOTHING;
  const isLit = lines > LIT || Math.max(color, child) > NOTHING;
  const dueShades: number[] = [];
  const farPace = Math.min(quality.farShadePace, cars.isAnyPassing ? PASSING_PACE : Infinity);
  const isCut = writeFrame(frameData, world, {
    renderWidth,
    renderHeight,
    width,
    height,
    shadeSize: quality.shadeSize,
    sparse: quality.sparse,
    coarse: quality.coarse,
    isShadeDue(index, isCut) {
      if (!isLit) return false;
      const isDue = isCut || (index ? tick % farPace === 3 : tick % quality.shadePace === 0);
      if (isDue) dueShades.push(index);
      return isDue;
    },
    jitter: (upscaled?.velocity && jitter) || undefined,
  });
  device.queue.writeBuffer(buffers.frame, 0, frameData);
  const prints = writePrints(renderer, world);
  if (!isBlank) writeCars(device.queue, cars, world, view.position);

  const encoder = device.createCommandEncoder();
  const drawChild = (pass: GPURenderPassEncoder, pipeline: GPURenderPipeline) => {
    pass.setPipeline(pipeline);
    pass.setVertexBuffer(0, buffers.child.vertices);
    pass.setIndexBuffer(buffers.child.indices, 'uint32');
    pass.drawIndexed(buffers.child.count);
  };

  for (const i of dueShades) {
    const shade = encoder.beginRenderPass({
      label: `Shade ${i}`,
      colorAttachments: [],
      depthStencilAttachment: {
        view: renderer.shadeViews[i]!,
        depthClearValue: 1,
        depthLoadOp: 'clear',
        depthStoreOp: 'store',
      },
    });
    const at = SUN_VIEWS + i * 16;
    shade.setBindGroup(0, frameGroup);
    // Their own shadow is never far from them
    if (!i) drawChild(shade, pipelines.shades[i]!.child);
    drawCars(shade, pipelines.shades[i]!.car, cars);
    const sight = createSight(frameData.subarray(at, at + 16));
    drawScenery(shade, pipelines, scenery, sight, frameData.subarray(CHILD, CHILD + 3), {
      shade: i,
      sparse: quality.sparse,
      coarse: quality.coarse,
    });
    shade.end();
  }

  if (isLit && (isCut || tick % quality.sidePace === 1 % quality.sidePace)) {
    renderer.bounce.gather(
      encoder,
      pipelines,
      renderer.sideGroups,
      renderer.shadeGroup,
      scenery,
      frameData,
      isCut
    );
  }

  const sight = createSight(view.viewProjection);
  const scene = encoder.beginRenderPass({
    label: 'Scene',
    colorAttachments: targets.scene,
    depthStencilAttachment: {
      view: targets.depth,
      depthClearValue: 1,
      depthLoadOp: 'clear',
      depthStoreOp: upscaled?.depth ? 'store' : 'discard',
    },
  });
  scene.setBindGroup(0, frameGroup);
  scene.setBindGroup(1, renderer.shadeGroup);
  drawChild(scene, pipelines.solids.child);
  if (isBlank) {
    drawGround(scene, pipelines, scenery, sight, view.position, quality);
  } else {
    drawCars(scene, pipelines.solids.car, cars);
    drawScenery(scene, pipelines, scenery, sight, view.position, quality);
    drawGrass(scene, pipelines, scenery, layGrass(device.queue, scenery, sight, view.position));
    drawFoam(scene, pipelines, scenery, sight, view.position);
  }
  scene.setPipeline(pipelines.sky);
  drawFullscreen(scene);
  if (prints) {
    scene.setPipeline(pipelines.print);
    scene.setVertexBuffer(0, buffers.prints);
    scene.draw(4, prints);
  }
  scene.end();

  const drawScreen = (
    label: string,
    targets: GPUTextureView | GPUTextureView[],
    pipeline: GPURenderPipeline,
    groups: GPUBindGroup[],
    loadOp: GPULoadOp = 'clear',
    more?: (pass: GPURenderPassEncoder) => void
  ) => {
    const pass = encoder.beginRenderPass({
      label,
      colorAttachments: [targets].flat().map((view) => ({ view, loadOp, storeOp: 'store' as const })),
    });
    pass.setPipeline(pipeline);
    for (const [i, group] of groups.entries()) pass.setBindGroup(i, group);
    drawFullscreen(pass);
    more?.(pass);
    pass.end();
  };
  const { glowViews, glowGroups } = targets;
  // There is no shade on white paper
  if (color > NOTHING) {
    drawScreen('Nooks', targets.nooks, pipelines.nooks, [frameGroup, targets.nooksGroup]);
  }
  drawScreen('Mirror', targets.lit, pipelines.mirror, [frameGroup, targets.mirrorGroup]);
  if (color > SETTLING) {
    for (const [i, target] of glowViews.entries()) {
      drawScreen('Shrink', target, i ? pipelines.shrink : pipelines.brighten, [glowGroups[i]!]);
    }
    for (let i = glowViews.length - 2; i >= 0; i--) {
      drawScreen('Grow', glowViews[i]!, pipelines.grow, [glowGroups[i + 2]!], 'load', (pass) => {
        // The beams are made from the glow a size down, and go in with the largest
        if (i) return;
        pass.setPipeline(pipelines.beams);
        pass.setBindGroup(0, frameGroup);
        pass.setBindGroup(1, glowGroups[2]!);
        drawFullscreen(pass);
      });
    }
  }
  // The brush is only out while the child is being painted
  if (child > NOTHING && child < 1 - NOTHING) {
    const { vertices, indices, count } = buffers.strokes;
    const pass = encoder.beginRenderPass({
      label: 'Strokes',
      colorAttachments: [{ view: targets.strokes, loadOp: 'clear', storeOp: 'store' }],
    });
    pass.setPipeline(pipelines.strokes);
    pass.setBindGroup(0, frameGroup);
    pass.setBindGroup(1, targets.strokesGroup);
    pass.setVertexBuffer(0, vertices);
    pass.setIndexBuffer(indices, 'uint32');
    pass.drawIndexed(count);
    pass.end();
  }
  drawScreen('Paint', targets.painted, pipelines.paint, [frameGroup, targets.paintGroup]);

  if (upscaled) {
    upscaler.encode(
      encoder,
      {
        color: upscaled.color,
        depth: upscaled.depth,
        velocity: upscaled.velocity,
        deltaTime: time.delta,
        reset: isCut || isResized,
      },
      { near: view.near, far: view.far, perspective: true }
    );
  }

  // The rain goes on last, at the size of the display. It moves too fast for the upscaler to follow.
  const present = encoder.beginRenderPass({
    label: 'Present',
    colorAttachments: [
      {
        view: gpu.context.getCurrentTexture().createView(),
        loadOp: 'clear',
        storeOp: 'store',
      },
    ],
  });
  present.setPipeline(pipelines.present);
  present.setBindGroup(0, upscaled?.presentGroup ?? targets.presentGroup);
  drawFullscreen(present);
  present.setBindGroup(0, frameGroup);
  present.setBindGroup(1, targets.rainGroup);
  present.setPipeline(pipelines.burst);
  present.draw(4, BURST_SIDE * BURST_SIDE);
  present.setPipeline(pipelines.spray);
  present.draw(4, SPRAY);
  present.setPipeline(pipelines.fall);
  present.draw(4, quality.drops);
  present.end();

  device.queue.submit([encoder.finish()]);
}
