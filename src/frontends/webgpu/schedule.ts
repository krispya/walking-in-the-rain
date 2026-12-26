import { system } from 'koota';
import { playFootsteps, updateListener, updateRain, updateScape } from '../audio/systems.ts';
import {
  governResolution,
  holdPainting,
  markPainted,
  renderWorld,
  resizeViewport,
  runApp,
} from './systems.ts';

const steps = [
  // The step decides the size of the drawing buffer, so it is chosen before the resize.
  // It is chosen from the browser's own frame times. The app is run on evened ones.
  governResolution,
  resizeViewport,
  holdPainting,
  runApp,
  markPainted,
  updateListener,
  updateRain,
  updateScape,
  playFootsteps,
  renderWorld,
];

/** One frame on screen. Takes the time the browser gives the frame. */
export const renderFrame = system((world, now: number) => {
  for (const step of steps) step(world, now);
});
