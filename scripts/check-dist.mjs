// Fails the build if dist/ is not exactly two self-contained pages (CLAUDE.md rules 3 and 4):
// index.html (standalone, offline, connect-src 'none') and widget.html (3DDashboard entry).
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// fileURLToPath, not URL.pathname: on Windows the pathname is "/C:/...", which is not a path.
const dist = fileURLToPath(new URL('../dist/', import.meta.url));
const errors = [];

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
  // The notes for readers (vite.config.ts, outputNotes): the map at the top and four SECTION comments.
  if (!html.startsWith('<!doctype html>\n<!--\n') || !html.includes('INSIGHT WIDGET · ') || (html.match(/<!-- ===== SECTION \d · /g) ?? []).length !== 4) {
    errors.push(`dist/${page}: missing the module map or the SECTION comments`);
  }
  if (!/\/\*! ===== MODULE src\//.test(html)) errors.push(`dist/${page}: missing the MODULE markers in the app code`);
  if (page === 'index.html' && !/http-equiv="Content-Security-Policy"[^>]*connect-src 'none'/.test(html)) {
    errors.push("dist/index.html: missing CSP meta with connect-src 'none'");
  }
}

if (errors.length) {
  console.error('check-dist FAILED:\n - ' + errors.join('\n - '));
  process.exit(1);
}
console.log(`check-dist OK: self-contained ${sizes.join(', ')}`);
