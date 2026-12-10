/**
 * DEVELOPER NOTE – running a dataset
 * A dataset = a root search + related fields + calculated fields. runDataset():
 *   1. searches the root objects (or uses the board's shared search);
 *   2. follows each relationship through the index, a level at a time, in batches;
 *   3. reads non-indexed classification attributes, only if used and within the cap;
 *   4. builds one row per object (or per related object, for "each") and computes formulas.
 * The result is plain rows + a field list, which visuals then aggregate.
 */
import type { AttributeValue, DataType, FilterNode, PlatformObject, SchemaResponse } from '../api/types';
import { aggregate, eachKey, ROW_ID, ROW_TYPE, rowTable, type ResultTable, type Row } from './aggregate';
import { ClassificationLimitError, classificationReads, newBudget, readClassifications, type ReadBudget } from './classification';
import { describeDataset, pathKey, targetOf, typeMap, type DatasetDef, type FieldInfo, type Measure, type RelationStep } from './dataset';
import { followViaIndex } from './expand';
import { compileFormula, typeOfValue } from './formula';
import type { Reader } from './reader';
import { attributeOf, isIndexed } from './schema';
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
  /** Calls made through the gateway for this run (answers from the cache are not counted). */
  readonly calls: number;
  /** Root attributes that were fetched; other attributes of the concept are empty in the rows. */
  readonly fetchedAttributes: readonly string[];
}

/**
 * The root search to run instead of the dataset's own: lets every visual of a board that counts
 * the same kind of object share one search (engine/board-plan.ts). The attributes it selects
 * must cover what the dataset uses; `filter` must only narrow to rows the dataset keeps anyway.
 */
export interface SharedSearch {
  readonly select: readonly string[];
  readonly filter?: FilterNode;
}

export interface RunOptions {
  /** YYYY-MM-DD for today() in formulas. */
  readonly today: string;
  readonly maxRows?: number;
  readonly pageSize?: number;
  /** Searches (relations) running at the same time. */
  readonly concurrency?: number;
  readonly onProgress?: (message: string) => void;
  /**
   * Root attributes to fetch besides those the dataset uses: board filters, drill-down columns
   * and the fields of the visuals on it.
   */
  readonly extraFields?: readonly string[];
  readonly search?: SharedSearch;
  /** Classification reads left for this refresh; a new budget per run when absent. */
  readonly budget?: ReadBudget;
}

export { ROW_ID, ROW_TYPE };

/** Splitting rows by related objects stops here, so a board cannot run the browser out of memory. */
export const MAX_SPLIT_ROWS = 50_000;

const IMPLICIT_COUNT: Measure = { id: 'count', label: 'Count', op: 'count' };

/**
 * Root attributes a dataset needs: those its formulas, columns, groups and measures use (plus
 * `extra`). A row view without chosen columns shows every indexed attribute; classification
 * attributes that are not indexed are only fetched when named, because each costs a database read.
 */
export function datasetSelect(def: DatasetDef, schema: SchemaResponse, extra: readonly string[] = []): string[] {
  const first = describeDataset(def, schema);
  const attributeIds = new Set(first.fields.filter((f) => f.source === 'attribute').map((f) => f.id));
  const used = new Set<string>(['name', ...extra]);
  const known = typeMap(first.fields);
  const addRefs = (src?: string) => {
    if (src && src.trim()) {
      try {
        for (const r of compileFormula(src, known).refs) used.add(r);
      } catch {
        /* reported by describeDataset */
      }
    }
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
  const showAll = def.measures.length === 0 && def.groupBy.length === 0 && def.columns.length === 0;
  if (showAll) {
    for (const id of attributeIds) if (isIndexed(attributeOf(schema, def.concept, id))) used.add(id);
  }
  return [...attributeIds].filter((id) => used.has(id));
}

/** Runs a dataset: search → related fields → calculated fields → row filter → table. */
export async function runDataset(
  gateway: Reader,
  schema: SchemaResponse,
  input: DatasetDef,
  options: RunOptions,
): Promise<DatasetResult> {
  try {
    return await run(gateway, schema, input, options);
  } catch (err) {
    if (err instanceof ClassificationLimitError) throw new DatasetError([err.message]);
    throw err;
  }
}

async function run(gateway: Reader, schema: SchemaResponse, input: DatasetDef, options: RunOptions): Promise<DatasetResult> {
  // A dataset is plain JSON: work on a copy, so UI state (e.g. reactive proxies) never reaches
  // the gateway, which refuses anything it cannot snapshot.
  const def = JSON.parse(JSON.stringify(input)) as DatasetDef;
  const first = describeDataset(def, schema);
  if (first.errors.length) throw new DatasetError(first.errors);
  const lastId = () => gateway.log.all().at(-1)?.id ?? 0;
  const callsBefore = lastId();
  const ctx = { today: options.today };
  const budget = options.budget ?? newBudget();
  const concurrency = options.concurrency ?? 2;

  // 1. Root search: only indexed attributes; the dataset's own filter (or the board's shared search).
  const own = datasetSelect(def, schema, options.extraFields ?? []);
  const wanted = options.search ? [...new Set([...options.search.select, ...own])] : own;
  const indexed = wanted.filter((a) => isIndexed(attributeOf(schema, def.concept, a)));
  const select = options.search ? [...new Set([...options.search.select.filter((a) => isIndexed(attributeOf(schema, def.concept, a))), ...indexed])].sort() : indexed;
  const filter = options.search ? options.search.filter : def.filter;

  options.onProgress?.(`Searching ${def.concept}…`);
  const search = await runSearch(
    gateway,
    { concept: def.concept, select, ...(filter ? { filter } : {}), ...(!options.search && def.orderBy ? { orderBy: def.orderBy } : {}) },
    { ...(options.maxRows ? { maxRows: options.maxRows } : {}), ...(options.pageSize ? { pageSize: options.pageSize } : {}) },
  );
  const rows: Record<string, AttributeValue>[] = search.rows.map((o) => ({ ...o.attributes, [ROW_ID]: o.id, [ROW_TYPE]: o.type }));

  // 1b. Classification attributes that are not indexed: one read per object, only those used.
  const rootReads = classificationReads(schema, def.concept, wanted);
  if (rootReads.length) {
    options.onProgress?.('Reading classifications…');
    const values = await readClassifications(gateway, schema, def.concept, search.rows.map((o) => o.id), rootReads, budget);
    rows.forEach((r) => Object.assign(r, values.get(String(r[ROW_ID])) ?? {}));
  }

  // 2. Related fields, through the index: every step is one search per batch of objects, and an
  // (object, relationship, direction) is followed once per run, whichever field needs it.
  const needs = new Map<string, Set<string>>();
  for (const field of def.related) {
    const end = targetOf(schema, def.concept, field.path);
    if (typeof end !== 'string') continue;
    const set = needs.get(end) ?? new Set<string>(['name']);
    if (field.attribute) set.add(field.attribute);
    needs.set(end, set);
  }
  const selectFor = (concept: string) => [...(needs.get(concept) ?? ['name'])].filter((a) => isIndexed(attributeOf(schema, concept, a))).sort();
  const links = new Map<string, readonly PlatformObject[]>();
  const linkKey = (id: string, step: RelationStep) => `${step.relationship}|${step.direction}|${id}`;
  const conceptAfter = (path: readonly RelationStep[], n: number) => targetOf(schema, def.concept, path.slice(0, n)) as string;
  const prefetch = async (path: readonly RelationStep[]) => {
    let level: PlatformObject[] = [...search.rows];
    for (let i = 0; i < path.length; i++) {
      const step = path[i] as RelationStep;
      const missing = [...new Set(level.map((o) => o.id))].filter((id) => !links.has(linkKey(id, step)));
      if (missing.length) {
        const found = await followViaIndex(gateway, schema, missing, step.relationship, step.direction, selectFor(conceptAfter(path, i + 1)), { concurrency });
        for (const [id, objs] of found) links.set(linkKey(id, step), objs);
      }
      const next = new Map<string, PlatformObject>();
      for (const o of level) for (const r of links.get(linkKey(o.id, step)) ?? []) next.set(r.id, r);
      level = [...next.values()];
    }
  };
  const endObjects = (obj: PlatformObject, path: readonly RelationStep[]): PlatformObject[] => {
    let level: PlatformObject[] = [obj];
    for (const step of path) {
      const next = new Map<string, PlatformObject>();
      for (const o of level) for (const r of links.get(linkKey(o.id, step)) ?? []) next.set(r.id, r);
      level = [...next.values()];
    }
    return level;
  };
  // Classification values of related objects (not indexed), read once per object.
  const classValues = new Map<string, Record<string, AttributeValue>>();
  const valueOf = (o: PlatformObject, attribute: string): AttributeValue => classValues.get(o.id)?.[attribute] ?? o.attributes[attribute] ?? null;
  const seenPaths = new Set<string>();
  for (const field of def.related) {
    const key = pathKey(field.path);
    if (!seenPaths.has(key)) {
      seenPaths.add(key);
      options.onProgress?.(`Following ${field.label || field.id}…`);
      await prefetch(field.path);
    }
    const end = conceptAfter(field.path, field.path.length);
    const reads = field.attribute ? classificationReads(schema, end, [field.attribute]) : [];
    if (reads.length) {
      const ids = [...new Set(search.rows.flatMap((o) => endObjects(o, field.path).map((x) => x.id)))].filter((id) => !(classValues.get(id) && reads.every((a) => a in (classValues.get(id) ?? {}))));
      const values = await readClassifications(gateway, schema, end, ids, reads, budget);
      for (const [id, v] of values) classValues.set(id, { ...(classValues.get(id) ?? {}), ...v });
    }
  }

  for (const field of def.related) {
    if (field.output === 'each') continue;
    const values: AttributeValue[] = search.rows.map((obj) => {
      const level = endObjects(obj, field.path);
      if (field.output === 'count') return level.length;
      if (field.output === 'exists') return level.length > 0;
      const vals = level.map((o) => valueOf(o, field.attribute as string)).filter((v) => v !== null && v !== '');
      return field.output === 'first' ? (vals[0] ?? null) : [...new Set(vals.map(String))].join(', ') || null;
    });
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
      const ends = new Map<PlatformObject, readonly PlatformObject[]>(search.rows.map((obj) => [obj, endObjects(obj, path)]));
      const next: Record<string, AttributeValue>[] = [];
      for (const r of all) {
        const objs = ends.get(origin.get(r) as PlatformObject) ?? [];
        const targets: (PlatformObject | null)[] = objs.length ? [...objs] : [null];
        for (const o of targets) {
          const copy: Record<string, AttributeValue> = { ...r, [eachKey(via)]: o?.id ?? null };
          for (const f of group) copy[f.id] = o ? valueOf(o, f.attribute as string) : null;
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
    total: search.total,
    truncated: search.truncated,
    calls: lastId() - callsBefore,
    fetchedAttributes: [...new Set([...select, ...rootReads])],
  };
}
