/**
 * Whether there ought to be sound. There is none until somebody touches the picture. Once it has been
 * turned off by hand only the same hand turns it on, however often the picture is touched after that.
 */
export function createSwitch() {
  let isOn = false;
  let isRefused = false;
  return {
    get isOn() {
      return isOn;
    },
    /** The picture was touched. */
    touch() {
      if (!isRefused) isOn = true;
    },
    /** The button was pressed. A browser can keep sound back that is on, and then it is asked for again. */
    press(isHeard: boolean) {
      isOn = !isHeard;
      isRefused = isHeard;
    },
  };
}

/** How long the button stands out with nobody near it, in milliseconds. */
const STAY = 4000;
/** How far off it a thumb may be by the time it lifts, in CSS pixels. */
const SLIP = 24;

/**
 * A small loudspeaker in the corner, crossed out while there is nothing to hear. It grows fainter
 * when it is left alone, and stands out again with a touch, a move of the mouse or a change in what it shows.
 */
export function createSoundButton(onPress: () => void, signal: AbortSignal) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'sound';
  button.title = 'Sound (M)';
  button.setAttribute('aria-label', 'Sound');
  button.setAttribute('aria-keyshortcuts', 'M');
  button.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" aria-hidden="true"
    stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
    <path d="M4 9.5v5h3.2l4.3 3.6V5.9L7.2 9.5z"/>
    <path class="waves" d="M15 9.4a3.7 3.7 0 0 1 0 5.2M17.6 6.8a7.4 7.4 0 0 1 0 10.4"/>
    <path class="cross" d="m15.4 9.8 4.4 4.4m0-4.4-4.4 4.4"/>
  </svg>`;
  // A phone makes no click of a tap while another finger is on the screen, and there is a thumb on the
  // stick for as long as somebody walks. So a finger presses it by lifting.
  button.addEventListener('touchend', (event) => {
    // Or a click comes after it that presses it back
    event.preventDefault();
    const { clientX: x, clientY: y } = event.changedTouches[0]!;
    const { left, right, top, bottom } = button.getBoundingClientRect();
    if (x > left - SLIP && x < right + SLIP && y > top - SLIP && y < bottom + SLIP) onPress();
  });
  button.addEventListener('click', ({ detail }) => {
    onPress();
    // After a click the keys are for walking again. Whoever got here with them stays.
    if (detail > 0) button.blur();
  });

  let fading: ReturnType<typeof setTimeout> | undefined;
  function standOut() {
    clearTimeout(fading);
    button.classList.remove('faint');
    fading = setTimeout(() => button.classList.add('faint'), STAY);
  }
  // A mouse that turns the view cannot get to it, and a thumb on the stick is after something else
  const move = ({ pointerType }: PointerEvent) => {
    if (pointerType === 'mouse' && !document.pointerLockElement) standOut();
  };
  window.addEventListener('pointerdown', standOut, { signal });
  window.addEventListener('pointermove', move, { signal });
  signal.addEventListener('abort', () => {
    clearTimeout(fading);
    button.remove();
  });

  return {
    element: button,
    show(isHeard: boolean) {
      const pressed = String(isHeard);
      if (button.getAttribute('aria-pressed') === pressed) return;
      button.setAttribute('aria-pressed', pressed);
      standOut();
    },
  };
}
