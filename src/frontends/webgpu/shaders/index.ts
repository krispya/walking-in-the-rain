import { PARTS } from '../../../body/traits.ts';
import { EVERYTHING, RUNNING } from '../../../painting/config.ts';
import type { Survey } from '../../../place/load.ts';
import { CAR_LENGTH, CAR_WIDTH } from '../../../traffic/config.ts';
import { RAINED, STANDING } from '../frame.ts';
import { faceAround, LEAST_MASS_DABS, MASS_DABS } from '../crowns.ts';
import {
  CLUMP,
  FAR_SHADE_SHARE,
  LAST_BLADE,
  LEAST_LEAF_DABS,
  SHOOT_SIGHT,
  STEM,
  stemSight,
  SHOOTS,
  twigSight,
} from '../detail.ts';
import { kindConstants } from '../meshes/builder.ts';
import { CURRENT_SCALE, mossLayers } from '../meshes/creek.ts';
import { DROPS, RING_SIDE, RING_SIGHT, RING_SQUARE } from '../meshes/rings.ts';
import { LEAFLET_ORDER, LIMB_SIDES, PINNAE } from '../meshes/plants.ts';
import { SHORE_SIDES } from '../meshes/shore.ts';
import { BURST_SIDE } from '../pipelines.ts';
import type { Quality } from '../quality.ts';
import { SPRIGS, TUFTS, WIDTHS } from '../sprigs.ts';
import { BUSH_STEMS } from '../twigs.ts';
import beams from './beams.wgsl?raw';
import bounce from './bounce.wgsl?raw';
import cars from './cars.wgsl?raw';
import childParts from './child.wgsl?raw';
import common from './common.wgsl?raw';
import creek from './creek.wgsl?raw';
import foam from './foam.wgsl?raw';
import glow from './glow.wgsl?raw';
import land from './land.wgsl?raw';
import light from './light.wgsl?raw';
import mirrorPass from './mirror.wgsl?raw';
import nooksPass from './nooks.wgsl?raw';
import paintPass from './paint.wgsl?raw';
import plants from './plants.wgsl?raw';
import post from './post.wgsl?raw';
import pressPass from './press.wgsl?raw';
import rainPass from './rain.wgsl?raw';
import shore from './shore.wgsl?raw';
import sky from './sky.wgsl?raw';
import soil from './soil.wgsl?raw';
import sprig from './sprig.wgsl?raw';
import strokesPass from './strokes.wgsl?raw';

export type Shaders = ReturnType<typeof writeShaders>;

/** Tells the shaders all that is known about the place and the tier before they are compiled. */
export function writeShaders(
  { area, decks }: Survey,
  { samples, shadeSize, leaves, shadeLeaves, blades, tile, steps, sparse }: Quality,
  /** The radius of a limb too thin to leave a mark on each of the shadow maps. */
  twigs: readonly number[]
) {
  // Whether to take fewer samples of the picture, where hardly anyone could tell
  const isLight = steps.length > 0;
  const { width, points } = decks.find(({ kind }) => kind === 'foot')!;
  // It arches, and how far shows halfway along
  const [start, middle, end] = [0, (points.length - 1) / 2, points.length - 1].map((i) => points[i]!);
  const rise = middle![1] - (start![1] + end![1]) / 2;
  const vector = (values: number[]) =>
    `vec${values.length}f(${values.map((v) => v.toFixed(3)).join(', ')})`;
  const shared = [
    `const PARTS: u32 = ${PARTS.length}u;`,
    `const EVERYTHING: f32 = ${EVERYTHING}.0;`,
    `const RUNNING: f32 = ${RUNNING};`,
    `const RAINED: u32 = ${RAINED}u;`,
    `const STANDING: u32 = ${STANDING}u;`,
    `const CAR_HALF = ${vector([CAR_WIDTH / 2, CAR_LENGTH / 2])};`,
    `const AREA = ${vector([area.west, area.north, area.columns - 1, area.rows - 1])};`,
    `const DECK_A = ${vector(start!)};`,
    `const DECK_B = ${vector(end!)};`,
    `const DECK_RISE: f32 = ${rise.toFixed(3)};`,
    `const DECK_HALF: f32 = ${(width / 2).toFixed(3)};`,
    common,
  ].join('\n');
  const scene = [
    // Safari refuses a pipeline that sets an override its own shader never reads, so what is the
    // same for the whole scene is a constant
    `const CURRENT_SCALE: f32 = ${CURRENT_SCALE};`,
    `const MOSS_LAYERS: f32 = ${mossLayers(samples)};`,
    `const SHORE_SIDES: f32 = ${SHORE_SIDES};`,
    `const SAMPLES: u32 = ${samples}u;`,
    `const SHADE_SIZE: f32 = ${shadeSize}.0;`,
    `const LEAVES: u32 = ${leaves}u;`,
    `const BLADES: u32 = ${blades}u;`,
    `const TILE: u32 = ${tile}u;`,
    `const LAST_BLADE: f32 = ${LAST_BLADE};`,
    `const BLOCK: u32 = ${area.block}u;`,
    `const TWIGS = ${vector([0, ...twigs])};`,
    `const LEAFLET_RANK = array<u32, ${PINNAE}>(${LEAFLET_ORDER.map((_, pair) => `${LEAFLET_ORDER.indexOf(pair)}u`).join(', ')});`,
    `const PINNAE: u32 = ${PINNAE}u;`,
    `const LIMB_SIDES: u32 = ${LIMB_SIDES}u;`,
    `const SHADE_LEAVES: u32 = ${shadeLeaves}u;`,
    `const SHOOTS: u32 = ${SHOOTS}u;`,
    `const SHOOT_SIGHT: f32 = ${SHOOT_SIGHT};`,
    `const CLUMP: f32 = ${CLUMP};`,
    `const TWIG_SIGHT: f32 = ${twigSight(sparse).toFixed(1)};`,
    `const STEM_SIGHT: f32 = ${stemSight(sparse).toFixed(1)};`,
    `const STEM: f32 = ${STEM};`,
    `const BUSH_STEMS = vec2u(${BUSH_STEMS.map((girth) => `${girth}u`).join(', ')});`,
    `const LEAST_LEAF_DABS: f32 = ${LEAST_LEAF_DABS}.0;`,
    `const FAR_SHADE_SHARE: f32 = ${FAR_SHADE_SHARE};`,
    `const MASS_DABS: u32 = ${MASS_DABS}u;`,
    `const LEAST_MASS_DABS: u32 = ${LEAST_MASS_DABS}u;`,
    `const DAB_WAYS = array<vec3f, MASS_DABS>(${faceAround().map(vector).join(', ')});`,
  ].join('\n');
  const sprigFacts = [
    `const WIDTHS = ${WIDTHS}u;`,
    `const SPRIGS = ${SPRIGS}u;`,
    `const TUFTS = ${TUFTS}u;`,
  ].join('\n');
  return {
    scene: [
      shared,
      kindConstants,
      scene,
      sprigFacts,
      sprig,
      light,
      creek,
      foam,
      shore,
      land,
      plants,
      childParts,
      cars,
      soil,
      sky,
    ].join('\n'),
    mirror: [
      shared,
      `const STEPS = ${isLight ? 17 : 30};`,
      `const STRIDE = ${isLight ? 1.42 : 1.23};`,
      mirrorPass,
    ].join('\n'),
    nooks: [shared, nooksPass].join('\n'),
    strokes: [shared, strokesPass].join('\n'),
    glow,
    press: [shared, sprigFacts, sprig, pressPass].join('\n'),
    beams: [shared, beams].join('\n'),
    paint: [
      shared,
      // Samples along each side of a dab, and how much of the pencil shows through the dry paint
      `const DABS = ${isLight ? 2 : 3};`,
      `const PENCIL_LEFT = ${isLight ? '0.0' : '0.1'};`,
      // Half a step of the colors that it is kept in
      `const GRAIN: f32 = ${isLight ? '0.00049' : '0.0'};`,
      paintPass,
    ].join('\n'),
    rain: [
      shared,
      `const BURST_SIDE: u32 = ${BURST_SIDE}u;`,
      `const DROPS: u32 = ${DROPS}u;`,
      `const RING_SIGHT: f32 = ${RING_SIGHT}.0;`,
      `const RING_SIDE: u32 = ${RING_SIDE}u;`,
      `const RING_SQUARE: f32 = ${RING_SQUARE.toFixed(4)};`,
      rainPass,
    ].join('\n'),
    post,
    bounce,
  };
}
