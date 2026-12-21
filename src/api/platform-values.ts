/**
 * config/platform-values.json: the one file with every value to verify on our platform (the
 * 3DSpace address, the endpoint paths, the attribute names). Parsed strictly here and merged into
 * the endpoint templates (config/endpoints.json), the platform config and the platform model, so
 * nobody has to edit TypeScript to fill them in. A value that still contains TODO_VERIFY keeps
 * the live transport locked (address and paths) or stays empty live (attributes).
 */
import rawValues from '../../config/platform-values.json';

/** The marker of a value that is not yet checked on our platform (CLAUDE.md rule 6). */
export const UNVERIFIED_MARK = 'TODO_VERIFY';

export interface PlatformValues {
  /** The 3DSpace service base URL, or "TODO_VERIFY". */
  readonly spaceUrl: string;
  /** Endpoint key (config/endpoints.json) → path relative to the service URL. */
  readonly paths: Readonly<Record<string, string>>;
  /** "Concept.attribute" → the platform response field it is read from. */
  readonly fields: Readonly<Record<string, string>>;
}

export class PlatformValuesError extends Error {
  override readonly name = 'PlatformValuesError';
}

const FILE = 'config/platform-values.json';
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
/** Keys starting with "_" are notes for the reader. */
const entries = (o: Record<string, unknown>) => Object.entries(o).filter(([k]) => !k.startsWith('_'));

/** One `{ ..., "<prop>": "text" }` entry: the non-empty, single-line text. */
function textOf(where: string, entry: unknown, prop: string): string {
  if (!isObj(entry) || typeof entry[prop] !== 'string') throw new PlatformValuesError(`${FILE}: ${where} needs "${prop}": "<text>"`);
  const text = (entry[prop] as string).trim();
  if (text === '' || /[\r\n]/.test(text)) throw new PlatformValuesError(`${FILE}: ${where}: "${prop}" must be one line of text, not empty`);
  return text;
}

/** Validates the file. Fails closed: a missing or misspelled entry stops the app from starting. */
export function parsePlatformValues(raw: unknown): PlatformValues {
  if (!isObj(raw) || raw.schemaVersion !== 1) throw new PlatformValuesError(`${FILE}: schemaVersion 1 expected`);
  if (!isObj(raw.endpoints) || !isObj(raw.attributes)) throw new PlatformValuesError(`${FILE}: "endpoints" and "attributes" must be objects`);
  const spaceUrl = textOf('spaceUrl', raw.spaceUrl, 'value');
  const paths = Object.fromEntries(entries(raw.endpoints).map(([k, v]) => [k, textOf(`endpoint "${k}"`, v, 'path')]));
  const fields = Object.fromEntries(
    entries(raw.attributes).map(([k, v]) => {
      if (!/^[A-Za-z]+\.[A-Za-z]+$/.test(k)) throw new PlatformValuesError(`${FILE}: attribute "${k}" must be named "Concept.attribute"`);
      return [k, textOf(`attribute "${k}"`, v, 'field')];
    }),
  );
  return Object.freeze({ spaceUrl, paths: Object.freeze(paths), fields: Object.freeze(fields) });
}

/** The validated repository file. */
export const platformValues: PlatformValues = parsePlatformValues(rawValues);

/**
 * config/endpoints.json (method, service, readOnly) with each path from the values file. Every
 * endpoint needs exactly one path and every path one endpoint, so a typo cannot go unnoticed.
 * The result is validated again by the gateway (parseEndpointConfig).
 */
export function withPaths(rawEndpoints: unknown, values: PlatformValues = platformValues): { schemaVersion: unknown; endpoints: Record<string, unknown> } {
  if (!isObj(rawEndpoints) || !isObj(rawEndpoints.endpoints)) throw new PlatformValuesError('config/endpoints.json: "endpoints" must be an object');
  const keys = Object.keys(rawEndpoints.endpoints);
  const missing = keys.filter((k) => !(k in values.paths));
  const unknown = Object.keys(values.paths).filter((k) => !keys.includes(k));
  if (missing.length) throw new PlatformValuesError(`${FILE}: no path for endpoint ${missing.map((k) => `"${k}"`).join(', ')}`);
  if (unknown.length) throw new PlatformValuesError(`${FILE}: unknown endpoint ${unknown.map((k) => `"${k}"`).join(', ')} (not in config/endpoints.json)`);
  const endpoints = Object.fromEntries(
    Object.entries(rawEndpoints.endpoints).map(([k, ep]) => [k, isObj(ep) ? { ...ep, path: values.paths[k] } : ep]),
  );
  return { schemaVersion: rawEndpoints.schemaVersion, endpoints };
}

/** The platform field of an attribute ("Issue.dueDate"), from the values file. Throws when it is missing. */
export function verifiedField(key: string, values: PlatformValues = platformValues): string {
  const field = values.fields[key];
  if (field === undefined) throw new PlatformValuesError(`${FILE}: no field for attribute "${key}"`);
  return field;
}
