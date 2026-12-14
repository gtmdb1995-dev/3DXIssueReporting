import type { AttributeValue, DataType } from '../api/types';
import type { Bucket, FieldInfo, GroupField, Measure } from './dataset';
import { isoToDate, truthy } from './formula';

// ==============================================================================================
// AGGREGATE: grouping and measuring rows into result tables, used by datasets and visuals
// alike.
// This file is organised in modules; each starts with a MODULE banner that says what it does.
//
//    1. RESULT TABLES
//    2. TIME BUCKETS
//    3. MEASURES
//    4. AGGREGATE AND ROW TABLE
// ==============================================================================================

// ==============================================================================================
// MODULE 1 · RESULT TABLES
// The row and table types every result uses, the key of an empty value, and the hidden row id
// and type columns.
// ==============================================================================================
export type Row = Readonly<Record<string, AttributeValue>>;

export interface ResultColumn {
  readonly id: string;
  readonly label: string;
  readonly dataType: DataType;
  /** "group" columns hold keys; "measure" columns hold numbers. */
  readonly role: 'field' | 'group' | 'measure';
}

export interface ResultTable {
  readonly columns: readonly ResultColumn[];
  readonly rows: readonly (readonly AttributeValue[])[];
}

export const EMPTY_KEY = '(empty)';

/** Every row carries its object's id and type under these keys (not valid field names, so no clash). */
export const ROW_ID = '$id';
export const ROW_TYPE = '$type';
/** Key of the related object a row was split by, for a path (see RelatedField output "each"). */
export const eachKey = (via: string) => `$each:${via}`;

// ==============================================================================================
// MODULE 2 · TIME BUCKETS
// A date as its day, week, month, quarter or year key, the last day of a bucket, and every
// bucket between two dates (timelines, burn down).
// ==============================================================================================
/** Time bucket label of a YYYY-MM-DD date: 2026-W05, 2026-02, 2026-Q1, 2026. */
export function bucketOf(value: AttributeValue, bucket: Bucket | undefined): string {
  if (value === null || value === '') return EMPTY_KEY;
  if (!bucket || typeof value !== 'string' || !isoToDate(value)) return String(value);
  const [y, m] = [Number(value.slice(0, 4)), Number(value.slice(5, 7))];
  switch (bucket) {
    case 'day':
      return value;
    case 'month':
      return value.slice(0, 7);
    case 'quarter':
      return `${y}-Q${Math.floor((m - 1) / 3) + 1}`;
    case 'year':
      return String(y);
    case 'week': {
      // ISO 8601 week: the week with the year's first Thursday is week 1.
      const date = new Date(`${value}T00:00:00Z`);
      const dayNum = (date.getUTCDay() + 6) % 7;
      date.setUTCDate(date.getUTCDate() - dayNum + 3);
      const isoYear = date.getUTCFullYear();
      const yearStart = Date.UTC(isoYear, 0, 1);
      const week = Math.ceil(((date.getTime() - yearStart) / 86_400_000 + 1) / 7);
      return `${isoYear}-W${String(week).padStart(2, '0')}`;
    }
  }
}

const DAY_MS = 86_400_000;
const isoDay = (iso: string) => Math.floor(Date.parse(`${iso}T00:00:00Z`) / DAY_MS);
const dayIso = (day: number) => new Date(day * DAY_MS).toISOString().slice(0, 10);

/** The last day (YYYY-MM-DD) of a bucket key made by bucketOf, e.g. "2026-W05" → its Sunday. */
export function bucketEnd(key: string, bucket: Bucket): string {
  switch (bucket) {
    case 'day':
      return key;
    case 'month': {
      const [y, m] = [Number(key.slice(0, 4)), Number(key.slice(5, 7))];
      return dayIso(Math.floor(Date.UTC(y, m, 1) / DAY_MS) - 1);
    }
    case 'quarter': {
      const [y, q] = [Number(key.slice(0, 4)), Number(key.slice(6))];
      return dayIso(Math.floor(Date.UTC(y, q * 3, 1) / DAY_MS) - 1);
    }
    case 'year':
      return `${key}-12-31`;
    case 'week': {
      // ISO week: week 1 holds January 4th; weeks run Monday to Sunday.
      const [y, w] = [Number(key.slice(0, 4)), Number(key.slice(6))];
      const jan4 = Math.floor(Date.UTC(y, 0, 4) / DAY_MS);
      const monday1 = jan4 - ((new Date(jan4 * DAY_MS).getUTCDay() + 6) % 7);
      return dayIso(monday1 + (w - 1) * 7 + 6);
    }
  }
}

/** Every bucket key from one day to another (both YYYY-MM-DD), in order, gaps included. */
export function timeline(from: string, to: string, bucket: Bucket): string[] {
  const keys: string[] = [];
  for (let d = isoDay(from), end = isoDay(to); d <= end; d++) {
    const key = bucketOf(dayIso(d), bucket);
    if (keys.at(-1) !== key) keys.push(key);
  }
  return keys;
}

// ==============================================================================================
// MODULE 3 · MEASURES
// Accumulators for count, sum, average, min, max and distinct counts; how group keys sort and
// turn back into values.
// ==============================================================================================
type Acc = { n: number; sum: number; min: AttributeValue; max: AttributeValue; distinct: Set<string>; seen: Set<string> };
const newAcc = (): Acc => ({ n: 0, sum: 0, min: null, max: null, distinct: new Set(), seen: new Set() });

function cmp(a: AttributeValue, b: AttributeValue): number {
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  return String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0;
}

/**
 * Rows of a dataset split by related objects (output "each") repeat their object. A measure still
 * counts each object once: Count once per object, a value once per object it belongs to.
 */
function objectKey(m: Measure, row: Row, fields: ReadonlyMap<string, FieldInfo>): string | undefined {
  const id = row[ROW_ID];
  if (typeof id !== 'string') return undefined;
  if (m.op === 'count' || !m.field) return id;
  const via = fields.get(m.field)?.via;
  return via === undefined ? id : `${id}|${String(row[eachKey(via)] ?? '')}`;
}

function add(acc: Acc, m: Measure, row: Row, key: string | undefined) {
  if (key !== undefined) {
    if (acc.seen.has(key)) return;
    acc.seen.add(key);
  }
  if (m.op === 'count') {
    acc.n += 1;
    return;
  }
  const v = row[m.field as string] ?? null;
  if (v === null || v === '') return;
  acc.n += 1;
  acc.distinct.add(String(v));
  if (typeof v === 'number') acc.sum += v;
  if (acc.min === null || cmp(v, acc.min) < 0) acc.min = v;
  if (acc.max === null || cmp(v, acc.max) > 0) acc.max = v;
}

function result(acc: Acc | undefined, m: Measure): AttributeValue {
  if (!acc) return m.op === 'count' || m.op === 'countDistinct' ? 0 : null;
  switch (m.op) {
    case 'count':
      return acc.n;
    case 'countDistinct':
      return acc.distinct.size;
    case 'sum':
      return Math.round(acc.sum * 1e6) / 1e6;
    case 'avg':
      return acc.n ? Math.round((acc.sum / acc.n) * 100) / 100 : null;
    case 'min':
      return acc.min;
    case 'max':
      return acc.max;
  }
}

function measureType(m: Measure, fields: ReadonlyMap<string, FieldInfo>): DataType {
  if (m.op === 'min' || m.op === 'max') return fields.get(m.field as string)?.dataType ?? 'number';
  return 'number';
}

/** Sort order of keys: enum values in schema order, empty last, numbers numerically, text/dates as text. */
function keySorter(field: FieldInfo | undefined) {
  const order = field?.values ? new Map(field.values.map((v, i) => [v, i])) : null;
  return (a: string, b: string): number => {
    if (a === b) return 0;
    if (a === EMPTY_KEY) return 1;
    if (b === EMPTY_KEY) return -1;
    if (order && order.has(a) && order.has(b)) return (order.get(a) as number) - (order.get(b) as number);
    if (field?.dataType === 'number') return Number(a) - Number(b);
    return a < b ? -1 : 1;
  };
}

function keyValue(key: string, field: FieldInfo | undefined, bucket: Bucket | undefined): AttributeValue {
  if (key === EMPTY_KEY) return null;
  if (!bucket && field?.dataType === 'number') return Number(key);
  if (!bucket && field?.dataType === 'bool') return key === 'true';
  return key;
}

// ==============================================================================================
// MODULE 4 · AGGREGATE AND ROW TABLE
// aggregate() groups rows and computes the measures, optionally pivoted into columns;
// rowTable() lists rows with the chosen columns.
// ==============================================================================================
export interface AggregateOptions {
  readonly groupBy: readonly GroupField[];
  readonly measures: readonly Measure[];
  readonly pivot?: GroupField;
  /** Compiled "where" conditions per measure id. */
  readonly where?: ReadonlyMap<string, (row: Row) => AttributeValue>;
}

/**
 * Groups rows and computes measures. A measure with a dateField places each row by that date in
 * the first time-bucketed group column. With a pivot, each pivot value becomes its own column(s)
 * plus a Total.
 */
export function aggregate(rows: readonly Row[], fieldList: readonly FieldInfo[], opts: AggregateOptions): ResultTable {
  const fields = new Map(fieldList.map((f) => [f.id, f]));
  const { groupBy, measures, pivot } = opts;
  const timeIndex = groupBy.findIndex((g) => g.bucket !== undefined);
  const SEP = '\u0000';

  const groups = new Map<string, string[]>();
  const pivotKeys = new Set<string>();
  // cell key = groupKey + SEP + pivotKey ; value = accumulators per measure
  const cells = new Map<string, Map<string, Acc>>();
  const totals = new Map<string, Map<string, Acc>>();

  for (const row of rows) {
    const baseKeys = groupBy.map((g) => bucketOf(row[g.field] ?? null, g.bucket));
    const pivotKey = pivot ? bucketOf(row[pivot.field] ?? null, pivot.bucket) : '';
    for (const m of measures) {
      const cond = opts.where?.get(m.id);
      if (cond && !truthy(cond(row) as never)) continue;
      const keys = [...baseKeys];
      if (m.dateField && timeIndex >= 0) {
        const g = groupBy[timeIndex] as GroupField;
        const v = row[m.dateField] ?? null;
        if (v === null) continue; // no date: not counted in any period
        keys[timeIndex] = bucketOf(v, g.bucket);
      }
      const groupKey = keys.join(SEP);
      const objKey = objectKey(m, row, fields);
      if (!groups.has(groupKey)) groups.set(groupKey, keys);
      pivotKeys.add(pivotKey);
      for (const [map, key] of [[cells, groupKey + SEP + pivotKey], [totals, groupKey]] as const) {
        let byMeasure = map.get(key);
        if (!byMeasure) map.set(key, (byMeasure = new Map()));
        let acc = byMeasure.get(m.id);
        if (!acc) byMeasure.set(m.id, (acc = newAcc()));
        add(acc, m, row, objKey);
      }
    }
  }

  const sorters = groupBy.map((g) => keySorter(fields.get(g.field)));
  const groupList = [...groups.values()].sort((a, b) => {
    for (let i = 0; i < a.length; i++) {
      const c = (sorters[i] as (x: string, y: string) => number)(a[i] as string, b[i] as string);
      if (c !== 0) return c;
    }
    return 0;
  });
  // No group-by: one total row, even when no row matched.
  if (groupBy.length === 0 && groupList.length === 0) groupList.push([]);

  const pivotList = pivot ? [...pivotKeys].sort(keySorter(fields.get(pivot.field))) : [''];
  const columns: ResultColumn[] = groupBy.map((g) => {
    const f = fields.get(g.field);
    return {
      id: g.field,
      label: `${f?.label ?? g.field}${g.bucket ? ` (${g.bucket})` : ''}`,
      dataType: g.bucket ? 'string' : (f?.dataType ?? 'string'),
      role: 'group',
    };
  });
  for (const p of pivotList) {
    for (const m of measures) {
      const label = pivot ? (measures.length > 1 ? `${p} · ${m.label}` : p) : m.label;
      columns.push({ id: pivot ? `${m.id}:${p}` : m.id, label, dataType: measureType(m, fields), role: 'measure' });
    }
  }
  if (pivot) {
    for (const m of measures) {
      columns.push({ id: `${m.id}:total`, label: measures.length > 1 ? `Total · ${m.label}` : 'Total', dataType: measureType(m, fields), role: 'measure' });
    }
  }

  const out = groupList.map((keys) => {
    const groupKey = keys.join(SEP);
    const values: AttributeValue[] = keys.map((k, i) => keyValue(k, fields.get(groupBy[i]?.field ?? ''), groupBy[i]?.bucket));
    for (const p of pivotList) {
      const byMeasure = cells.get(groupKey + SEP + p);
      for (const m of measures) values.push(result(byMeasure?.get(m.id), m));
    }
    if (pivot) {
      const byMeasure = totals.get(groupKey);
      for (const m of measures) values.push(result(byMeasure?.get(m.id), m));
    }
    return values;
  });
  return { columns, rows: out };
}

/** Row view (no summary): the chosen columns of every row. */
export function rowTable(rows: readonly Row[], fieldList: readonly FieldInfo[], columns: readonly string[]): ResultTable {
  const fields = new Map(fieldList.map((f) => [f.id, f]));
  const ids = columns.length ? columns : fieldList.map((f) => f.id);
  return {
    columns: ids.map((id) => ({ id, label: fields.get(id)?.label ?? id, dataType: fields.get(id)?.dataType ?? 'string', role: 'field' as const })),
    rows: rows.map((r) => ids.map((id) => r[id] ?? null)),
  };
}
