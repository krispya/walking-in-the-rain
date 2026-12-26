import type { World } from 'koota';
import { Place } from '../../place/traits.ts';
import { createGround } from './ground.ts';
import { createAudioRig } from './rig.ts';
import { createSoundButton, createSwitch } from './switch.ts';
import { Audio } from './traits.ts';

/** How long the sound takes to die away before it is put to rest, in milliseconds. */
const DYING = 500;

/**
 * Gets the sound ready to start, with a button for it in the corner of `parent`. A browser only lets it on
 * a click or a tap, so engage has to be called from inside one. The button and M turn it on and off, and
 * it rests while it is off or the page is out of sight.
 */
export function attachSound(world: World, parent: HTMLElement) {
  const controller = new AbortController();
  const { signal } = controller;
  const wanted = createSwitch();
  const button = createSoundButton(press, signal);
  let dying: ReturnType<typeof setTimeout> | undefined;

  const isHeard = () => wanted.isOn && world.get(Audio)?.context.state === 'running';
  const show = () => button.show(isHeard());

  /** Does as the switch says. */
  function follow() {
    clearTimeout(dying);
    if (wanted.isOn && !world.has(Audio)) {
      const rig = createAudioRig();
      rig.ground = createGround(world.get(Place)!);
      rig.context.addEventListener('statechange', show);
      world.add(Audio(rig));
    }
    const rig = world.get(Audio);
    if (rig) {
      const { context } = rig;
      rig.isMuted = !wanted.isOn;
      if (document.hidden) void context.suspend();
      else if (wanted.isOn) void context.resume();
      else dying = setTimeout(() => void context.suspend(), DYING);
    }
    show();
  }

  function engage() {
    wanted.touch();
    follow();
  }

  function press() {
    wanted.press(isHeard());
    follow();
  }

  function type({ code, repeat, metaKey, ctrlKey, altKey }: KeyboardEvent) {
    if (code === 'KeyM' && !repeat && !metaKey && !ctrlKey && !altKey) press();
  }

  window.addEventListener('keydown', type, { signal });
  document.addEventListener('visibilitychange', follow, { signal });
  show();
  parent.append(button.element);
  return {
    engage,
    detach() {
      controller.abort();
      clearTimeout(dying);
      void world.get(Audio)?.context.close();
    },
  };
}
