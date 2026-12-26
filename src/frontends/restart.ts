// Once Safari has lost the graphics process, as it does on a phone short of memory, a page never gets
// another device out of it. Only a new page does. So the page loads itself again, and the walk goes on
// from where it was.
const STORE = 'restart';

/** How many times in a row, each within so many milliseconds of the one before, until it says so instead. */
const MOST = 3;
const IN_A_ROW = 60_000;
/** Milliseconds to leave the phone in peace before the first of them. It doubles each time. */
const PAUSE = 400;

/** How many metres along the walk the child was, and how many the picture had been painted for. */
export type Whereabouts = { along: number; walked: number };
type Restart = { count: number; time: number; from?: Whereabouts };

function read(): Restart | undefined {
  try {
    const restart = JSON.parse(sessionStorage.getItem(STORE) ?? 'null') as Restart | null;
    if (restart && Date.now() - restart.time < IN_A_ROW) return restart;
  } catch {
    // No store in this browser, and so no restart either
  }
  return undefined;
}

/** Whether the page has only just loaded itself again. */
export const isRestarted = () => !!read();

/** Where the walk goes on from, if it does. Told once, for whoever reloads the page wants a new walk. */
export function takeUpWalk() {
  const restart = read();
  if (!restart?.from) return undefined;
  const { from, ...rest } = restart;
  sessionStorage.setItem(STORE, JSON.stringify(rest));
  return from;
}

/** Waits a moment, and for as long after it as the page is out of sight. A page that was left waits for good. */
async function pause(ms: number) {
  await new Promise((resolve) => setTimeout(resolve, ms));
  if (document.visibilityState === 'visible') return;
  await new Promise<void>((resolve) => {
    const see = () => {
      if (document.visibilityState !== 'visible') return;
      document.removeEventListener('visibilitychange', see);
      resolve();
    };
    document.addEventListener('visibilitychange', see);
  });
}

/** Loads the page again. Returns false when that has not helped, or there is no way to keep count. */
export async function restart(from?: Whereabouts) {
  const count = (read()?.count ?? 0) + 1;
  try {
    if (count > MOST) {
      sessionStorage.removeItem(STORE);
      return false;
    }
    await pause(PAUSE * 2 ** (count - 1));
    sessionStorage.setItem(STORE, JSON.stringify({ count, time: Date.now(), from }));
  } catch {
    return false;
  }
  location.reload();
  return true;
}
