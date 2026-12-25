import type { World } from 'koota';
import { Place } from '../../place/traits.ts';
import { createGround } from './ground.ts';
import { createAudioRig } from './rig.ts';
import { Audio } from './traits.ts';

/**
 * Gets the sound ready to start. A browser only lets it on a click, a tap or a key, so engage has to
 * be called from inside one. M turns it off and on again, and it rests while the page is out of sight.
 */
export function attachSound(world: World) {
  function engage() {
    if (!world.has(Audio)) {
      const rig = createAudioRig();
      rig.ground = createGround(world.get(Place)!);
      world.add(Audio(rig));
    }
    if (!document.hidden) void world.get(Audio)!.context.resume();
  }

  function press({ code, repeat }: KeyboardEvent) {
    // The browser does not count this one as a gesture
    if (code === 'Escape') return;
    engage();
    if (code !== 'KeyM' || repeat) return;
    const rig = world.get(Audio)!;
    rig.isMuted = !rig.isMuted;
  }

  function rest() {
    const context = world.get(Audio)?.context;
    if (context) void (document.hidden ? context.suspend() : context.resume());
  }

  const controller = new AbortController();
  const { signal } = controller;
  window.addEventListener('keydown', press, { signal });
  document.addEventListener('visibilitychange', rest, { signal });
  return {
    engage,
    detach() {
      controller.abort();
      void world.get(Audio)?.context.close();
    },
  };
}
