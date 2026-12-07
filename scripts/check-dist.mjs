// Fails the build if dist/ is not one self-contained, offline index.html (CLAUDE.md rules 3 and 4).
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const dist = new URL('../dist/', import.meta.url).pathname;
const errors = [];

const files = readdirSync(dist, { recursive: true, withFileTypes: true })
  .filter((d) => d.isFile())
  .map((d) => join(d.parentPath, d.name).slice(dist.length));
if (files.length !== 1 || files[0] !== 'index.html') {
  errors.push(`dist/ must contain only index.html, found: ${files.join(', ')}`);
}

const html = readFileSync(join(dist, 'index.html'), 'utf8');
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
for (const [re, label] of checks) {
  if (re.test(html)) errors.push(`Found ${label} in dist/index.html`);
}
if (!/http-equiv="Content-Security-Policy"[^>]*connect-src 'none'/.test(html)) {
  errors.push("Missing CSP meta with connect-src 'none'");
}

// External URLs in attributes (src/href/action) are not allowed; bare URL strings inside
// library code (e.g. XML namespaces, licence comments) are reported for review but tolerated.
const attrUrl = html.match(/\b(?:src|href|action|poster|data)\s*=\s*["']\s*(?:https?:)?\/\/[^"']*/gi);
if (attrUrl) errors.push(`External URL in attribute: ${attrUrl.slice(0, 5).join(' | ')}`);

if (errors.length) {
  console.error('check-dist FAILED:\n - ' + errors.join('\n - '));
  process.exit(1);
}
const kb = (Buffer.byteLength(html) / 1024).toFixed(1);
console.log(`check-dist OK: dist/index.html is self-contained (${kb} KiB)`);
