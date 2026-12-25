/**
 * Keeps the screen on while the page is in sight, for the walk goes on with no hand on the
 * phone. A browser drops the lock whenever the page is hidden, so it is asked for again each
 * time the page comes back, and `renew` asks from inside a tap for a browser that wants one.
 */
export function keepAwake() {
  let lock: WakeLockSentinel | undefined;
  let asking = false;
  let stopped = false;

  async function renew() {
    if (stopped || asking || document.hidden || !('wakeLock' in navigator)) return;
    if (lock && !lock.released) return;
    asking = true;
    try {
      lock = await navigator.wakeLock.request('screen');
      if (stopped) void lock.release();
    } catch {
      // A phone that is saving power says no, and the screen sleeps as it always did
    } finally {
      asking = false;
    }
  }

  const controller = new AbortController();
  document.addEventListener('visibilitychange', () => void renew(), { signal: controller.signal });
  void renew();
  return {
    renew: () => void renew(),
    release() {
      stopped = true;
      controller.abort();
      void lock?.release();
    },
  };
}
