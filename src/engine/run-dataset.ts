/**
 * Runs a dataset: search, related fields, calculated fields, row filter, and the result table
 * with its fields. Every platform call goes through the read-only gateway.
 */
import { limits } from '../api/builders';
import type { ReadOnlyGateway } from '../api/gateway';
import { RELATIONSHIPS } from '../api/platform-model';
import type { AttributeValue, DataType, PlatformObject, SchemaResponse } from '../api/types';
import { aggregate, eachKey, ROW_ID, ROW_TYPE, rowTable, type ResultTable, type Row } from './aggregate';
import { describeDataset, pathKey, typeMap, type DatasetDef, type FieldInfo, type Measure } from './dataset';
import { compileFormula, typeOfValue } from './formula';
import { PlatformReader, pool } from './reader';
import { runSearch } from './search';

export class DatasetError extends Error {
  override readonly name = 'DatasetError';
  constructor(readonly problems: readonly string[]) {
    super(problems.join('\n'));
  }
}

export interface DatasetResult {
  readonly fields: readonly FieldInfo[];
  /** Rows after related fields, calculated fields and the row filter. */
  readonly rows: readonly Row[];
  readonly table: ResultTable;
  /** Objects that meet the dataset's search filter, and how many objects were read to find them. */
  readonly fetched: number;
  readonly total: number;
  /** True when the row cap stopped loading (results may be incomplete). */
  readonly truncated: boolean;
  /** Calls made through the gateway for this run. */
  readonly calls: number;
}

export interface RunOptions {
  /** YYYY-MM-DD for today() in formulas. */
  readonly today: string;
  readonly maxRows?: number;
  readonly pageSize?: number;
  /** Platform calls in flight at once (default config/app.json readConcurrency). */
  readonly concurrency?: number;
  readonly onProgress?: (message: string) => void;
  /**
   * Fetch every attribute, not only those the dataset uses. Boards need this: board filters and
   * drill-down columns may use any attribute.
   */
  readonly allAttributes?: boolean;
}

export { ROW_ID, ROW_TYPE };

/** The `$fields` value of a relationship. */
const fieldOf = (relationship: string): string | undefined => RELATIONSHIPS.find((r) => r.name === relationship)?.field;

/** Splitting rows by related objects stops here, so a board cannot run the browser out of memory. */
export const MAX_SPLIT_ROWS = 50_000;

const IMPLICIT_COUNT: Measure = { id: 'count', label: 'Count', op: 'count' };

/** Runs a dataset: search → related fields → calculated fields → row filter → table. */
export async function runDataset(
  gateway: ReadOnlyGateway,
  schema: SchemaResponse,
  input: DatasetDef,
  options: RunOptions,
): Promise<DatasetResult> {
  // A dataset is plain JSON: work on a copy, so UI state (e.g. reactive proxies) never reaches
  // the gateway, which refuses anything it cannot snapshot.
  const def = JSON.parse(JSON.stringify(input)) as DatasetDef;
  const first = describeDataset(def, schema);
  if (first.errors.length) throw new DatasetError(first.errors);
  const lastId = () => gateway.log.all().at(-1)?.id ?? 0;
  const callsBefore = lastId();
  const ctx = { today: options.today };
  const attributeIds = new Set(first.fields.filter((f) => f.source === 'attribute').map((f) => f.id));

  // 1. Only fetch the attributes the dataset uses (all of them for a row view without chosen columns).
  const used = new Set<string>(['name']);
  const showAll = options.allAttributes === true || (def.measures.length === 0 && def.groupBy.length === 0 && def.columns.length === 0);
  const known = typeMap(first.fields);
  const addRefs = (src?: string) => {
    if (src && src.trim()) for (const r of compileFormula(src, known).refs) used.add(r);
  };
  def.calculated.forEach((c) => addRefs(c.formula));
  addRefs(def.rowFilter);
  def.columns.forEach((c) => used.add(c));
  def.groupBy.forEach((g) => used.add(g.field));
  if (def.pivot) used.add(def.pivot.field);
  for (const m of def.measures) {
    if (m.field) used.add(m.field);
    if (m.dateField) used.add(m.dateField);
    addRefs(m.where);
  }
  const select = showAll ? [...attributeIds] : [...used].filter((id) => attributeIds.has(id));

  // One reader per run: every object is read once, and calls in flight stay within the limit.
  const reader = new PlatformReader(gateway, options.concurrency ? { concurrency: options.concurrency } : {});
  // Relationships followed "out" from the dataset's own objects come back with the first read ($fields).
  const rootFields = [
    ...new Set(def.related.flatMap((f) => (f.path[0]?.direction === 'out' ? [fieldOf(f.path[0].relationship)] : [])).filter((x): x is string => x !== undefined)),
  ];

  options.onProgress?.(`Searching ${def.concept}…`);
  const search = await runSearch(
    gateway,
    { concept: def.concept, select, ...(def.filter ? { filter: def.filter } : {}), ...(def.orderBy ? { orderBy: def.orderBy } : {}) },
    {
      reader,
      fields: rootFields,
      ...(options.maxRows ? { maxRows: options.maxRows } : {}),
      ...(options.pageSize ? { pageSize: options.pageSize } : {}),
    },
  );
  const rows: Record<string, AttributeValue>[] = search.rows.map((o) => ({ ...o.attributes, [ROW_ID]: o.id, [ROW_TYPE]: o.type }));

  // 2. Related fields: every (object, relationship, direction) is fetched once and shared.
  const cache = new Map<string, Promise<readonly PlatformObject[]>>();
  const expand = (obj: PlatformObject | { id: string; type: string }, relationship: string, direction: 'out' | 'in') => {
    const key = `${obj.type}|${obj.id}|${relationship}|${direction}`;
    let hit = cache.get(key);
    if (!hit) cache.set(key, (hit = reader.related(obj.type, obj.id, relationship, direction)));
    return hit;
  };
  const endObjects = async (obj: PlatformObject, path: DatasetDef['related'][number]['path']) => {
    let level: readonly PlatformObject[] = [obj];
    for (const step of path) {
      const next = new Map<string, PlatformObject>();
      for (const o of level) for (const r of await expand(o, step.relationship, step.direction)) next.set(r.id, r);
      level = [...next.values()];
    }
    return level;
  };
  for (const field of def.related) {
    if (field.output === 'each') continue;
    options.onProgress?.(`Following ${field.label || field.id}…`);
    const values: AttributeValue[] = new Array(rows.length).fill(null);
    await pool(
      search.rows.map((o, i) => [o, i] as const),
      options.concurrency ?? limits.readConcurrency,
      async ([obj, i]) => {
        const level = await endObjects(obj, field.path);
        if (field.output === 'count') values[i] = level.length;
        else if (field.output === 'exists') values[i] = level.length > 0;
        else {
          const vals = level.map((o) => o.attributes[field.attribute as string] ?? null).filter((v) => v !== null && v !== '');
          values[i] = field.output === 'first' ? (vals[0] ?? null) : [...new Set(vals.map(String))].join(', ') || null;
        }
      },
    );
    rows.forEach((r, i) => (r[field.id] = values[i] ?? null));
  }

  // 2b. Fields with output "each": one row per related object at the end of their path (a row
  // with empty values when there is none). Fields on the same path share the split.
  let all: Record<string, AttributeValue>[] = rows;
  const eachPaths = new Map<string, { path: DatasetDef['related'][number]['path']; fields: DatasetDef['related'][number][] }>();
  for (const field of def.related) {
    if (field.output !== 'each') continue;
    const via = pathKey(field.path);
    const entry = eachPaths.get(via) ?? { path: field.path, fields: [] };
    entry.fields.push(field);
    eachPaths.set(via, entry);
  }
  if (eachPaths.size) {
    const origin = new Map(rows.map((r, i) => [r, search.rows[i] as PlatformObject]));
    for (const [via, { path, fields: group }] of eachPaths) {
      options.onProgress?.(`Following ${group[0]?.label ?? via}…`);
      const ends = new Map<PlatformObject, readonly PlatformObject[]>();
      await pool(search.rows, options.concurrency ?? limits.readConcurrency, async (obj) => {
        ends.set(obj, await endObjects(obj, path));
      });
      const next: Record<string, AttributeValue>[] = [];
      for (const r of all) {
        const objs = ends.get(origin.get(r) as PlatformObject) ?? [];
        const targets: (PlatformObject | null)[] = objs.length ? [...objs] : [null];
        for (const o of targets) {
          const copy: Record<string, AttributeValue> = { ...r, [eachKey(via)]: o?.id ?? null };
          for (const f of group) copy[f.id] = o ? (o.attributes[f.attribute as string] ?? null) : null;
          next.push(copy);
          origin.set(copy, origin.get(r) as PlatformObject);
        }
        if (next.length > MAX_SPLIT_ROWS) {
          throw new DatasetError([`Splitting by ${group[0]?.label ?? via} gives more than ${MAX_SPLIT_ROWS.toLocaleString('en')} rows; add a filter first`]);
        }
      }
      all = next;
    }
  }

  // 3. Calculated fields, in order; each one's type is learned from its values.
  const calcTypes = new Map<string, DataType>();
  for (const c of def.calculated) {
    const fieldsSoFar = describeDataset({ ...def, calculated: def.calculated.slice(0, def.calculated.indexOf(c)) }, schema, calcTypes).fields;
    const f = compileFormula(c.formula, typeMap(fieldsSoFar));
    let type: DataType | null = null;
    for (const r of all) {
      const v = f.evaluate((n) => r[n], ctx);
      r[c.id] = v;
      type ??= typeOfValue(v);
    }
    calcTypes.set(c.id, type ?? 'number');
  }
  const { fields } = describeDataset(def, schema, calcTypes);
  const types = typeMap(fields);

  // 4. Row filter.
  let kept: Row[] = all;
  if (def.rowFilter && def.rowFilter.trim()) {
    const f = compileFormula(def.rowFilter, types);
    kept = all.filter((r) => {
      const v = f.evaluate((n) => r[n], ctx);
      return v !== null && v !== false && v !== 0 && v !== '';
    });
  }

  // 5. Table: summary or individual rows.
  let table: ResultTable;
  if (def.measures.length || def.groupBy.length) {
    const measures = def.measures.length ? def.measures : [IMPLICIT_COUNT];
    const where = new Map<string, (row: Row) => AttributeValue>();
    for (const m of measures) {
      if (m.where && m.where.trim()) {
        const f = compileFormula(m.where, types);
        where.set(m.id, (row) => f.evaluate((n) => row[n], ctx));
      }
    }
    table = aggregate(kept, fields, { groupBy: def.groupBy, measures, ...(def.pivot ? { pivot: def.pivot } : {}), where });
  } else {
    table = rowTable(kept, fields, def.columns);
  }

  return {
    fields,
    rows: kept,
    table,
    fetched: search.rows.length,
    total: search.loaded,
    truncated: search.truncated || reader.incomplete,
    calls: lastId() - callsBefore,
  };
}
