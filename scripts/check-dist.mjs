// Fails the build if dist/ is not exactly two self-contained pages (CLAUDE.md rules 3 and 4):
// index.html (standalone, offline, connect-src 'none') and widget.html (3DDashboard entry),
// each with the notes for readers (scripts/output-notes.ts): map, platform API list, SECTION and MODULE comments,
// and in widget.html the widget settings (scripts/widget-preferences.ts).
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// fileURLToPath, not URL.pathname: on Windows the pathname is "/C:/...", which is not a path.
const dist = fileURLToPath(new URL('../dist/', import.meta.url));
const errors = [];
/** @type {Record<string, unknown>} */
const ENDPOINTS = JSON.parse(readFileSync(fileURLToPath(new URL('../config/endpoints.json', import.meta.url)), 'utf8')).endpoints;
/** @type {{ endpoints: Record<string, unknown>, attributes: Record<string, unknown> }} */
const VALUES = JSON.parse(readFileSync(fileURLToPath(new URL('../config/platform-values.json', import.meta.url)), 'utf8'));
/** The widget settings of the values (src/api/platform-values.ts, valueSettings). */
const SETTING_NAMES = [
  'spaceUrl',
  ...Object.keys(VALUES.endpoints).filter((k) => !k.startsWith('_')).map((k) => `path_${k}`),
  ...Object.keys(VALUES.attributes).filter((k) => !k.startsWith('_')).map((k) => `attr_${k.replace('.', '_')}`),
];

const files = readdirSync(dist, { recursive: true, withFileTypes: true })
  .filter((d) => d.isFile())
  .map((d) => join(d.parentPath, d.name).slice(dist.length));
const PAGES = ['index.html', 'widget.html'];
if (files.slice().sort().join() !== PAGES.join()) {
  errors.push(`dist/ must contain only ${PAGES.join(' and ')}, found: ${files.join(', ')}`);
}

/** @type {[RegExp, string][]} */
const checks = [
  [/<script[^>]+\bsrc=/i, 'external <script src>'],
  [/<link[^>]+\bhref=/i, 'external <link href>'],
  [/@import\s/i, 'CSS @import'],
  // CSS url(...) only: lower case and not part of a JS name such as createObjectURL(.
  [/(?<![\w.$])url\(\s*['"]?(?!data:|#|blob:)[^)'"\s]+/, 'CSS url() to a non-data resource'],
  [/\bimport\s*\(\s*["'`]/, 'dynamic import() of a chunk'],
  [/serviceWorker\s*\.\s*register/, 'service worker registration'],
];
const sizes = [];
for (const page of PAGES) {
  let html;
  try {
    html = readFileSync(join(dist, page), 'utf8');
  } catch {
    errors.push(`Missing dist/${page}`);
    continue;
  }
  sizes.push(`${page} ${(Buffer.byteLength(html) / 1024).toFixed(1)} KiB`);
  for (const [re, label] of checks) {
    if (re.test(html)) errors.push(`Found ${label} in dist/${page}`);
  }
  // External URLs in attributes (src/href/action) are not allowed; bare URL strings inside
  // library code (e.g. XML namespaces, licence comments) are reported for review but tolerated.
  const attrUrl = html.match(/\b(?:src|href|action|poster|data)\s*=\s*["']\s*(?:https?:)?\/\/[^"']*/gi);
  if (attrUrl) errors.push(`External URL in attribute of dist/${page}: ${attrUrl.slice(0, 5).join(' | ')}`);
  // The Node.js passport login must never end up in the widget pages.
  if (/insight-passport|CASTGC|get_auth_params/.test(html)) errors.push(`dist/${page} contains the Node.js passport login code`);
  // 3DDashboard may not run module scripts: widget.html has exactly one classic script, in the body.
  if (page === 'widget.html') {
    const scripts = html.match(/<script\b[^>]*>/gi) ?? [];
    if (scripts.length !== 1 || scripts[0] !== '<script>' || html.indexOf('<script>') < html.indexOf('<body>')) {
      errors.push(`dist/widget.html: expected one classic <script> in the body, found ${scripts.join(' ') || 'none'}`);
    }
  }
  // The notes for readers (scripts/output-notes.ts): the map at the top and four SECTION comments.
  if (!html.startsWith('<!doctype html>\n<!--\n') || !html.includes('INSIGHT WIDGET · ') || (html.match(/<!-- ===== SECTION \d · /g) ?? []).length !== 4) {
    errors.push(`dist/${page}: missing the module map or the SECTION comments`);
  }
  if (!/\/\*! ===== MODULE src\//.test(html)) errors.push(`dist/${page}: missing the MODULE markers in the app code`);
  // The list of platform APIs in the map: every endpoint of config/endpoints.json (scripts/output-notes.ts).
  const notes = html.slice(0, html.indexOf('-->'));
  const missing = Object.keys(ENDPOINTS).filter((key) => !new RegExp(`\\n {6}${key} `).test(notes));
  if (!notes.includes('PLATFORM APIS this page may call') || missing.length) {
    errors.push(`dist/${page}: the map lacks the platform API list${missing.length ? ` (missing ${missing.join(', ')})` : ''}`);
  }
  // widget.html declares its settings (scripts/widget-preferences.ts): the live switch off by default
  // and one setting per value of config/platform-values.json. index.html has none.
  if (page === 'widget.html') {
    const block = /<widget:preferences>([\s\S]*?)<\/widget:preferences>/.exec(html)?.[1] ?? '';
    const names = [...block.matchAll(/ name="([^"]+)"/g)].map((m) => m[1]);
    const wanted = ['liveConnection', 'securityContext', 'insightBoards', 'insightDatasets', ...SETTING_NAMES];
    const lacking = wanted.filter((n) => !names.includes(n));
    if (lacking.length) errors.push(`dist/widget.html: widget settings missing: ${lacking.join(', ')}`);
    if (!/name="liveConnection"[^>]*defaultValue="false"/.test(block)) errors.push('dist/widget.html: the "Live connection" setting must be off by default');
  } else if (html.includes('<widget:preferences>')) {
    errors.push(`dist/${page}: must not declare widget settings`);
  }
  if (page === 'index.html' && !/http-equiv="Content-Security-Policy"[^>]*connect-src 'none'/.test(html)) {
    errors.push("dist/index.html: missing CSP meta with connect-src 'none'");
  }
}

if (errors.length) {
  console.error('check-dist FAILED:\n - ' + errors.join('\n - '));
  process.exit(1);
}
console.log(`check-dist OK: self-contained ${sizes.join(', ')}`);
