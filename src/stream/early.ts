/** The name of the store. Changing it leaves everything kept under the old one behind. */
export const STORE = 'stream-1';

export type Early = { answer: Promise<Response>; stop: AbortController };

declare global {
  /** What the page asked for before there was any code, by its address: kept from before, or on its way. */
  // oxlint-disable-next-line no-var
  var early: Map<string, Promise<{ kept?: Response; sent?: Early }>> | undefined;
}

export type EarlyFile = {
  url: string;
  /** Only for a device that this holds for. */
  media?: string;
  priority: RequestPriority;
};

/**
 * Asks for the files of the first picture. vite.config.ts writes this into index.html as it stands, where
 * it runs long before the script is here, so it can use nothing from outside of itself.
 */
export function fetchEarly(name: string, files: EarlyFile[]) {
  const store =
    'caches' in globalThis ? caches.open(name).catch(() => undefined) : Promise.resolve(undefined);
  const ask = async ({ url, priority }: EarlyFile) => {
    const kept =
      url.includes('?v=') || url.endsWith('.wasm') ? await (await store)?.match(url) : undefined;
    if (kept) return { kept };
    const stop = new AbortController();
    const answer = fetch(url, { priority, signal: stop.signal });
    // Whoever takes it over sees to it that it failed
    answer.catch(() => {});
    return { sent: { answer, stop } };
  };
  globalThis.early = new Map(
    files
      .filter(({ media }) => !media || matchMedia(media).matches)
      .map((file) => [new URL(file.url, document.baseURI).href, ask(file).catch(() => ({}))])
  );
}
