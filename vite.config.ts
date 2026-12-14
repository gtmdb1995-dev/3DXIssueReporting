import { defineConfig, type Plugin } from 'vite';
import vue from '@vitejs/plugin-vue';
import { readFileSync } from 'node:fs';
import { sep } from 'node:path';
import { fileURLToPath } from 'node:url';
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

// ---- notes in the output HTML ---------------------------------------------------------------------
// The built pages are one file each (minified). So a reader can find their way, the build adds:
// a map at the top of each page (every source module bundled in it, with the first line of its
// header note), SECTION comments around the parts of the page, and a "MODULE src/…" marker where
// each source module's code starts in the script. Comments only; nothing changes what runs.
const SRC = fileURLToPath(new URL('./src/', import.meta.url));
const BAR = '='.repeat(96);

/** The first sentence of a source module's header note, or of its module map. */
function purposeOf(file: string): string {
  const text = readFileSync(file, 'utf8');
  const script = file.endsWith('.vue') ? text.slice(text.indexOf('<script')).replace(/^<script[^>]*>\s*/, '') : text;
  const header = /^\s*\/\*\*([\s\S]*?)\*\//.exec(script)?.[1].replace(/^\s*\* ?/gm, '');
  const map = /^\/\/ =+\n((?:\/\/ [^\n]*\n)+)/m.exec(script)?.[1].replace(/^\/\/ /gm, '').split('\nThis file is organised')[0];
  const words = (header ?? map ?? '').replace(/\s+/g, ' ').trim();
  const sentence = /^.*?[.!?](?=\s|$)/.exec(words)?.[0] ?? words;
  return sentence.length > 140 ? `${sentence.slice(0, 139)}…` : sentence;
}

type Section = 'head' | 'code' | 'styles' | 'body';

function outputNotes(page: string, widget: boolean): Plugin {
  const modules = new Map<string, string>();
  // In widget.html the script comes last, in the body (see classicScript).
  const HEAD = { key: 'head' as const, map: 'HEAD: security policy and title' };
  const CODE = { key: 'code' as const, map: 'APP CODE: one minified script; "MODULE src/…" comments mark where each source module starts' };
  const STYLES = { key: 'styles' as const, map: 'STYLES' };
  const BODY = { key: 'body' as const, map: 'BODY: the element the app is mounted on' };
  const SECTIONS = widget ? [HEAD, STYLES, BODY, CODE] : [HEAD, CODE, STYLES, BODY];
  return {
    name: 'insight-output-notes',
    apply: 'build',
    enforce: 'post',
    transform(code, id) {
      if (!id.startsWith(SRC) || id.includes('?') || !/\.(ts|vue)$/.test(id)) return null;
      const rel = `src/${id.slice(SRC.length).split(sep).join('/')}`;
      modules.set(rel, purposeOf(id));
      // A legal comment (/*! */), so the minifier keeps it; after the imports, which bundling removes.
      const marker = `/*! ===== MODULE ${rel} ===== */\n`;
      const imports = [...code.matchAll(/^import\b[^;]*;[^\n]*\n/gm)];
      const last = imports.at(-1);
      const at = last ? (last.index ?? 0) + last[0].length : 0;
      return { code: code.slice(0, at) + marker + code.slice(at), map: null };
    },
    generateBundle: { order: 'post', handler(_options, bundle) {
      const safe = (s: string) => s.replace(/--/g, '- -');
      const list = [...modules].sort(([a], [b]) => a.localeCompare(b)).map(([rel, what]) => `      ${rel.padEnd(52)} ${safe(what)}`);
      const map = [
        '<!--',
        `  ${BAR}`,
        `  INSIGHT WIDGET · ${page}`,
        '  The whole app in one self-contained file (CLAUDE.md rule 4). Generated by `npm run build`;',
        '  read and change the source in src/, not this file. Sections of this page:',
        ...SECTIONS.map((x, i) => `    ${i + 1}. ${x.map}`),
        '',
        `  Source modules in the app code (${modules.size}), with what each does:`,
        ...list,
        `  ${BAR}`,
        '-->',
      ].join('\n');
      const mark = (key: Section) => `<!-- ===== SECTION ${SECTIONS.findIndex((x) => x.key === key) + 1} · ${SECTIONS.find((x) => x.key === key)?.map ?? key} ===== -->`;
      for (const file of Object.values(bundle)) {
        if (file.type !== 'asset' || !file.fileName.endsWith('.html') || typeof file.source !== 'string') continue;
        // Keeping legal comments (for the MODULE markers) also keeps the libraries' licence comments,
        // which earlier builds left out; remove them again so the page is the same apart from the notes.
        const licence = /\/\*(?:!|\*\n)(?:(?!\*\/)[\s\S])*?(?:@license|Copyright)(?:(?!\*\/)[\s\S])*\*\//g;
        let html = file.source.replace(licence, '').replace(/^<!doctype html>\n?/i, (d) => `${d.trimEnd()}\n${map}\n`);
        html = html.replace('<head>', `${mark('head')}\n  <head>`);
        html = html.replace(/(\s*)(<script\b)/, (_m, ws: string, tag: string) => `${ws}${mark('code')}${ws}${tag}`);
        html = html.replace(/(\s*)(<style\b)/, (_m, ws: string, tag: string) => `${ws}${mark('styles')}${ws}${tag}`);
        html = html.replace(/(\s*)(<div id="app")/, (_m, ws: string, tag: string) => `${ws}${mark('body')}${ws}${tag}`);
        file.source = html;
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
  plugins: [vue(), ...(mode === 'widget' ? [] : [buildCsp()]), viteSingleFile({ removeViteModuleLoader: true }), ...(mode === 'widget' ? [classicScript()] : []), outputNotes(mode === 'widget' ? 'widget.html, the 3DDashboard entry' : 'index.html, the standalone page (offline, synthetic data)', mode === 'widget')],
  build: {
    outDir: 'dist',
    emptyOutDir: mode !== 'widget',
    assetsInlineLimit: Number.MAX_SAFE_INTEGER,
    cssCodeSplit: false,
    modulePreload: false,
    sourcemap: false,
    rolldownOptions: { ...(mode === 'widget' ? { input: 'widget.html' } : {}), output: { comments: { legal: true, annotation: false, jsdoc: false } } },
  },
}));
