import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { koota } from 'koota/vite';
import { defineConfig, type Plugin } from 'vite';
import { fetchEarly, STORE, type EarlyFile } from './src/stream/early.ts';

const assets = new URL('public/assets/', import.meta.url);

/** A mark for each file of public/assets, which changes when the file does. */
const markAssets = () =>
  Object.fromEntries(
    readdirSync(assets, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile() && !entry.name.startsWith('.'))
      .map(({ parentPath, name }) => {
        const file = `${parentPath}/${name}`;
        const mark = createHash('sha256').update(readFileSync(file)).digest('hex').slice(0, 8);
        return [file.slice(assets.pathname.length), mark];
      })
  );

/** In step with pickQuality. */
const HANDHELD = '(pointer: coarse) and (hover: none)';

/** Has the page ask for what the first picture is made of, before there is any script to ask for it. */
function askEarly(marks: Record<string, string>): Plugin {
  const files = [
    { path: 'place/place.json', priority: 'high' },
    { path: 'place/opening.bin', priority: 'low' },
    { path: 'child/child-light.bin', priority: 'low', media: HANDHELD },
    { path: 'child/child.bin', priority: 'low', media: `not all and ${HANDHELD}` },
  ] as const;
  return {
    name: 'ask-early',
    transformIndexHtml(_, { bundle }) {
      const built = Object.keys(bundle ?? {});
      const early = files.map(({ path, ...file }): EarlyFile => ({
        url: `./assets/${path}${marks[path] ? `?v=${marks[path]}` : ''}`,
        ...file,
      }));
      for (const file of built)
        if (file.endsWith('.wasm')) early.push({ url: `./${file}`, priority: 'low' });
      const upscaler = built.find((file) => /upscaler-[\w-]+\.js$/.test(file));
      return [
        {
          tag: 'script',
          children: `(${fetchEarly.toString()})(${JSON.stringify(STORE)}, ${JSON.stringify(early)});`,
          injectTo: 'head',
        },
        // Only a tier that draws below the size of the display has a use for it
        ...(upscaler
          ? [
              {
                tag: 'link',
                attrs: {
                  rel: 'modulepreload',
                  crossorigin: true,
                  media: HANDHELD,
                  href: `./${upscaler}`,
                },
                injectTo: 'head' as const,
              },
            ]
          : []),
      ];
    },
  };
}

export default defineConfig(({ command }) => {
  const marks = command === 'build' ? markAssets() : {};
  return {
    // Relative, for GitHub Pages serves it from a folder
    base: './',
    build: { chunkSizeWarningLimit: 600 },
    define: { __MARKS__: JSON.stringify(marks) },
    plugins: [koota(), askEarly(marks)],
  };
});
