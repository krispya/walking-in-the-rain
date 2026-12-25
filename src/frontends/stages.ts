import type { World } from 'koota';
import { paintingActions } from '../painting/actions.ts';
import { STAGES } from '../painting/config.ts';
import { walkActions } from '../walk/actions.ts';
import { PLACES } from '../walk/config.ts';

const places = Object.values(PLACES);

/**
 * The number keys go straight to a stage of the picture, from 1 for white paper. The ones after
 * those go to places along the walk.
 */
export function attachStages(world: World) {
  const controller = new AbortController();
  window.addEventListener(
    'keydown',
    ({ code, repeat }) => {
      const key = Number(/^Digit(\d)$/.exec(code)?.[1]) - 1;
      if (repeat || !(key >= 0)) return;
      if (key in STAGES) paintingActions(world).showStage(key);
      const place = places[key - STAGES.length];
      if (place !== undefined) walkActions(world).goTo(place);
    },
    { signal: controller.signal }
  );
  return () => controller.abort();
}
