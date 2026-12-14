/**
 * Path matching for the gateway: which endpoint template a request path fills, and whether a
 * value filled into a {param} is safe (cannot change the path).
 */
import type { EndpointConfig, EndpointTemplate } from '../types';

export interface AllowlistMatch {
  readonly endpoint: string;
  readonly template: EndpointTemplate;
  readonly params: Readonly<Record<string, string>>;
}

/**
 * One path segment filled into a `{param}`: unreserved characters or percent-encoding.
 * Encoded '/', '\', '.', NUL and '%' (double encoding) are refused, so a parameter can never
 * change the path structure. "." and ".." are refused as whole segments.
 */
const PARAM_VALUE_RE = /^(?:[A-Za-z0-9_.~-]|%[0-9A-Fa-f]{2})+$/;
const FORBIDDEN_ENCODINGS_RE = /%(?:2f|5c|2e|00|25)/i;

export function isSafeSegmentValue(value: string): boolean {
  return (
    PARAM_VALUE_RE.test(value) && !FORBIDDEN_ENCODINGS_RE.test(value) && value !== '.' && value !== '..'
  );
}

function matchTemplate(templatePath: string, path: string): Record<string, string> | null {
  const t = templatePath.split('/');
  const p = path.split('/');
  if (t.length !== p.length) return null;
  const params: Record<string, string> = {};
  for (let i = 0; i < t.length; i++) {
    const ts = t[i] as string;
    const ps = p[i] as string;
    if (ts.startsWith('{') && ts.endsWith('}')) {
      if (!isSafeSegmentValue(ps)) return null;
      params[ts.slice(1, -1)] = ps;
    } else if (ts !== ps) {
      return null;
    }
  }
  return params;
}

/**
 * All endpoints whose path template matches (service and method are checked by the gateway),
 * the most literal first: `.../issue/search` is the search endpoint, not `.../issue/{id}` with
 * id "search".
 */
export function findPathMatches(config: EndpointConfig, path: string): AllowlistMatch[] {
  const matches: AllowlistMatch[] = [];
  for (const [endpoint, template] of Object.entries(config.endpoints)) {
    const params = matchTemplate(template.path, path);
    if (params) matches.push({ endpoint, template, params: Object.freeze(params) });
  }
  return matches.sort((a, b) => Object.keys(a.params).length - Object.keys(b.params).length);
}
