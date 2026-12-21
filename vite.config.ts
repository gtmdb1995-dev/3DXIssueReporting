/**
 * Build of the two widget pages: dist/index.html (standalone, offline) and, with `--mode widget`,
 * dist/widget.html (3DDashboard entry, with its settings: scripts/widget-preferences.ts). Each is
 * one self-contained, readable (not minified) file with notes for readers: the module map, the platform API list and SECTION/MODULE comments
 * (scripts/output-notes.ts). scripts/check-dist.mjs checks the result.
 */
import { defineConfig, type Plugin } from 'vite';
import vue from '@vitejs/plugin-vue';
import { viteSingleFile } from 'vite-plugin-singlefile';
import { outputNotes } from './scripts/output-notes';
import { widgetPreferencesPlugin } from './scripts/widget-preferences';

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

// 3DDashboard (UWA) loads widget.html its own way and may not run <script type="module"> the
// way a browser does. The widget build therefore gets one classic script at the end of the body,
// wrapped in a function so its names stay out of the dashboard's global scope.
function classicScript(): Plugin {
  const open = '<script type="module" crossorigin>';
  return {
    name: 'insight-widget-classic-script',
    apply: 'build',
    enforce: 'post',
    // After vite-plugin-singlefile (also order "post", earlier in the plugin list) inlined the script.
    generateBundle: { order: 'post', handler(_options, bundle) {
      for (const file of Object.values(bundle)) {
        if (file.type !== 'asset' || !file.fileName.endsWith('.html') || typeof file.source !== 'string') continue;
        const html = file.source;
        const start = html.indexOf(open);
        const end = start < 0 ? -1 : html.indexOf('</script>', start);
        if (start < 0 || end < 0 || html.indexOf(open, end) >= 0) this.error('widget build: expected exactly one inline module script');
        const code = html.slice(start + open.length, end);
        if (/^\s*(export|import)\s/m.test(code) || code.includes('import.meta')) this.error('widget build: the script uses module syntax');
        const rest = html.slice(0, start) + html.slice(end + '</script>'.length);
        // A function, so "$&" or "$'" inside the code are not read as replacement patterns.
        file.source = rest.replace('</body>', () => `<script>(function(){"use strict";\n${code}\n})();</script>\n  </body>`);
      }
    } },
  };
}

// Single self-contained dist/index.html that runs from file:// (CLAUDE.md rule 4).
// `vite build --mode widget` adds dist/widget.html, the 3DDashboard entry: also one file, but
// without the connect-src 'none' policy (it must reach the platform); its policy comes from the
// on-premise web server (docs/admin-install.md).
export default defineConfig(({ mode }) => ({
  base: './',
  plugins: [vue(), ...(mode === 'widget' ? [widgetPreferencesPlugin()] : [buildCsp()]), viteSingleFile({ removeViteModuleLoader: true }), ...(mode === 'widget' ? [classicScript()] : []), outputNotes(mode === 'widget' ? 'widget.html, the 3DDashboard entry' : 'index.html, the standalone page (offline, synthetic data)', mode === 'widget')],
  build: {
    outDir: 'dist',
    emptyOutDir: mode !== 'widget',
    assetsInlineLimit: Number.MAX_SAFE_INTEGER,
    cssCodeSplit: false,
    modulePreload: false,
    sourcemap: false,
    // Not minified, so the one-file output stays readable: the code of each source module appears
    // in one piece under its MODULE marker, with the original names (roughly twice the size).
    minify: false,
    rolldownOptions: { ...(mode === 'widget' ? { input: 'widget.html' } : {}), output: { comments: { legal: true, annotation: false, jsdoc: false } } },
  },
}));
