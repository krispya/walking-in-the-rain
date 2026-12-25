import { trait } from 'koota';

/** The pieces a body bends between, in the order their matrices are kept. */
export const PARTS = [
  'trunk',
  'head',
  'leftArm',
  'rightArm',
  'leftForearm',
  'rightForearm',
  'leftThigh',
  'rightThigh',
  'leftShin',
  'rightShin',
  'leftBoot',
  'rightBoot',
] as const;
export type Part = (typeof PARTS)[number];
export const partIndex = (part: Part) => PARTS.indexOf(part);

/**
 * Where each part of the body is, as column-major matrices, and the soles of the feet, left first.
 * The body is animated by the pose, like a puppet: it holds each one for a moment before the next.
 */
export const Pose = trait(() => ({
  matrices: new Float32Array(PARTS.length * 16),
  /** Which pose is held, counted in poses since the beginning. */
  held: -1,
  soles: [
    [0, 0, 0],
    [0, 0, 0],
  ] as [number, number, number][],
}));
