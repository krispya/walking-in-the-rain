import wasm from 'tumble.js/tumble.wasm?url';
import { paintingActions } from '../../painting/actions.ts';
import { createPhysics } from '../../physics/context.ts';
import { loadPlace, loadSurvey } from '../../place/load.ts';
import { walkActions } from '../../walk/actions.ts';
import { createWorld } from '../../world.ts';
import { attachSound } from '../audio/attach.ts';
import { attachControls } from '../controls.ts';
import { showLoading } from '../loading.ts';
import { createPacer } from '../pace.ts';
import { attachStages } from '../stages.ts';
import '../styles.css';
import { createGovernor } from './governor.ts';
import { keepPlaying } from './hot.ts';
import { readPlaceFile } from './maps.ts';
import { getStepCost } from './quality.ts';
import { createRenderer, destroyRenderer } from './renderer.ts';
import { renderFrame } from './schedule.ts';
import { createStats } from './stats.ts';
import { FramePacer, ResolutionGovernor, WebGPURenderer } from './traits.ts';

const app = document.getElementById('app')!;

async function start() {
  const canvas = document.createElement('canvas');
  app.replaceChildren(canvas);
  const loading = showLoading(app, 3);
  const { track } = loading;
  const surveyed = loadSurvey(readPlaceFile);
  const placed = loadPlace(readPlaceFile, surveyed);
  const [renderer, physics, place] = await Promise.all([
    track(createRenderer(canvas, surveyed, placed)),
    track(createPhysics(wasm)),
    track(placed),
  ]);
  const world = createWorld(physics, place);
  loading.remove();

  // The address can start the picture further along, as in ?stage=3, and the walk too, as in
  // ?at=535 for so many metres.
  const params = new URLSearchParams(location.search);
  const { showStage, wait, begin } = paintingActions(world);
  showStage(Number(params.get('stage') ?? 1) - 1);
  // The trees are still on their way. The child walks on white paper until they are here.
  wait();
  void renderer.grown.then(begin);
  if (params.has('at')) walkActions(world).goTo(Number(params.get('at')));

  world.add(WebGPURenderer(renderer), FramePacer(createPacer()));
  const { steps, step } = renderer.quality;
  if (steps.length > 1)
    world.add(ResolutionGovernor(createGovernor(steps.map(getStepCost), step, 120)));

  const sound = attachSound(world);
  const live = {
    world,
    renderer,
    sound,
    /** Set when a frame throws during development, until the next save. */
    halted: false,
    detachControls: attachControls(world, canvas, sound.engage),
    detachStages: attachStages(world),
  };

  // Frame times on screen, for a phone. Nothing is drawn over the view without asking.
  const stats = params.has('stats') ? createStats(world) : undefined;

  function frame(now: number) {
    const began = performance.now();
    try {
      if (!live.halted) renderFrame(world, now);
    } catch (error) {
      if (!import.meta.hot) throw error;
      // A broken system should report once and resume on the next save.
      console.error(error);
      live.halted = true;
    }
    stats?.(now, performance.now() - began);
    frameId = requestAnimationFrame(frame);
  }
  let frameId = requestAnimationFrame(frame);

  void renderer.gpu.device.lost.then(() => {
    cancelAnimationFrame(frameId);
    live.detachControls();
    live.detachStages();
    live.sound.detach();
    destroyRenderer(renderer);
    world.destroy();
    showError(new Error('The graphics device was lost. Reload to try again.'));
  });
  return live;
}

export type App = Awaited<ReturnType<typeof start>>;

// With nothing to draw with, say why in place of the view
function showError(error: Error) {
  console.error(error);
  const message = document.createElement('p');
  message.textContent = error.message;
  app.replaceChildren(message);
}

if (import.meta.hot) {
  import.meta.hot.accept();
  void keepPlaying(import.meta.hot, start).catch(showError);
} else {
  void start().catch(showError);
}
