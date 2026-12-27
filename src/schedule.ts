import { system } from 'koota';
import { stroll, watchControls } from './actor/systems.ts';
import { poseBody } from './body/systems.ts';
import {
  drawInBooms,
  extendBooms,
  followTargets,
  projectViews,
  shakeShots,
  tipShots,
  turnWithTargets,
  updateLenses,
} from './camera/systems.ts';
import { pressFootprints, washFootprints } from './footprints/systems.ts';
import { updatePainting } from './painting/systems.ts';
import { createColliders, updateDynamics } from './physics/systems.ts';
import { turnBody, updateGait, updateHead, updateLook, updateMovement } from './player/systems.ts';
import { updateWorldMatrices } from './spatial/systems.ts';
import { updateTime } from './time/systems.ts';
import { driveCars, keepOffCars, placeCars, sendCars } from './traffic/systems.ts';
import { clearGround, endWalk, trackWalk } from './walk/systems.ts';
import { updateSunshine } from './weather/systems.ts';

const steps = [
  updateTime,
  createColliders,
  watchControls,
  stroll,
  updateLook,
  sendCars,
  driveCars,
  placeCars,
  updateMovement,
  updateDynamics,
  keepOffCars,
  updatePainting,
  updateSunshine,
  trackWalk,
  endWalk,
  turnBody,
  updateGait,
  updateHead,
  poseBody,
  washFootprints,
  pressFootprints,
  followTargets,
  turnWithTargets,
  extendBooms,
  drawInBooms,
  clearGround,
  updateLenses,
  shakeShots,
  tipShots,
  projectViews,
  updateWorldMatrices,
];

// Takes the current time in milliseconds from any clock that only moves forward.
export const runSchedule = system((world, now: number) => {
  for (const step of steps) step(world, now);
});
