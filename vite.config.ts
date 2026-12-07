import { defineConfig, type Plugin } from 'vite';
import vue from '@vitejs/plugin-vue';
import { viteSingleFile } from 'vite-plugin-singlefile';

// Strict CSP for the built file only (the dev server needs its own scripts and websocket).
// connect-src 'none' makes the browser itself block any network call from the standalone page.
const CSP =
  "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; " +
  "img-src data: blob:; font-src 'none'; connect-src 'none'; base-uri 'none'; form-action 'none'";

function buildCsp(): Plugin {
  return {
    name: 'insight-build-csp',
    apply: 'build',
    transformIndexHtml(html) {
      return html.replace(
        '<meta charset="UTF-8" />',
        `<meta charset="UTF-8" />\n    <meta http-equiv="Content-Security-Policy" content="${CSP}" />`,
      );
    },
  };
}

// Single self-contained dist/index.html that runs from file:// (CLAUDE.md rule 4).
export default defineConfig({
  base: './',
  plugins: [vue(), buildCsp(), viteSingleFile({ removeViteModuleLoader: true })],
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    assetsInlineLimit: Number.MAX_SAFE_INTEGER,
    cssCodeSplit: false,
    modulePreload: false,
    sourcemap: false,
  },
});
