import wasm from 'tumble.js/tumble.wasm?url';
import { paintingActions } from '../../painting/actions.ts';
import { Painting } from '../../painting/traits.ts';
import { createPhysics } from '../../physics/context.ts';
import { loadOpening, loadSurvey, loadWhole, type ReadAsset } from '../../place/load.ts';
import { createLine, readAsset, readFile, tidyAssets } from '../../stream/assets.ts';
import { createBreather, finish, workInSpells } from '../../stream/breather.ts';
import { walkActions } from '../../walk/actions.ts';
import { START } from '../../walk/config.ts';
import { Walk } from '../../walk/traits.ts';
import { fillWorld, openWorld } from '../../world.ts';
import { attachSound } from '../audio/attach.ts';
import { keepAwake } from '../awake.ts';
import { attachControls } from '../controls.ts';
import { showLoading } from '../loading.ts';
import { createPacer } from '../pace.ts';
import { isRestarted, restart, takeUpWalk } from '../restart.ts';
import { fillScreen } from '../screen.ts';
import { attachStages } from '../stages.ts';
import { holdStill } from '../still.ts';
import { createGovernor } from './governor.ts';
import { DeviceError, LOST } from './gpu.ts';
import { keepPlaying } from './hot.ts';
import { getStepCost, pickQuality } from './quality.ts';
import { createRenderer, destroyRenderer, type Sources } from './renderer.ts';
import { renderFrame } from './schedule.ts';
import { createStats } from './stats.ts';
import { FramePacer, ResolutionGovernor, WebGPURenderer } from './traits.ts';

const app = document.getElementById('app')!;
/** Where the walk was when the page had to load itself again. */
const from = takeUpWalk();

async function start() {
  const canvas = document.createElement('canvas');
  // Whatever was here goes, but for the spinner, which would start again if it was moved
  for (const old of app.querySelectorAll(':scope > :not(.loading)')) old.remove();
  app.prepend(canvas);
  // Before anything is sized by the canvas
  const leaveScreen = fillScreen();
  const letGo = holdStill();
  const loading = showLoading(app, 3);
  const { track } = loading;
  const params = new URLSearchParams(location.search);
  const quality = pickQuality();

  // Where the walk begins, the child and what holds them up. The rest is sent for when these are here.
  const survey = loadSurvey((name) => readAsset(`place/${name}`, { priority: 'high' }));
  const place = loadOpening((name) => readAsset(`place/${name}`), survey);
  const child = readAsset(`child/${quality.child}`);
  const engine = readFile(wasm);
  const line = createLine(Promise.all([place, child, engine]));
  const read: ReadAsset = (name) => line(`place/${name}`);
  const breathe = createBreather();
  const whole = loadWhole(read, place, breathe);
  const sources: Sources = { survey, place, whole, child, read, breathe };

  // The address can start the walk further along, as in ?at=585 for so many metres, where there is
  // nothing to stand on yet. So can a walk that goes on.
  const at = from?.along ?? params.get('at');
  const [renderer, physics, ground] = await Promise.all([
    track(createRenderer(canvas, sources, quality)),
    track(engine.then(createPhysics)),
    track(at === null ? place : whole),
  ]);
  const world = openWorld(physics, ground);
  if (at !== null) {
    finish(fillWorld(world, await whole));
    walkActions(world).goTo(Number(at));
  }
  loading.remove();

  // It can start the picture further along too, as in ?stage=3
  paintingActions(world).showStage(Number(params.get('stage') ?? 1) - 1);
  if (from) paintingActions(world).goTo(from.walked);
  const frame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  const filled = whole.then((place) => {
    if (at === null) return workInSpells(fillWorld(world, place), frame);
  });
  void Promise.all([renderer.grown, filled]).then(
    () => tidyAssets(wasm),
    (error: unknown) => {
      // Losing the device on purpose has it all begin again
      if (error instanceof DeviceError) renderer.gpu.device.destroy();
      else console.error('The picture stays as it is.', error);
    }
  );

  world.add(WebGPURenderer(renderer), FramePacer(createPacer()));
  const { steps, step } = renderer.quality;
  if (steps.length > 1) {
    // Trees on their way in keep the GPU busy with what is not the picture. On a first visit that
    // is for longer than any count of frames, so nothing is judged until they are all here.
    const governor = createGovernor(steps.map(getStepCost), step, Infinity);
    world.add(ResolutionGovernor(governor));
    void renderer.grown.then(
      () => governor.rest(120),
      () => {}
    );
  }

  const sound = attachSound(world, app);
  const awake = keepAwake();
  /** What a first tap starts: both are only allowed to begin inside one. */
  const engage = () => {
    sound.engage();
    awake.renew();
  };
  const live = {
    world,
    renderer,
    sources,
    sound,
    engage,
    /** Set when a frame throws during development, until the next save. */
    halted: false,
    detachControls: attachControls(world, canvas, engage),
    detachStages: attachStages(world),
  };

  // Frame times on screen, for a phone. Nothing is drawn over the view without asking.
  const stats = params.has('stats') ? createStats(world) : undefined;

  function drawNext(now: number) {
    const began = performance.now();
    try {
      if (!live.halted) renderFrame(world, now);
    } catch (error) {
      if (error instanceof DeviceError) return renderer.gpu.device.destroy();
      if (!import.meta.hot) throw error;
      // A broken system should report once and resume on the next save.
      console.error(error);
      live.halted = true;
    }
    stats?.(now, performance.now() - began);
    frameId = requestAnimationFrame(drawNext);
  }
  let frameId = requestAnimationFrame(drawNext);

  void renderer.gpu.device.lost.then(async () => {
    cancelAnimationFrame(frameId);
    const { along } = world.get(Walk)!;
    const { walked } = world.get(Painting)!;
    // Hardly begun, it had better begin again: that is there much sooner than the middle of it
    if (await restart(along > START + 5 ? { along, walked } : undefined)) return;
    live.detachControls();
    live.detachStages();
    live.sound.detach();
    awake.release();
    leaveScreen();
    letGo();
    destroyRenderer(renderer);
    world.destroy();
    showError(new Error(LOST));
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

/** Has another go if it is the device that failed, or if this was one and it went no better. */
async function fail(error: Error) {
  if ((error instanceof DeviceError || isRestarted()) && (await restart(from))) return;
  showError(error);
}

if (import.meta.hot) {
  import.meta.hot.accept();
  void keepPlaying(import.meta.hot, start).catch(fail);
} else {
  void start().catch(fail);
}
