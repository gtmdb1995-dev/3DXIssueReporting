/**
 * Notes in the output HTML (vite.config.ts uses this plugin for both pages). The built pages are
 * one file each, so a reader can find their way the build adds, as comments only:
 *   - a map at the top of each page: the sections of the page, the platform APIs the page may call
 *     (from config/endpoints.json, config/platform-values.json and config/platform.json, with the
 *     source modules that use them), the 3DDashboard calls, the bundled libraries, and every source module with its header note;
 *   - SECTION comments around the parts of the page;
 *   - a "MODULE src/…" marker where each source module's code starts in the script.
 * Nothing here changes what runs. scripts/check-dist.mjs checks that the notes are there.
 */
import type { Plugin } from 'vite';
import { readFileSync } from 'node:fs';
import { sep } from 'node:path';
import { fileURLToPath } from 'node:url';

// =================================================================================================
// MAP OF THIS FILE
//   MODULE 1 · SOURCE NOTES    purposeOf: the first sentence of a source module's header note
//   MODULE 2 · PLATFORM APIS   apiNotes: the endpoint list and the 3DDashboard calls, as text lines
//   MODULE 3 · PLUGIN          outputNotes: collects the modules while bundling, writes the notes
// =================================================================================================

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const SRC = `${ROOT}src${sep}`;
const NODE_MODULES = `${sep}node_modules${sep}`;
const BAR = '='.repeat(96);
const readJson = (rel: string): unknown => JSON.parse(readFileSync(`${ROOT}${rel}`, 'utf8'));
/** HTML comments may not contain "--". */
const safe = (s: string) => s.replace(/--/g, '- -');

// =================================================================================================
// MODULE 1 · SOURCE NOTES
// What: the first sentence of a source module's header note (or of its module map).
// Uses: the source file. Used by: MODULE 3 (the module list in the map).
// =================================================================================================

/** The first sentence of a source module's header note, or of its module map. */
export function purposeOf(file: string): string {
  const text = readFileSync(file, 'utf8');
  const script = file.endsWith('.vue') ? text.slice(text.indexOf('<script')).replace(/^<script[^>]*>\s*/, '') : text;
  const header = /^\s*\/\*\*([\s\S]*?)\*\//.exec(script)?.[1].replace(/^\s*\* ?/gm, '');
  const map = /^\/\/ =+\n((?:\/\/ [^\n]*\n)+)/m.exec(script)?.[1].replace(/^\/\/ /gm, '').split('\nThis file is organised')[0];
  const words = (header ?? map ?? '').replace(/\s+/g, ' ').trim();
  const sentence = /^.*?[.!?](?=\s|$)/.exec(words)?.[0] ?? words;
  return sentence.length > 140 ? `${sentence.slice(0, 139)}…` : sentence;
}

// =================================================================================================
// MODULE 2 · PLATFORM APIS
// What: the list of platform APIs the page may call, as comment lines: every endpoint of
//       config/endpoints.json (the gateway allows no other) with its path from
//       config/platform-values.json, the concept it serves, the source
//       modules that name it, and the 3DDashboard and platform-module calls found in the code.
// Uses: config/endpoints.json, config/platform-values.json, config/platform.json, config/app.json,
//       src/api/platform-model.ts.
// Used by: MODULE 3.
// =================================================================================================

interface Endpoint { service: string; method: string; path: string; readOnly?: boolean }

/** Calls to the 3DDashboard host or to platform modules, found in the source by these patterns. */
const HOST_CALLS: { label: string; re: RegExp; what: string }[] = [
  { label: 'platform module {wafdataModule}', re: /\.authenticatedRequest\b/, what: 'authenticatedRequest: sends the gateway-approved requests above (live only)' },
  { label: '3DDashboard AMD loader require()', re: /\bamdRequire\s*\(/, what: 'loads the platform module above (live only)' },
  { label: 'widget.getValue / widget.setValue', re: /\bwidget\.(?:getValue|setValue)\s*\(/, what: "the widget's own preferences: boards, datasets, security context" },
  { label: 'widget.addEvent', re: /\bwidget\.addEvent\s*\(/, what: 'starts the app on the onLoad event' },
];

/** Concept and use ("Issue: search") of each endpoint key, from src/api/platform-model.ts. */
function endpointUses(): Map<string, string> {
  const uses = new Map<string, string>();
  const model = readFileSync(`${SRC}api${sep}platform-model.ts`, 'utf8');
  for (const m of model.matchAll(/name: '([^']+)',[^}]*?searchEndpoint: '(\w+)',\s*readEndpoint: '(\w+)'/g)) {
    uses.set(m[2], `${m[1]}: search (one page of ids)`);
    uses.set(m[3], `${m[1]}: read one object`);
  }
  return uses;
}

/** The PLATFORM APIS block of the map. `sources` holds each bundled source module's code. */
export function apiNotes(sources: ReadonlyMap<string, string>, widget: boolean): string[] {
  const values = readJson('config/platform-values.json') as { spaceUrl: { value: string }; endpoints: Record<string, { path: string }> };
  const endpoints = Object.fromEntries(
    Object.entries((readJson('config/endpoints.json') as { endpoints: Record<string, Omit<Endpoint, 'path'>> }).endpoints).map(([key, ep]) => [key, { ...ep, path: values.endpoints[key]?.path ?? '(no path in config/platform-values.json)' }]),
  ) as Record<string, Endpoint>;
  const platform = { ...(readJson('config/platform.json') as { wafdataModule: string }), services: { '3dspace': values.spaceUrl.value } };
  const app = readJson('config/app.json') as { liveTransportEnabled: boolean };
  const uses = endpointUses();
  const users = (re: RegExp) => [...sources].filter(([, code]) => re.test(code)).map(([rel]) => rel).sort();
  const rows = Object.entries(endpoints).map(([key, ep]) => {
    const by = users(new RegExp(`['"\`]${key}['"\`]`));
    return [
      `      ${key.padEnd(20)} ${ep.method.padEnd(5)}${ep.readOnly ? ' (readOnly)' : ''} ${ep.service.padEnd(8)} ${ep.path}`,
      `      ${''.padEnd(20)} ${uses.get(key) ?? 'use not found in src/api/platform-model.ts'}; named in ${by.join(', ') || 'no bundled module'}`,
    ];
  });
  const host = HOST_CALLS.map(({ label, re, what }) => {
    const by = users(re);
    return by.length ? `      ${label.replace('{wafdataModule}', platform.wafdataModule).padEnd(44)} ${what}\n      ${''.padEnd(44)} in ${by.join(', ')}` : '';
  }).filter(Boolean);
  const services = Object.entries(platform.services).map(([name, url]) => `${name} = ${url}`).join(', ');
  return [
    `  PLATFORM APIS this page may call (${Object.keys(endpoints).length} endpoints, config/endpoints.json)`,
    '  Every call goes through the read-only gateway (src/api/gateway/), which allows only these',
    '  endpoints and no PUT, PATCH or DELETE (CLAUDE.md rules 1, 2 and 6). Paths are relative to the',
    `  service URL (${services}). Shown here: the defaults of config/platform-values.json;`,
    '  "TODO_VERIFY" = not yet checked on our platform.',
    ...(!widget
      ? ['  Live calls: none. This standalone page always answers from the built-in synthetic data.']
      : app.liveTransportEnabled
        ? [
            '  Live calls: allowed by this build (liveTransportEnabled in config/app.json), but only when the',
            '  widget setting "Live connection" is on, the 3DSpace address and every path are filled in the',
            '  widget settings without TODO_VERIFY (they replace the defaults above) and a security context',
            '  is set. Otherwise the page answers every request from the built-in synthetic data.',
          ]
        : ['  Live calls: OFF (liveTransportEnabled in config/app.json): the page answers every request from the built-in synthetic data.']),
    `      ${'endpoint'.padEnd(20)} ${'method'.padEnd(5)} ${'service'.padEnd(8)} path / what it is for`,
    ...rows.flat(),
    '',
    '  3DDashboard and platform-module calls (only inside 3DDashboard):',
    ...(host.length ? host : ['      none in this page']),
    '  Not in this page: the Node.js 3DPassport login (src/api/transports/passport/, built to dist-node/).',
  ].map(safe);
}

// =================================================================================================
// MODULE 3 · PLUGIN
// What: the Vite plugin. While bundling it marks where each source module starts and remembers
//       the module's code and the bundled libraries; at the end it writes the map and SECTIONs.
// Uses: MODULE 1, MODULE 2. Used by: vite.config.ts.
// =================================================================================================

type Section = 'head' | 'code' | 'styles' | 'body';

/** Version of a bundled package, from its package.json. */
function packageVersion(id: string, name: string): string {
  const dir = id.slice(0, id.lastIndexOf(NODE_MODULES) + NODE_MODULES.length) + name.split('/').join(sep);
  try {
    return (JSON.parse(readFileSync(`${dir}${sep}package.json`, 'utf8')) as { version?: string }).version ?? '?';
  } catch {
    return '?';
  }
}

export function outputNotes(page: string, widget: boolean): Plugin {
  const modules = new Map<string, string>();
  const sources = new Map<string, string>();
  const libraries = new Map<string, string>();
  // In widget.html the script comes last, in the body (vite.config.ts, classicScript).
  const HEAD = { key: 'head' as const, map: widget ? 'HEAD: title and the widget settings (3DDashboard preferences, scripts/widget-preferences.ts)' : 'HEAD: security policy and title' };
  const CODE = { key: 'code' as const, map: 'APP CODE: one readable (not minified) script; "MODULE src/…" comments mark where each source module starts' };
  const STYLES = { key: 'styles' as const, map: 'STYLES' };
  const BODY = { key: 'body' as const, map: 'BODY: the element the app is mounted on' };
  const SECTIONS = widget ? [HEAD, STYLES, BODY, CODE] : [HEAD, CODE, STYLES, BODY];
  return {
    name: 'insight-output-notes',
    apply: 'build',
    enforce: 'post',
    buildStart() {
      modules.clear();
      sources.clear();
      libraries.clear();
    },
    transform(code, id) {
      if (id.includes(NODE_MODULES)) {
        const after = id.slice(id.lastIndexOf(NODE_MODULES) + NODE_MODULES.length).split(sep);
        const name = after[0].startsWith('@') ? `${after[0]}/${after[1]}` : after[0];
        if (!libraries.has(name)) libraries.set(name, packageVersion(id, name));
        return null;
      }
      if (!id.startsWith(SRC) || id.includes('?') || !/\.(ts|vue)$/.test(id)) return null;
      const rel = `src/${id.slice(SRC.length).split(sep).join('/')}`;
      modules.set(rel, purposeOf(id));
      sources.set(rel, readFileSync(id, 'utf8'));
      // A legal comment (/*! */), so the bundler keeps it; after the imports, which bundling removes.
      const marker = `/*! ===== MODULE ${rel} ===== */\n`;
      const imports = [...code.matchAll(/^import\b[^;]*;[^\n]*\n/gm)];
      const last = imports.at(-1);
      const at = last ? (last.index ?? 0) + last[0].length : 0;
      return { code: code.slice(0, at) + marker + code.slice(at), map: null };
    },
    generateBundle: { order: 'post', handler(_options, bundle) {
      const list = [...modules].sort(([a], [b]) => a.localeCompare(b)).map(([rel, what]) => `      ${rel.padEnd(52)} ${safe(what)}`);
      const libs = [...libraries].sort(([a], [b]) => a.localeCompare(b)).map(([name, version]) => `${name} ${version}`);
      const map = [
        '<!--',
        `  ${BAR}`,
        `  INSIGHT WIDGET · ${page}`,
        '  The whole app in one self-contained file (CLAUDE.md rule 4). Generated by `npm run build`;',
        '  read and change the source in src/, not this file. Sections of this page:',
        ...SECTIONS.map((x, i) => `    ${i + 1}. ${x.map}`),
        '',
        ...apiNotes(sources, widget),
        '',
        `  Libraries bundled in the app code (${libs.length}, see THIRD_PARTY.md): ${libs.join(', ')}`,
        '',
        `  Source modules in the app code (${modules.size}), with what each does:`,
        ...list,
        `  ${BAR}`,
        '-->',
      ].join('\n');
      const mark = (key: Section) => `<!-- ===== SECTION ${SECTIONS.findIndex((x) => x.key === key) + 1} · ${SECTIONS.find((x) => x.key === key)?.map ?? key} ===== -->`;
      for (const file of Object.values(bundle)) {
        if (file.type !== 'asset' || !file.fileName.endsWith('.html') || typeof file.source !== 'string') continue;
        // Keeping legal comments (for the MODULE markers) also keeps the libraries' licence comments;
        // remove them again (THIRD_PARTY.md lists the libraries and their licences).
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
