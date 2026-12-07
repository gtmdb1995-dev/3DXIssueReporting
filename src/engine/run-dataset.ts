import type { ReadOnlyGateway } from '../api/gateway';
import type { AttributeValue, DataType, PlatformObject, SchemaResponse } from '../api/types';
import { aggregate, rowTable, type ResultTable, type Row } from './aggregate';
import { describeDataset, typeMap, type DatasetDef, type FieldInfo, type Measure } from './dataset';
import { expandOne } from './expand';
import { compileFormula, typeOfValue } from './formula';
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
  /** Objects fetched from the platform, and how many matched there in total. */
  readonly fetched: number;
  readonly total: number;
  readonly truncated: boolean;
  /** Calls made through the gateway for this run. */
  readonly calls: number;
}

export interface RunOptions {
  /** YYYY-MM-DD for today() in formulas. */
  readonly today: string;
  readonly maxRows?: number;
  readonly pageSize?: number;
  /** Parallel expand calls. */
  readonly concurrency?: number;
  readonly onProgress?: (message: string) => void;
  /**
   * Fetch every attribute, not only those the dataset uses. Boards need this: board filters and
   * drill-down columns may use any attribute.
   */
  readonly allAttributes?: boolean;
}

/** Every row carries its object's id and type under these keys (not valid field names, so no clash). */
export const ROW_ID = '$id';
export const ROW_TYPE = '$type';

const IMPLICIT_COUNT: Measure = { id: 'count', label: 'Count', op: 'count' };

async function pool<T>(items: readonly T[], limit: number, work: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const item = items[next++] as T;
      await work(item);
    }
  });
  await Promise.all(runners);
}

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

  options.onProgress?.(`Searching ${def.concept}…`);
  const search = await runSearch(
    gateway,
    { concept: def.concept, select, ...(def.filter ? { filter: def.filter } : {}), ...(def.orderBy ? { orderBy: def.orderBy } : {}) },
    { ...(options.maxRows ? { maxRows: options.maxRows } : {}), ...(options.pageSize ? { pageSize: options.pageSize } : {}) },
  );
  const rows: Record<string, AttributeValue>[] = search.rows.map((o) => ({ ...o.attributes, [ROW_ID]: o.id, [ROW_TYPE]: o.type }));

  // 2. Related fields: every (object, relationship, direction) is fetched once and shared.
  const cache = new Map<string, Promise<readonly PlatformObject[]>>();
  const expand = (obj: PlatformObject | { id: string; type: string }, relationship: string, direction: 'out' | 'in') => {
    const key = `${obj.type}|${obj.id}|${relationship}|${direction}`;
    let hit = cache.get(key);
    if (!hit) cache.set(key, (hit = expandOne(gateway, obj.type, obj.id, relationship, direction)));
    return hit;
  };
  for (const field of def.related) {
    options.onProgress?.(`Following ${field.label || field.id}…`);
    const values: AttributeValue[] = new Array(rows.length).fill(null);
    await pool(
      search.rows.map((o, i) => [o, i] as const),
      options.concurrency ?? 8,
      async ([obj, i]) => {
        let level: readonly PlatformObject[] = [obj];
        for (const step of field.path) {
          const next = new Map<string, PlatformObject>();
          for (const o of level) for (const r of await expand(o, step.relationship, step.direction)) next.set(r.id, r);
          level = [...next.values()];
        }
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

  // 3. Calculated fields, in order; each one's type is learned from its values.
  const calcTypes = new Map<string, DataType>();
  for (const c of def.calculated) {
    const fieldsSoFar = describeDataset({ ...def, calculated: def.calculated.slice(0, def.calculated.indexOf(c)) }, schema, calcTypes).fields;
    const f = compileFormula(c.formula, typeMap(fieldsSoFar));
    let type: DataType | null = null;
    for (const r of rows) {
      const v = f.evaluate((n) => r[n], ctx);
      r[c.id] = v;
      type ??= typeOfValue(v);
    }
    calcTypes.set(c.id, type ?? 'number');
  }
  const { fields } = describeDataset(def, schema, calcTypes);
  const types = typeMap(fields);

  // 4. Row filter.
  let kept: Row[] = rows;
  if (def.rowFilter && def.rowFilter.trim()) {
    const f = compileFormula(def.rowFilter, types);
    kept = rows.filter((r) => {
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
    total: search.total,
    truncated: search.truncated,
    calls: lastId() - callsBefore,
  };
}
