import { koota } from 'koota/vite';
import { defineConfig } from 'vite';

export default defineConfig({
  // Relative, for GitHub Pages serves it from a folder
  base: './',
  build: { chunkSizeWarningLimit: 600 },
  plugins: [koota()],
});
