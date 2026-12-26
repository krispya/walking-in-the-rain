import { fetchKept, tidy } from './cache.ts';

/** How many times to ask for what nothing can start without, before saying that something is wrong. */
const TRIES = 5;
/** Milliseconds to wait before asking again. It doubles each time, up to the longest. */
const PATIENCE = 500;
const LONGEST_WAIT = 30_000;

/** Where a file of public/assets is, with a mark that changes when the file does. */
export function assetUrl(path: string) {
  // There are none while developing, when a file may change at any time
  const mark = __MARKS__[path];
  return `assets/${path}${mark ? `?v=${mark}` : ''}`;
}

/** Waits a while, or until the browser says that the line is back. */
const rest = (ms: number) =>
  new Promise<void>((resolve) => {
    const done = () => {
      clearTimeout(timer);
      removeEventListener('online', done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    addEventListener('online', done);
  });

/** Reads a file whole. A phone out walking loses its signal now and then, so it is asked for again. */
export async function readFile(
  url: string,
  { priority = 'auto' as RequestPriority, tries = TRIES } = {}
) {
  for (let tried = 1; ; tried++) {
    try {
      const response = await fetchKept(url, priority);
      if (response.ok) return await response.arrayBuffer();
      throw new Error(`${url} did not load: ${response.status}`);
    } catch (error) {
      if (tried === tries) throw error;
      await rest(Math.min(LONGEST_WAIT, PATIENCE * 2 ** tried));
    }
  }
}

/** Reads a file of public/assets. */
export const readAsset = (path: string, options?: Parameters<typeof readFile>[1]) =>
  readFile(assetUrl(path), options);

/** Lets go of the files of earlier versions. The engine is not one of public/assets, and is named here. */
export const tidyAssets = (...others: string[]) =>
  tidy([...Object.keys(__MARKS__).map(assetUrl), ...others]);

/**
 * Reads files of public/assets in the order they are asked for, a few at a time, so that what is wanted
 * soonest has the line to itself. None is sent for before what is under way is here, and none is ever
 * given up on: whoever waits for these has something to do meanwhile.
 */
export function createLine(underWay: Promise<unknown>, lanes = 3) {
  const waiting: (() => Promise<void>)[] = [];
  let free = 0;
  const next = () => {
    while (free && waiting.length) {
      free--;
      void waiting.shift()!().then(() => {
        free++;
        next();
      });
    }
  };
  void underWay.then(() => {
    free = lanes;
    next();
  });
  return (path: string) =>
    new Promise<ArrayBuffer>((resolve, reject) => {
      waiting.push(() => readAsset(path, { tries: Infinity }).then(resolve, reject));
      next();
    });
}
