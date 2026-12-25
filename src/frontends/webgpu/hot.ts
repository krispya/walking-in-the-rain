import { Place } from '../../place/traits.ts';
import { attachControls } from '../controls.ts';
import type { App } from './main.ts';
import { createRenderer, destroyRenderer, type RendererContext } from './renderer.ts';
import { createTargets } from './targets.ts';

type ViteHotContext = NonNullable<ImportMeta['hot']>;

// Koota's Vite plugin swaps systems, actions and traits in place. The rest reaches the entry
// module, where Vite re-evaluates the importers of an edit. Compare the actual exports so a
// change to the controls doesn't rebuild a single GPU pipeline.
const code = {
  createRenderer,
  attachControls,
};

type Live = {
  app: App;
  code: typeof code;
};

async function replaceRenderer(live: Live) {
  const current = live.app.renderer;
  const { canvas, device } = current.gpu;
  // Pipeline creation reports WGSL errors asynchronously. Keep drawing with
  // the old bindings until the complete replacement has passed validation.
  device.pushErrorScope('validation');
  let next: RendererContext | undefined;
  try {
    const place = live.app.world.get(Place)!;
    next = await createRenderer(canvas, place, place, current.gpu, current.quality);
    await next.grown;
    next.step = current.step;
    if (current.targets)
      next.targets = createTargets(next, current.targets.width, current.targets.height);
  } catch (error) {
    await device.popErrorScope();
    if (next) destroyRenderer(next);
    throw error;
  }
  const error = await device.popErrorScope();
  if (error) {
    destroyRenderer(next);
    throw new Error(error.message);
  }

  destroyRenderer(current);
  Object.assign(current, next);
}

async function update(live: Live) {
  const { app, code: previous } = live;
  try {
    if (createRenderer !== previous.createRenderer) await replaceRenderer(live);
    if (attachControls !== previous.attachControls) {
      app.detachControls(true);
      app.detachControls = attachControls(app.world, app.renderer.gpu.canvas, app.sound.engage);
    }
    live.code = code;
    app.halted = false;
  } catch (error) {
    console.error('Could not apply update. Fix the edit and save again.', error);
  }
  return live;
}

/** Preserve the running world across hot updates and validate replacement GPU pipelines. */
export async function keepPlaying(hot: ViteHotContext, start: () => Promise<App>) {
  const data = hot.data as { running?: Promise<Live> };
  const running = data.running ? data.running.then(update) : start().then((app) => ({ app, code }));
  data.running = running;
  const refresh = () => {
    void running.then(({ app }) => {
      app.halted = false;
    });
  };
  window.addEventListener('koota:afterUpdate', refresh);
  hot.dispose(() => window.removeEventListener('koota:afterUpdate', refresh));
  try {
    await running;
  } catch (error) {
    if (data.running === running) delete data.running;
    throw error;
  }
}
