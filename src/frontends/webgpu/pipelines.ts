import { VERTEX_LAYOUT, type Gpu } from './gpu.ts';
import { CAR_LAYOUT } from './cars.ts';
import { CREEK_LAYOUT } from './meshes/reaches.ts';
import { CHILD_LAYOUT } from './meshes/child.ts';
import { FROND_LAYOUT, LEAF_LAYOUT, LIMB_LAYOUT, TILE_LAYOUT } from './meshes/plants.ts';
import type { Quality } from './quality.ts';
import type { Shaders } from './shaders/index.ts';
import { STROKE_LAYOUT } from './strokes.ts';
import { SHADES } from './sun.ts';
import { SOIL_FORMAT } from './soil.ts';

export const HDR_FORMAT: GPUTextureFormat = 'rgba16float';
export const VELOCITY_FORMAT: GPUTextureFormat = 'rg16float';
export const GLOSS_FORMAT: GPUTextureFormat = 'rg8unorm';
/**
 * The finished colors are what a screen shows, so eight bits of each are enough where there is not
 * much memory to spare.
 */
export const getPictureFormat = (isLight: boolean): GPUTextureFormat =>
  isLight ? 'rgba8unorm-srgb' : HDR_FORMAT;
/** The same once they are painted, with a little to spare for the upscaler to work from. */
export const getPaintedFormat = (isLight: boolean): GPUTextureFormat =>
  isLight ? 'rgb10a2unorm' : HDR_FORMAT;
/** How dark it is in the nooks. */
export const NOOKS_FORMAT: GPUTextureFormat = 'r8unorm';
export const DEPTH_FORMAT: GPUTextureFormat = 'depth24plus';

/** x, y, z and yaw of a footprint, then its age and side, and two to spare. */
export const PRINT_FLOATS = 8;
/** Squares of ground to a side in which drops are seen to burst. */
export const BURST_SIDE = 92;

/** Whatever has the same shape in the picture and in the sun's shadow maps. */
export const SOLIDS = ['child', 'land', 'leaf', 'mass', 'limb', 'frond', 'car'] as const;
export type Solid = (typeof SOLIDS)[number];
/** All of them but the child, who is on the paper first. */
const STANDING = SOLIDS.filter((name) => name !== 'child');

/** What paints each of them, where it is not one of its own. */
const FRAGMENTS: Partial<Record<Solid, string>> = { mass: 'leaf', limb: 'plant', frond: 'plant' };

const LAYOUTS: Record<Solid, GPUVertexBufferLayout[]> = {
  child: [CHILD_LAYOUT],
  land: [VERTEX_LAYOUT],
  leaf: [LEAF_LAYOUT],
  mass: [LEAF_LAYOUT],
  limb: [LIMB_LAYOUT],
  frond: [FROND_LAYOUT],
  car: [VERTEX_LAYOUT, CAR_LAYOUT],
};

export type Layouts = ReturnType<typeof createLayouts>;

export function createLayouts(device: GPUDevice) {
  const { VERTEX, FRAGMENT } = GPUShaderStage;
  const map = (binding: number, sampleType: GPUTextureSampleType = 'float') => ({
    binding,
    visibility: VERTEX | FRAGMENT,
    texture: { sampleType },
  });
  const pictures = (count: number): GPUBindGroupLayoutEntry[] =>
    Array.from({ length: count }, (_, binding) => ({ binding, visibility: FRAGMENT, texture: {} }));
  return {
    /** The frame uniform and the maps of the place, which every pass reads. */
    frame: device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: VERTEX | FRAGMENT, buffer: { type: 'uniform' } },
        map(1, 'unfilterable-float'),
        map(2),
        map(3),
        map(4),
        map(5, 'unfilterable-float'),
        map(6),
        map(7),
        map(8),
        { binding: 9, visibility: VERTEX | FRAGMENT, sampler: {} },
      ],
    }),
    shades: device.createBindGroupLayout({
      entries: [
        {
          binding: 0,
          visibility: FRAGMENT,
          texture: { sampleType: 'depth', viewDimension: '2d-array' },
        },
        { binding: 1, visibility: FRAGMENT, sampler: { type: 'comparison' } },
        { binding: 2, visibility: FRAGMENT, texture: {} },
        { binding: 3, visibility: FRAGMENT, texture: { viewDimension: '2d-array' } },
        { binding: 4, visibility: FRAGMENT, texture: {} },
      ],
    }),
    /** The sun's view of a part of the place, while the light off the ground is worked out. */
    soil: device.createBindGroupLayout({
      entries: [
        {
          binding: 0,
          visibility: FRAGMENT,
          texture: { sampleType: 'depth', viewDimension: '2d-array' },
        },
        { binding: 1, visibility: FRAGMENT, sampler: { type: 'comparison' } },
      ],
    }),
    /** What the child sees on every side. */
    sides: device.createBindGroupLayout({
      entries: [{ binding: 0, visibility: FRAGMENT, texture: { viewDimension: '2d-array' } }],
    }),
    nooks: device.createBindGroupLayout({ entries: pictures(1) }),
    /** Pictures and a way to read between their pixels, for the mirror and the paint. */
    mirror: device.createBindGroupLayout({
      entries: [...pictures(4), { binding: 4, visibility: FRAGMENT, sampler: {} }],
    }),
    paint: device.createBindGroupLayout({
      entries: [...pictures(5), { binding: 5, visibility: FRAGMENT, sampler: {} }],
    }),
    /** The brush strokes look at the picture to know what color to be. */
    strokes: device.createBindGroupLayout({
      entries: [map(0), map(1), { binding: 2, visibility: VERTEX | FRAGMENT, sampler: {} }],
    }),
    rain: device.createBindGroupLayout({ entries: pictures(3) }),
    glow: device.createBindGroupLayout({
      entries: [...pictures(1), { binding: 1, visibility: FRAGMENT, sampler: {} }],
    }),
  };
}

/** What it takes to draw the child in the rain on white paper. */
export type OpeningPipelines = Awaited<ReturnType<typeof createPipelines>['opening']>;
/** All of them. */
export type Pipelines = Awaited<ReturnType<typeof createPipelines>['all']>;

/** Compiles what the first picture needs, and only then the rest, for a phone does not do much at a time. */
export function createPipelines(
  { device, format }: Gpu,
  layouts: Layouts,
  { samples, upscaling, steps, lawns }: Quality,
  shaders: Shaders
) {
  const isLight = steps.length > 0;
  const compile = (label: string, code: string) => device.createShaderModule({ label, code });
  const sceneModule = compile('Scene', shaders.scene);
  const mirrorModule = compile('Mirror', shaders.mirror);
  const paintModule = compile('Paint', shaders.paint);
  const rainModule = compile('Rain', shaders.rain);
  const postModule = compile('Post', shaders.post);
  const layout = (...bindGroupLayouts: GPUBindGroupLayout[]) =>
    device.createPipelineLayout({ bindGroupLayouts });

  // Only the temporal upscaler asks how far each pixel moved
  const movement = steps.length && upscaling === 'temporal' ? { format: VELOCITY_FORMAT } : null;
  const sceneLayout = layout(layouts.frame, layouts.shades);
  const drawScene = (
    name: string,
    buffers: GPUVertexBufferLayout[],
    options: {
      fragment?: string;
      constants?: Record<string, number>;
      targets?: (GPUColorTargetState | null)[];
      depth?: Partial<GPUDepthStencilState>;
      topology?: GPUPrimitiveTopology;
    } = {}
  ) =>
    device.createRenderPipelineAsync({
      label: name,
      layout: sceneLayout,
      vertex: {
        module: sceneModule,
        entryPoint: `${name}Vertex`,
        buffers,
        constants: options.constants,
      },
      fragment: {
        module: sceneModule,
        entryPoint: `${options.fragment ?? name}Fragment`,
        targets: options.targets ?? [
          { format: HDR_FORMAT },
          { format: HDR_FORMAT },
          movement,
          { format: GLOSS_FORMAT },
        ],
      },
      primitive: { topology: options.topology ?? 'triangle-list' },
      depthStencil: {
        format: DEPTH_FORMAT,
        depthWriteEnabled: true,
        depthCompare: 'less',
        ...options.depth,
      },
      multisample: { count: samples },
    });

  const drawShade = (name: Solid, view: number) =>
    device.createRenderPipelineAsync({
      label: `${name} shade ${view}`,
      layout: layout(layouts.frame),
      vertex: {
        module: sceneModule,
        entryPoint: `${name}Vertex`,
        buffers: LAYOUTS[name],
        constants: { VIEW: view + 1 },
      },
      // The rest are as solid as their triangles. Leaves near the child are cut out of theirs.
      fragment:
        name === 'leaf' && view === 0
          ? { module: sceneModule, entryPoint: 'leafShadeFragment', targets: [] }
          : undefined,
      depthStencil: { format: DEPTH_FORMAT, depthWriteEnabled: true, depthCompare: 'less' },
    });

  const add: GPUBlendComponent = { srcFactor: 'one', dstFactor: 'one', operation: 'add' };
  const drawPrints = () =>
    drawScene(
      'print',
      [
        {
          arrayStride: PRINT_FLOATS * 4,
          stepMode: 'instance',
          attributes: [
            { shaderLocation: 0, offset: 0, format: 'float32x4' },
            { shaderLocation: 1, offset: 16, format: 'float32x2' },
          ],
        },
      ],
      {
        // A print only wets what is there. The ground keeps its color and its place.
        targets: [
          { format: HDR_FORMAT, blend: { color: add, alpha: add }, writeMask: GPUColorWrite.ALPHA },
          { format: HDR_FORMAT, writeMask: 0 },
          movement && { ...movement, writeMask: 0 },
          { format: GLOSS_FORMAT, writeMask: 0 },
        ],
        depth: { depthWriteEnabled: false, depthBias: -40, depthBiasSlopeScale: -2 },
        topology: 'triangle-strip',
      }
    );

  const drawScreen = (
    label: string,
    module: GPUShaderModule,
    [vertex, fragment]: [string, string],
    pipelineLayout: GPUPipelineLayout | 'auto',
    targets: GPUColorTargetState | GPUColorTargetState[],
    constants?: Record<string, number>
  ) =>
    device.createRenderPipelineAsync({
      label,
      layout: pipelineLayout,
      vertex: { module, entryPoint: vertex },
      fragment: { module, entryPoint: fragment, targets: [targets].flat(), constants },
    });

  const over: GPUBlendComponent = {
    srcFactor: 'src-alpha',
    dstFactor: 'one-minus-src-alpha',
    operation: 'add',
  };
  /** The same for a color that has been scaled by its cover already. */
  const onTop: GPUBlendComponent = { ...over, srcFactor: 'one' };
  const drawRain = (
    name: string,
    options: {
      buffers?: GPUVertexBufferLayout[];
      fragment?: string;
      topology?: GPUPrimitiveTopology;
    } = {}
  ) =>
    device.createRenderPipelineAsync({
      label: name,
      layout: layout(layouts.frame, layouts.rain),
      vertex: { module: rainModule, entryPoint: `${name}Vertex`, buffers: options.buffers },
      fragment: {
        module: rainModule,
        entryPoint: `${options.fragment ?? 'drop'}Fragment`,
        targets: [{ format, blend: { color: over, alpha: over } }],
      },
      primitive: { topology: options.topology ?? 'triangle-strip' },
    });

  const compileOpening = async () => {
    const [child, ground, sky, print, mirror, paint, rain, present] = await Promise.all([
      drawScene('child', LAYOUTS.child),
      drawScene('ground', [], { fragment: 'land' }),
      drawScene('sky', [], { depth: { depthWriteEnabled: false, depthCompare: 'less-equal' } }),
      drawPrints(),
      drawScreen(
        'Mirror',
        mirrorModule,
        ['mirrorVertex', 'mirrorFragment'],
        layout(layouts.frame, layouts.mirror),
        [{ format: HDR_FORMAT }, { format: getPictureFormat(isLight) }]
      ),
      drawScreen(
        'Paint',
        paintModule,
        ['paintVertex', 'paintFragment'],
        layout(layouts.frame, layouts.paint),
        { format: getPaintedFormat(isLight) }
      ),
      Promise.all(['burst', 'spray', 'fall'].map((name) => drawRain(name))),
      drawScreen('Present', postModule, ['vs', 'fsPresent'], 'auto', { format }),
    ]);
    const [burst, spray, fall] = rain as [GPURenderPipeline, GPURenderPipeline, GPURenderPipeline];
    return { child, ground, sky, print, mirror, paint, burst, spray, fall, present };
  };

  const compileRest = async () => {
    const nooksModule = compile('Nooks', shaders.nooks);
    const strokesModule = compile('Strokes', shaders.strokes);
    const glowModule = compile('Glow', shaders.glow);
    const beamsModule = compile('Beams', shaders.beams);
    const bounceModule = compile('Bounce', shaders.bounce);
    const drawBounce = (share: number) =>
      drawScreen(
        'Bounce',
        bounceModule,
        ['bounceVertex', 'bounceFragment'],
        layout(layouts.sides),
        { format: HDR_FORMAT, blend: { color: over, alpha: over } },
        { SHARE: share }
      );
    const [
      solids,
      shades,
      grass,
      twig,
      leafDab,
      massDab,
      foam,
      creekRing,
      poolRing,
      moss,
      shore,
      mats,
      nooks,
      brighten,
      shrink,
      grow,
      beams,
      strokes,
      bounce,
      soil,
      spread,
      press,
    ] = await Promise.all([
      Promise.all(
        STANDING.map((name) =>
          drawScene(name, LAYOUTS[name], {
            fragment: FRAGMENTS[name],
          })
        )
      ),
      Promise.all(SHADES.map((_, view) => Promise.all(SOLIDS.map((name) => drawShade(name, view))))),
      Promise.all(
        lawns.map(({ isCards, cell, inner, full, fades, reach, thins = 1e6 }) =>
          drawScene(isCards ? 'swath' : 'grass', [TILE_LAYOUT], {
            fragment: isCards ? 'swath' : 'plant',
            constants: {
              CELL: cell,
              INNER: inner,
              FULL: full,
              FADES: fades,
              REACH: reach,
              // Safari refuses a pipeline that sets what its shader never reads
              ...(!isCards && { THINS: thins }),
            },
          })
        )
      ),
      drawScene('twig', [LEAF_LAYOUT], { fragment: 'plant' }),
      drawScene('leaf', [LEAF_LAYOUT], { fragment: 'dab', constants: { DAB: 1 } }),
      drawScene('mass', [LEAF_LAYOUT], { fragment: 'dab', constants: { DAB: 1 } }),
      drawScene('foam', [CREEK_LAYOUT], {
        targets: [
          {
            format: HDR_FORMAT,
            blend: { color: over, alpha: over },
            writeMask: GPUColorWrite.RED | GPUColorWrite.GREEN | GPUColorWrite.BLUE,
          },
          { format: HDR_FORMAT, writeMask: 0 },
          movement && { ...movement, writeMask: 0 },
          {
            format: GLOSS_FORMAT,
            blend: { color: { srcFactor: 'zero', dstFactor: 'one-minus-src' }, alpha: {} },
            writeMask: GPUColorWrite.RED,
          },
        ],
        depth: { depthWriteEnabled: false },
      }),
      drawRain('creekRing', {
        buffers: [CREEK_LAYOUT],
        fragment: 'ring',
        topology: 'triangle-list',
      }),
      drawRain('poolRing', { fragment: 'ring' }),
      drawScene('moss', [VERTEX_LAYOUT]),
      drawScene('shore', [CREEK_LAYOUT]),
      drawScene('mats', [VERTEX_LAYOUT]),
      drawScreen(
        'Nooks',
        nooksModule,
        ['nooksVertex', 'nooksFragment'],
        layout(layouts.frame, layouts.nooks),
        { format: NOOKS_FORMAT }
      ),
      drawScreen(
        'Brighten',
        glowModule,
        ['glowVertex', 'shrinkFragment'],
        layout(layouts.glow),
        { format: HDR_FORMAT },
        { FIRST: 1 }
      ),
      drawScreen('Shrink', glowModule, ['glowVertex', 'shrinkFragment'], layout(layouts.glow), {
        format: HDR_FORMAT,
      }),
      drawScreen('Grow', glowModule, ['glowVertex', 'growFragment'], layout(layouts.glow), {
        format: HDR_FORMAT,
        blend: { color: add, alpha: add },
      }),
      drawScreen(
        'Beams',
        beamsModule,
        ['beamsVertex', 'beamsFragment'],
        layout(layouts.frame, layouts.glow),
        { format: HDR_FORMAT, blend: { color: add, alpha: add } }
      ),
      device.createRenderPipelineAsync({
        label: 'Strokes',
        layout: layout(layouts.frame, layouts.strokes),
        vertex: { module: strokesModule, entryPoint: 'strokeVertex', buffers: [STROKE_LAYOUT] },
        fragment: {
          module: strokesModule,
          entryPoint: 'strokeFragment',
          targets: [{ format: getPictureFormat(isLight), blend: { color: onTop, alpha: onTop } }],
        },
        // Half of them are on the far side of the child
        primitive: { cullMode: 'back' },
      }),
      Promise.all([drawBounce(1), drawBounce(0.35)]),
      drawScreen(
        'Soil',
        sceneModule,
        ['soilVertex', 'soilFragment'],
        layout(layouts.frame, layouts.soil),
        { format: SOIL_FORMAT }
      ),
      drawScreen('Spread', glowModule, ['glowVertex', 'spreadFragment'], layout(layouts.glow), {
        format: SOIL_FORMAT,
      }),
      device.createComputePipelineAsync({
        label: 'Press',
        layout: 'auto',
        compute: { module: compile('Press', shaders.press), entryPoint: 'press' },
      }),
    ]);
    return {
      solids: byName(STANDING, solids),
      shades: shades.map((list) => byName(SOLIDS, list)),
      grass,
      twig,
      dabs: { leaf: leafDab, mass: massDab },
      foam,
      rings: { creek: creekRing, pools: poolRing },
      moss,
      shore,
      mats,
      nooks,
      brighten,
      shrink,
      grow,
      beams,
      strokes,
      bounce: { whole: bounce[0], eased: bounce[1] },
      soil,
      spread,
      press,
    };
  };

  const opening = compileOpening();
  return {
    opening,
    all: opening.then(async (pipelines) => ({ ...pipelines, ...(await compileRest()) })),
  };
}

function byName<T extends Solid>(names: readonly T[], list: GPURenderPipeline[]) {
  return Object.fromEntries(names.map((name, i) => [name, list[i]!])) as Record<T, GPURenderPipeline>;
}
