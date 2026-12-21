/**
 * The values to verify on our platform (the 3DSpace address, the endpoint paths, the attribute
 * names). config/platform-values.json gives their defaults (TODO_VERIFY in git); inside
 * 3DDashboard the admin enters the real ones in the widget's settings, which the widget reads at
 * start and applies here once (`usePlatformValues`). Builders, gateway and model read the active
 * values. A value that still contains TODO_VERIFY keeps the live transport locked (address and
 * paths) or stays empty live (attributes).
 */
import rawValues from '../../config/platform-values.json';

// =================================================================================================
// This file is organised in modules; each starts with a MODULE banner.
//    1. PARSE      the values file, strictly
//    2. ACTIVE     the values in use: the file's defaults, or the widget settings applied at start
//    3. SETTINGS   the widget settings (3DDashboard preferences) that carry the values
//    4. MERGE      paths into the endpoint templates, fields into the model
// =================================================================================================

// =================================================================================================
// MODULE 1 · PARSE
// What: validates config/platform-values.json (and values built from the widget settings).
// Uses: nothing. Used by: MODULES 2 and 3, tests.
// =================================================================================================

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

/** The validated repository file: the defaults (TODO_VERIFY in git). */
export const defaultPlatformValues: PlatformValues = parsePlatformValues(rawValues);

// =================================================================================================
// MODULE 2 · ACTIVE
// What: the values in use. The file's defaults until the widget applies its settings, once, at
//       start (before it builds a gateway); they cannot change after that.
// Uses: MODULE 1. Used by: MODULE 4, the gateway (create.ts, endpoints.ts), src/widget.ts.
// =================================================================================================

let active: PlatformValues = defaultPlatformValues;
let applied = false;

/** The values in use now. */
export function activePlatformValues(): PlatformValues {
  return active;
}

/** Applies the values from the widget settings. Once only, at start. */
export function usePlatformValues(values: PlatformValues): void {
  if (applied) throw new PlatformValuesError('The platform values were already applied; they are read once, at start');
  active = values;
  applied = true;
}

// =================================================================================================
// MODULE 3 · SETTINGS
// What: the widget settings that carry the values in 3DDashboard (one text setting per value,
//       labelled from the values file), and the values read back from them. An empty or missing
//       setting falls back to the default, so it stays TODO_VERIFY (locked) until filled in.
// Uses: MODULE 1. Used by: src/widget.ts (through the gateway), scripts/widget-preferences.ts (the
//       build declares them in widget.html), scripts/check-dist.mjs (checks the same names).
// =================================================================================================

/** The other widget settings for the live connection (declared by the build next to the values). */
export const LIVE_SETTINGS = {
  /** On/off switch, off by default: the widget stays offline until it is on. */
  live: 'liveConnection',
  /** The user's "Role.Organization.CollabSpace", sent as the SecurityContext header. */
  securityContext: 'securityContext',
} as const;

export interface ValueSetting {
  /** The widget preference name. */
  readonly name: string;
  /** What the admin sees in the settings panel. */
  readonly label: string;
  readonly defaultValue: string;
}

const labelOf = (entry: unknown, fallback: string): string => (isObj(entry) && typeof entry.label === 'string' && entry.label.trim() ? entry.label.trim() : fallback);
const prefName = (kind: 'path' | 'attr', key: string) => `${kind}_${key.replace('.', '_')}`;
const SPACE_URL_SETTING = 'spaceUrl';

/** The widget settings for the values, in the order of the values file. */
export function valueSettings(raw: unknown = rawValues, values: PlatformValues = parsePlatformValues(raw)): ValueSetting[] {
  const file = raw as { spaceUrl: unknown; endpoints: Record<string, unknown>; attributes: Record<string, unknown> };
  return [
    { name: SPACE_URL_SETTING, label: labelOf(file.spaceUrl, '3DSpace address'), defaultValue: values.spaceUrl },
    ...Object.entries(values.paths).map(([k, v]) => ({ name: prefName('path', k), label: labelOf(file.endpoints[k], `Path: ${k}`), defaultValue: v })),
    ...Object.entries(values.fields).map(([k, v]) => ({ name: prefName('attr', k), label: labelOf(file.attributes[k], `Attribute: ${k}`), defaultValue: v })),
  ];
}

/** One setting's text, or the default when it is empty, missing or not one line. */
function settingText(get: (name: string) => unknown, name: string, fallback: string): string {
  const v = get(name);
  const text = typeof v === 'string' ? v.trim() : '';
  return text === '' || /[\r\n]/.test(text) ? fallback : text;
}

/** The values as entered in the widget settings (`get` = the widget's getValue). */
export function valuesFromSettings(get: (name: string) => unknown, defaults: PlatformValues = defaultPlatformValues): PlatformValues {
  const map = (o: Readonly<Record<string, string>>, kind: 'path' | 'attr') =>
    Object.freeze(Object.fromEntries(Object.entries(o).map(([k, d]) => [k, settingText(get, prefName(kind, k), d)])));
  return Object.freeze({ spaceUrl: settingText(get, SPACE_URL_SETTING, defaults.spaceUrl), paths: map(defaults.paths, 'path'), fields: map(defaults.fields, 'attr') });
}

// =================================================================================================
// MODULE 4 · MERGE
// What: the paths into config/endpoints.json, the fields into the model.
// Uses: MODULE 2. Used by: the gateway and builders (paths), src/api/platform-model.ts (fields).
// =================================================================================================

/**
 * config/endpoints.json (method, service, readOnly) with each path from the values. Every
 * endpoint needs exactly one path and every path one endpoint, so a typo cannot go unnoticed.
 * The result is validated again by the gateway (parseEndpointConfig).
 */
export function withPaths(rawEndpoints: unknown, values: PlatformValues = active): { schemaVersion: unknown; endpoints: Record<string, unknown> } {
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

/** The platform field of an attribute ("Issue.dueDate"), from the active values. Throws when it is missing. */
export function verifiedField(key: string, values: PlatformValues = active): string {
  const field = values.fields[key];
  if (field === undefined) throw new PlatformValuesError(`${FILE}: no field for attribute "${key}"`);
  return field;
}
