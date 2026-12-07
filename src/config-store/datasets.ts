/**
 * Datasets as plain versioned JSON files (schemaVersion 1): export, import and a best-effort
 * autosave in the browser. Imported files are checked field by field and never executed.
 */
import { FILTER_OPS, type FilterNode, type OrderBy } from '../api/types';
import { BUCKETS, MEASURE_OPS, type DatasetDef, type GroupField, type Measure } from '../engine';

export const FILE_KIND = 'insight-widget/datasets';
export const STORAGE_KEY = 'insight-widget.datasets.v1';
const MAX_DATASETS = 200;

export class DatasetFileError extends Error {
  override readonly name = 'DatasetFileError';
}

export type Obj = Record<string, unknown>;
export const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
export const fail = (where: string, msg: string): never => {
  throw new DatasetFileError(`${where}: ${msg}`);
};
export const str = (o: Obj, k: string, where: string, optional = false): string | undefined => {
  const v = o[k];
  if (v === undefined && optional) return undefined;
  if (typeof v !== 'string') return fail(where, `"${k}" must be text`);
  if (v.length > 2000) return fail(where, `"${k}" is too long`);
  return v;
};
export const arr = (o: Obj, k: string, where: string): unknown[] => {
  const v = o[k] ?? [];
  if (!Array.isArray(v) || v.length > 100) return fail(where, `"${k}" must be a list (max 100)`);
  return v;
};
export const oneOf = <T extends string>(v: unknown, allowed: readonly T[], where: string, k: string): T => {
  if (typeof v !== 'string' || !(allowed as readonly string[]).includes(v)) return fail(where, `"${k}" must be one of ${allowed.join(', ')}`);
  return v as T;
};

function filterNode(v: unknown, where: string, depth = 0): FilterNode {
  if (depth > 6 || !isObj(v)) return fail(where, 'invalid filter');
  if ('combine' in v) {
    return {
      combine: oneOf(v.combine, ['and', 'or'] as const, where, 'combine'),
      items: arr(v, 'items', where).map((n) => filterNode(n, where, depth + 1)),
    };
  }
  const scalar = (x: unknown) => x === null || ['string', 'number', 'boolean'].includes(typeof x);
  const value = v.value;
  if (value !== undefined && !(scalar(value) || (Array.isArray(value) && value.every(scalar)))) fail(where, 'invalid filter value');
  return {
    attribute: str(v, 'attribute', where) as string,
    op: oneOf(v.op, FILTER_OPS, where, 'op'),
    ...(value === undefined ? {} : { value: value as never }),
  };
}

export function groupField(v: unknown, where: string): GroupField {
  if (!isObj(v)) return fail(where, 'invalid group field');
  return { field: str(v, 'field', where) as string, ...(v.bucket === undefined ? {} : { bucket: oneOf(v.bucket, BUCKETS, where, 'bucket') }) };
}

export function parseMeasure(m: unknown, at: string): Measure {
  if (!isObj(m)) return fail(at, 'invalid measure');
  const field = str(m, 'field', at, true);
  const whereF = str(m, 'where', at, true);
  const dateField = str(m, 'dateField', at, true);
  return {
    id: str(m, 'id', at) as string,
    label: str(m, 'label', at) as string,
    op: oneOf(m.op, MEASURE_OPS, at, 'op'),
    ...(field === undefined ? {} : { field }),
    ...(whereF === undefined ? {} : { where: whereF }),
    ...(dateField === undefined ? {} : { dateField }),
  };
}

/** Checks the shape of one dataset (the engine checks it against the schema when it runs). */
export function parseDataset(raw: unknown, where = 'dataset'): DatasetDef {
  if (!isObj(raw)) return fail(where, 'must be an object');
  if (raw.schemaVersion !== 1) fail(where, `unsupported schemaVersion ${String(raw.schemaVersion)} (expected 1)`);
  const name = str(raw, 'name', where) as string;
  const at = `dataset "${name}"`;
  const orderBy = raw.orderBy;
  let order: OrderBy | undefined;
  if (orderBy !== undefined) {
    if (!isObj(orderBy)) fail(at, 'invalid orderBy');
    order = { attribute: str(orderBy as Obj, 'attribute', at) as string, direction: oneOf((orderBy as Obj).direction, ['asc', 'desc'] as const, at, 'direction') };
  }
  return {
    schemaVersion: 1,
    id: str(raw, 'id', at) as string,
    name,
    concept: str(raw, 'concept', at) as string,
    ...(raw.filter === undefined ? {} : { filter: filterNode(raw.filter, at) }),
    ...(order ? { orderBy: order } : {}),
    related: arr(raw, 'related', at).map((r) => {
      if (!isObj(r)) return fail(at, 'invalid related field');
      const attribute = str(r, 'attribute', at, true);
      return {
        id: str(r, 'id', at) as string,
        label: str(r, 'label', at) as string,
        path: arr(r, 'path', at).map((p) => {
          if (!isObj(p)) return fail(at, 'invalid relationship step');
          return { relationship: str(p, 'relationship', at) as string, direction: oneOf(p.direction, ['out', 'in'] as const, at, 'direction') };
        }),
        output: oneOf(r.output, ['count', 'exists', 'first', 'list'] as const, at, 'output'),
        ...(attribute === undefined ? {} : { attribute }),
      };
    }),
    calculated: arr(raw, 'calculated', at).map((c) => {
      if (!isObj(c)) return fail(at, 'invalid calculated field');
      return { id: str(c, 'id', at) as string, label: str(c, 'label', at) as string, formula: str(c, 'formula', at) as string };
    }),
    ...(raw.rowFilter === undefined ? {} : { rowFilter: str(raw, 'rowFilter', at) as string }),
    columns: arr(raw, 'columns', at).map((c) => (typeof c === 'string' ? c : fail(at, 'columns must be names'))),
    groupBy: arr(raw, 'groupBy', at).map((g) => groupField(g, at)),
    measures: arr(raw, 'measures', at).map((m) => parseMeasure(m, at)),
    ...(raw.pivot === undefined ? {} : { pivot: groupField(raw.pivot, at) }),
  };
}

export function serializeDatasets(datasets: readonly DatasetDef[]): string {
  return JSON.stringify({ schemaVersion: 1, kind: FILE_KIND, datasets }, null, 2);
}

/** Parses an exported file (or a single dataset). Throws DatasetFileError with a readable reason. */
export function parseDatasetsFile(text: string): DatasetDef[] {
  if (text.length > 5_000_000) throw new DatasetFileError('File is too large');
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new DatasetFileError('File is not valid JSON');
  }
  if (isObj(raw) && raw.kind === undefined && 'concept' in raw) return [parseDataset(raw)];
  if (!isObj(raw) || raw.kind !== FILE_KIND) throw new DatasetFileError('This is not an Insight Widget datasets file');
  if (raw.schemaVersion !== 1) throw new DatasetFileError(`Unsupported file version ${String(raw.schemaVersion)}`);
  if (!Array.isArray(raw.datasets) || raw.datasets.length > MAX_DATASETS) throw new DatasetFileError('"datasets" must be a list');
  return raw.datasets.map((d, i) => parseDataset(d, `dataset ${i + 1}`));
}

/** Best-effort autosave: localStorage on file:// may be missing, shared or blocked. */
/** Best-effort read of a JSON blob from localStorage. */
export function safeStorage(): Storage | undefined {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
}

export function loadSaved(storage: Pick<Storage, 'getItem'> | undefined = safeStorage()): DatasetDef[] {
  try {
    const text = storage?.getItem(STORAGE_KEY);
    return text ? parseDatasetsFile(text) : [];
  } catch {
    return [];
  }
}

export function save(datasets: readonly DatasetDef[], storage: Pick<Storage, 'setItem'> | undefined = safeStorage()): boolean {
  try {
    storage?.setItem(STORAGE_KEY, serializeDatasets(datasets));
    return storage !== undefined;
  } catch {
    return false;
  }
}
