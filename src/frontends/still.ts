/** More than this and somebody has zoomed in, whatever the rounding. */
const ZOOMED = 1.02;

/**
 * Keeps the page still under fingers that are walking: no pinch, double tap or trackpad zooms it. An
 * iPhone takes no notice of a page that says it is not to be zoomed, so `touch-action` in styles.css has
 * most of this in hand from before any script comes, and this is for what that leaves. A page that is
 * zoomed in all the same, as one may be that was before a reload, can still be pinched back out.
 */
export function holdStill(root: HTMLElement = document.documentElement) {
  const view = window.visualViewport;
  const isZoomed = () => (view?.scale ?? 1) > ZOOMED;
  const refuse = (event: Event) => {
    if (!isZoomed()) event.preventDefault();
  };
  // The browser's own keys for it are never pressed by accident
  const refusePinch = (event: WheelEvent) => {
    if (event.ctrlKey) refuse(event);
  };
  const letGo = () => root.classList.toggle('zoomed', isZoomed());

  const controller = new AbortController();
  const { signal } = controller;
  const options = { signal, passive: false };
  // Only Safari has these two
  document.addEventListener('gesturestart', refuse, options);
  document.addEventListener('gesturechange', refuse, options);
  document.addEventListener('dblclick', refuse, options);
  window.addEventListener('wheel', refusePinch, options);
  view?.addEventListener('resize', letGo, { signal });
  letGo();
  return () => {
    controller.abort();
    root.classList.remove('zoomed');
  };
}
