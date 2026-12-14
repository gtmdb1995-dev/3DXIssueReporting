/**
 * Validation of config/endpoints.json: methods, readOnly POSTs and safe path templates. Fails
 * closed, so a bad config stops the gateway from being built.
 */
import { ALLOWED_METHODS, type AllowedMethod, type EndpointConfig, type EndpointTemplate } from '../types';

export class EndpointConfigError extends Error {
  override readonly name = 'EndpointConfigError';
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const SERVICE_RE = /^[a-z0-9][a-z0-9-]*$/;
/**
 * A ':' may appear inside a literal segment (e.g. "dseng:EngItem"). The first segment of a path
 * may not contain one at all (checked below), so a path can never be read as a URL scheme.
 */
const LITERAL_SEGMENT_RE = /^[A-Za-z0-9_~-][A-Za-z0-9_.~:-]*$/;
const PARAM_SEGMENT_RE = /^\{[A-Za-z][A-Za-z0-9_]*\}$/;

/**
 * Validates config/endpoints.json. Fails closed: a method other than GET/POST, a POST that
 * is not flagged readOnly, or an unsafe path template stops the gateway from being built.
 */
export function parseEndpointConfig(raw: unknown): EndpointConfig {
  if (!isRecord(raw)) throw new EndpointConfigError('endpoints config must be an object');
  if (raw.schemaVersion !== 1) throw new EndpointConfigError('endpoints config: schemaVersion must be 1');
  if (!isRecord(raw.endpoints)) throw new EndpointConfigError('endpoints config: "endpoints" must be an object');

  const endpoints: Record<string, EndpointTemplate> = {};
  for (const [key, value] of Object.entries(raw.endpoints)) {
    const where = `endpoint "${key}"`;
    if (!isRecord(value)) throw new EndpointConfigError(`${where} must be an object`);
    const { service, method, path, readOnly } = value;
    if (typeof service !== 'string' || !SERVICE_RE.test(service)) {
      throw new EndpointConfigError(`${where}: invalid service`);
    }
    if (typeof method !== 'string' || !(ALLOWED_METHODS as readonly string[]).includes(method)) {
      throw new EndpointConfigError(`${where}: method must be one of ${ALLOWED_METHODS.join(', ')}`);
    }
    if (readOnly !== undefined && typeof readOnly !== 'boolean') {
      throw new EndpointConfigError(`${where}: readOnly must be a boolean`);
    }
    if (method === 'POST' && readOnly !== true) {
      throw new EndpointConfigError(`${where}: POST is only allowed with "readOnly": true`);
    }
    if (typeof path !== 'string' || path.length === 0) throw new EndpointConfigError(`${where}: path required`);
    const segments = path.split('/');
    for (const segment of segments) {
      if (!LITERAL_SEGMENT_RE.test(segment) && !PARAM_SEGMENT_RE.test(segment)) {
        throw new EndpointConfigError(`${where}: unsafe path segment "${segment}"`);
      }
    }
    // "dseng:EngItem/x" on its own would read as a URL with scheme "dseng".
    if (segments[0]?.includes(':')) throw new EndpointConfigError(`${where}: the first path segment must not contain ":"`);
    endpoints[key] = Object.freeze({
      service,
      method: method as AllowedMethod,
      path,
      ...(readOnly === undefined ? {} : { readOnly }),
    });
  }
  return Object.freeze({ schemaVersion: 1, endpoints: Object.freeze(endpoints) });
}
