import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

// Builds a single self-contained index.html (JS and CSS inlined).
export default defineConfig({
  base: './',
  plugins: [viteSingleFile()],
});
