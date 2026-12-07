// @ts-check
// Static read-only scan (PLAN.md §6). Fails if source code could write to the platform or reach
// the network outside the transports. Run: node scripts/static-scan.mjs [projectRoot]
import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const SOURCE_EXT = /\.(?:ts|tsx|js|mjs|cjs|vue)$/;
const TRANSPORTS = 'src/api/transports/';
const GATEWAY = 'src/api/gateway/';

/**
 * @typedef {{ id: string, re: RegExp, message: string, allowIn?: string[], exempt?: { in: string, re: RegExp } }} Rule
 * @type {Rule[]}
 */
export const RULES = [
  {
    id: 'write-method',
    re: /(['"`])\s*(?:PUT|PATCH|DELETE)\s*\1/i,
    message: 'PUT/PATCH/DELETE request construction is forbidden (read-only widget)',
  },
  {
    id: 'write-method-ident',
    re: /\bmethod\s*[:=]\s*[A-Za-z_$.]*\b(?:PUT|PATCH|DELETE)\b/i,
    message: 'PUT/PATCH/DELETE request construction is forbidden (read-only widget)',
  },
  { id: 'fetch', re: /\bfetch\s*\(/, message: 'fetch( outside src/api/transports', allowIn: [TRANSPORTS] },
  { id: 'xhr', re: /\bXMLHttpRequest\b/, message: 'XMLHttpRequest outside src/api/transports', allowIn: [TRANSPORTS] },
  { id: 'wafdata', re: /\bWAFData\b/, message: 'WAFData outside src/api/transports', allowIn: [TRANSPORTS] },
  {
    id: 'other-network',
    re: /\b(?:WebSocket|EventSource|sendBeacon|importScripts)\b|serviceWorker\s*\.\s*register/,
    message: 'network API outside src/api/transports',
    allowIn: [TRANSPORTS],
  },
  {
    id: 'csrf',
    re: /csrf|xsrf/i,
    message: 'CSRF/security token handling is forbidden (only the gateway may name it, to reject it)',
    allowIn: [GATEWAY],
  },
  {
    id: 'preference-write',
    re: /\.\s*setValue\s*\(|\[\s*['"`]setValue['"`]\s*\]/,
    message: 'only src/config-store/widget-preferences.ts may write widget preferences (CLAUDE.md rule 1 exception)',
    allowIn: ['src/config-store/widget-preferences.ts'],
  },
  {
    id: 'external-url',
    re: /\b(?:https?|wss?):\/\//i,
    message: 'hard-coded external URL (CLAUDE.md rules 3 and 6)',
    // XML namespace names in the XLSX writer: identifiers that are never fetched. Only this exact
    // prefix, only in src/export/.
    exempt: { in: 'src/export/', re: /http:\/\/schemas\.openxmlformats\.org(?=[/'"`])/g },
  },
];

/** @param {string} dir @returns {string[]} */
function walk(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : SOURCE_EXT.test(name) ? [full] : [];
  });
}

/**
 * @param {string} root project root
 * @returns {{ file: string, line: number, rule: string, message: string, text: string }[]}
 */
export function scan(root) {
  /** @type {{ file: string, line: number, rule: string, message: string, text: string }[]} */
  const findings = [];
  for (const file of walk(join(root, 'src'))) {
    const rel = relative(root, file).split(sep).join('/');
    readFileSync(file, 'utf8')
      .split('\n')
      .forEach((text, i) => {
        for (const rule of RULES) {
          if (rule.allowIn?.some((p) => rel.startsWith(p))) continue;
          const checked = rule.exempt && rel.startsWith(rule.exempt.in) ? text.replace(rule.exempt.re, '') : text;
          if (rule.re.test(checked)) findings.push({ file: rel, line: i + 1, rule: rule.id, message: rule.message, text: text.trim() });
        }
      });
  }

  // Endpoint config: only GET, and POST flagged readOnly.
  const endpointsFile = join(root, 'config', 'endpoints.json');
  if (existsSync(endpointsFile)) {
    /** @type {{ endpoints?: Record<string, { method?: string, readOnly?: boolean }> }} */
    const cfg = JSON.parse(readFileSync(endpointsFile, 'utf8'));
    for (const [key, ep] of Object.entries(cfg.endpoints ?? {})) {
      const ok = ep.method === 'GET' || (ep.method === 'POST' && ep.readOnly === true);
      if (!ok) {
        findings.push({
          file: 'config/endpoints.json',
          line: 0,
          rule: 'endpoint-method',
          message: `endpoint "${key}" uses ${ep.method}${ep.method === 'POST' ? ' without "readOnly": true' : ''}`,
          text: JSON.stringify(ep),
        });
      }
    }
  }
  return findings;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const root = process.argv[2] ?? fileURLToPath(new URL('..', import.meta.url));
  const findings = scan(root);
  if (findings.length) {
    console.error(`static-scan FAILED (${findings.length}):`);
    for (const f of findings) console.error(` - ${f.file}:${f.line} [${f.rule}] ${f.message}\n     ${f.text}`);
    process.exit(1);
  }
  console.log('static-scan OK: no write methods, CSRF handling, external URLs or network calls outside transports');
}
