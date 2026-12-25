import { trait } from 'koota';

/** Milliseconds without a hand on the controls before the child walks on by itself. */
export const FIRST_IDLE_DELAY = 1_600;
export const IDLE_DELAY = 4_000;

/** The walk nobody is steering. Warmup eases it in and the rates turn the view. A world trait. */
export const Idle = trait({
  lastInput: -1,
  first: true,
  hasTilted: false,
  lastPitch: -1,
  warmup: 0,
  yawRate: 0,
  pitchRate: 0,
});
