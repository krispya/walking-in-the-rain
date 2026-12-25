/**
 * The least and the most that Safari keeps of an iPhone's screen above a page, in CSS pixels. It is
 * the status bar, which is as tall as the notch or the island in it, and no page is told which.
 */
const ABOVE = [44, 66] as const;
/** Bars that take more of the screen than this share are something else, such as a keyboard. */
const MOST = 0.3;

/**
 * How tall to make the page so that it covers the whole of a screen, and how far down to scroll
 * it, given the size the browser laid it out at and how tall the screen is. Nothing when the page
 * has the screen already, or lies on its side, where nothing is known of where the bars are.
 */
export function getScreenFill(width: number, height: number, screen: number) {
  const [least, most] = ABOVE;
  const hidden = screen - height;
  if (height <= width || hidden < least || hidden > MOST * screen) return undefined;
  // Scrolled by the tallest status bar there is, the top of the page is under any of them. The
  // little more on its height is what a shorter one leaves bare at the bottom.
  return { height: screen + most - least, scroll: most };
}

/** Safari itself on an iPhone, in a tab: not another browser, and not a page kept on the home screen. */
function isPhoneSafari() {
  const agent = navigator.userAgent;
  const { standalone } = navigator as Navigator & { standalone?: boolean };
  return (
    /iPhone/.test(agent) &&
    /Version\/\d+.* Safari\//.test(agent) &&
    !/CriOS|FxiOS|EdgiOS|OPiOS|GSA\//.test(agent) &&
    !standalone
  );
}

/**
 * Lets the picture fill the screen of an iPhone. Safari lays a page out between its status bar
 * and its toolbar, and paints both in the page's background. What it does draw under them is any
 * of the page that has scrolled out of sight. So the page is made as tall as the screen and
 * scrolled until its top is under the status bar, and kept there. Returns what undoes it.
 */
export function fillScreen(root: HTMLElement = document.documentElement) {
  if (!isPhoneSafari()) return () => {};

  function fit() {
    const fill = getScreenFill(window.innerWidth, window.innerHeight, window.outerHeight);
    root.classList.toggle('fills-screen', !!fill);
    root.style.setProperty('--screen', fill ? `${fill.height}px` : null);
    const scroll = fill?.scroll ?? 0;
    // A tap on the status bar scrolls a page to its top, and this puts it back
    if (Math.abs(window.scrollY - scroll) > 0.5) window.scrollTo(0, scroll);
  }

  const controller = new AbortController();
  const options = { signal: controller.signal };
  window.addEventListener('resize', fit, options);
  window.addEventListener('scroll', fit, options);
  window.addEventListener('pageshow', fit, options);
  window.visualViewport?.addEventListener('resize', fit, options);
  fit();
  return () => {
    controller.abort();
    root.classList.remove('fills-screen');
    root.style.removeProperty('--screen');
  };
}
