/** How long a piece of work may go on for, in milliseconds, before a frame gets a turn. */
const SPELL = 4;

/** Lets a frame be drawn in the middle of a long piece of work, whenever it is called often enough. */
export type Breathe = () => Promise<void>;

/** For whoever has no frames to draw. */
export const holdBreath: Breathe = () => Promise.resolve();

/**
 * One for all the work that goes on at a time: it shares the spell, and whoever is waiting when a frame
 * has had its turn goes on together. It goes by messages, for timers all but stop in a tab that is out
 * of sight.
 */
export function createBreather(): Breathe {
  const { port1, port2 } = new MessageChannel();
  let began = performance.now();
  let turn: Promise<void> | undefined;
  return () => {
    if (!turn && performance.now() - began < SPELL) return Promise.resolve();
    turn ??= new Promise((resolve) => {
      port1.onmessage = () => {
        // Nobody to listen for keeps nothing running
        port1.onmessage = null;
        turn = undefined;
        began = performance.now();
        resolve();
      };
      port2.postMessage(0);
    });
    return turn;
  };
}

/** A long piece of work that can be put down at every yield. */
export type Spells<T> = Generator<void, T, void>;

/** Does it with a pause at every yield. */
export async function workInSpells<T>(work: Spells<T>, pause: Breathe) {
  let step = work.next();
  while (!step.done) {
    await pause();
    step = work.next();
  }
  return step.value;
}

/** Does all of it at once. */
export function finish<T>(work: Spells<T>) {
  let step = work.next();
  while (!step.done) step = work.next();
  return step.value;
}
