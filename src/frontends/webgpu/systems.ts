import { system } from 'koota';
import { Viewport } from '../../camera/traits.ts';
import { paintingActions } from '../../painting/actions.ts';
import { Painting } from '../../painting/traits.ts';
import { IsPlayer } from '../../player/traits.ts';
import { runSchedule } from '../../schedule.ts';
import { Transform } from '../../spatial/traits.ts';
import { getPixelRatio } from './quality.ts';
import { drawFrame } from './renderer.ts';
import { FramePacer, ResolutionGovernor, WebGPURenderer } from './traits.ts';

/** How long a new size has to hold still, in milliseconds, before everything is made again to fit it. */
const SETTLE = 160;
/** Frames after that which the governor does not judge. Making it all again is not the frame rate. */
const REMADE = 45;

/**
 * Keeps the drawing buffer at the size of the canvas on screen, and tells the camera. While a window is
 * dragged or a phone turns over, the browser stretches the buffer there is.
 */
export const resizeViewport = system((world, now: number) => {
  const renderer = world.get(WebGPURenderer)!;
  const { gpu, quality, sizing, targets } = renderer;
  const { canvas } = gpu;
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  if (width === 0 || height === 0) return;

  const viewport = world.get(Viewport)!;
  if (viewport.width !== width || viewport.height !== height) world.set(Viewport, { width, height });

  const ratio = getPixelRatio(quality, width, height, window.devicePixelRatio);
  const wide = Math.max(1, Math.round(width * ratio));
  const high = Math.max(1, Math.round(height * ratio));
  if (sizing.width !== wide || sizing.height !== high)
    Object.assign(sizing, { width: wide, height: high, since: now });
  if (canvas.width === wide && canvas.height === high) return;
  if (targets && now - sizing.since < SETTLE) return;
  canvas.width = wide;
  canvas.height = high;
  const governor = world.get(ResolutionGovernor);
  if (governor && !governor.isResting) governor.rest(REMADE);
});

/** Draws fewer pixels when frames run late, on a tier that upscales. Takes the frame's time. */
export const governResolution = system((world, now: number) => {
  const governor = world.get(ResolutionGovernor);
  if (governor) world.get(WebGPURenderer)!.step = governor.frame(now);
});

/** How much color there is by the time it has reached the top of the screen. */
const PAINTED = 0.7;

/** Tells the page when there is color behind what lies over the picture, for that to show up on it. */
export const markPainted = system((world) => {
  const page = world.get(WebGPURenderer)!.gpu.canvas.parentElement;
  page?.classList.toggle('painted', world.get(Painting)!.color > PAINTED);
});

/** Lets the picture go no further than there is something to paint, while the rest is on its way. */
export const holdPainting = system((world) => {
  const [x, , z] = world.queryFirst(IsPlayer)!.get(Transform)!.position;
  const until = world.get(WebGPURenderer)!.paintable(x, z);
  if (until !== world.get(Painting)!.until) paintingActions(world).hold(until);
});

/**
 * Runs the app on the display's even beat. The frame's own time says when the browser got round
 * to it, and stepping by that makes steady motion uneven on screen.
 */
export const runApp = system((world, now: number) => {
  runSchedule(world, world.get(FramePacer)!.frame(now));
});

/** Draws the frame, and tells the governor how long the GPU worked on it. */
export const renderWorld = system((world) => {
  const renderer = world.get(WebGPURenderer)!;
  drawFrame(renderer, world);
  const governor = world.get(ResolutionGovernor);
  if (!governor) return;
  const submitted = performance.now();
  void renderer.gpu.device.queue.onSubmittedWorkDone().then(() => {
    const done = performance.now();
    // A frame queued behind the one before it only started once that one finished. How long
    // it waited in that queue is the half of the frame rate that the frame times do not show.
    governor.work(done - Math.max(submitted, finished), done - submitted);
    finished = done;
  });
});

/** When the GPU last finished a frame. */
let finished = 0;
