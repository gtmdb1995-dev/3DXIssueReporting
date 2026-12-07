/**
 * Visuals: what a board shows of a dataset's rows. Pure functions; the UI draws the result.
 * A visual groups and measures the dataset's rows itself (with the same aggregate as datasets),
 * so board filters and cross-filters can be applied before counting.
 */
import type { AttributeValue, DataType } from '../api/types';
import { aggregate, bucketOf, EMPTY_KEY, ROW_ID, rowTable, type ResultTable, type Row } from './aggregate';
import { ID_RE, typeMap, type Bucket, type FieldInfo, type GroupField, type Measure } from './dataset';
import { compileFormula, FormulaError, truthy } from './formula';
import type { ReportSpec } from './report';

export type VisualKind = 'kpi' | 'bar' | 'stackedBar' | 'line' | 'donut' | 'table' | 'pivot';
export const VISUAL_KINDS: readonly VisualKind[] = ['kpi', 'bar', 'stackedBar', 'line', 'donut', 'table', 'pivot'];
export const CHART_KINDS: readonly VisualKind[] = ['bar', 'stackedBar', 'line', 'donut'];

/** Width on the board: a quarter, a third, half or the full width. */
export type VisualSize = 's' | 'm' | 'l' | 'xl';
export const VISUAL_SIZES: readonly VisualSize[] = ['s', 'm', 'l', 'xl'];

export interface SortSpec {
  readonly field: string;
  readonly direction: 'asc' | 'desc';
}

export interface VisualDef {
  readonly id: string;
  readonly title: string;
  readonly kind: VisualKind;
  /** Id of the dataset whose rows it shows. */
  readonly dataset: string;
  /** Charts: the first grouping is the category axis (or donut slices). */
  readonly groupBy: readonly GroupField[];
  readonly measures: readonly Measure[];
  /** Charts: one series per value of this field (stacked for stackedBar). Pivot: the columns. */
  readonly pivot?: GroupField;
  /** Table: columns to show (empty = all). */
  readonly columns: readonly string[];
  /** Formula; only rows where it is true are shown or counted. */
  readonly where?: string;
  /** Table: sort and maximum number of rows. */
  readonly sort?: SortSpec;
  readonly limit?: number;
  readonly size: VisualSize;
  /**
   * Set for visuals built in the report editor: the wells. groupBy, measures, pivot, columns and
   * where are then derived from them (see compileReport); dataset is "" or the root dataset.
   */
  readonly report?: ReportSpec;
}

/** A board filter or cross-filter: keep rows whose (bucketed) value is one of these keys. */
export interface ActiveFilter {
  readonly field: string;
  readonly bucket?: Bucket;
  readonly values: readonly string[];
  /** A cross-filter does not filter the visual it came from. */
  readonly sourceVisual?: string;
}

export interface ChartSeries {
  readonly id: string;
  readonly label: string;
  readonly measureId: string;
  /** Set when the series is one value of the pivot field. */
  readonly pivotKey?: string;
  readonly values: readonly (number | null)[];
}

interface Base {
  /** Rows after filters and the visual's own condition: what a drill-down starts from. */
  readonly rows: readonly Row[];
  /** The numbers behind the visual, for CSV/XLSX export. */
  readonly table: ResultTable;
  /** Filters that apply to this visual, and those skipped because the dataset lacks the field. */
  readonly applied: readonly string[];
  readonly skipped: readonly string[];
}
export interface KpiData extends Base {
  readonly kind: 'kpi';
  readonly value: AttributeValue;
  readonly label: string;
  readonly dataType: DataType;
}
export interface ChartData extends Base {
  readonly kind: 'chart';
  readonly chart: 'bar' | 'stackedBar' | 'line' | 'donut';
  /** Category keys (as grouped) in display order. */
  readonly categories: readonly string[];
  readonly categoryLabel: string;
  readonly series: readonly ChartSeries[];
}
export interface TableData extends Base {
  readonly kind: 'table' | 'pivot';
  /** For a row table: the row each table line came from (to drill into it). */
  readonly lineRows?: readonly Row[];
  readonly truncated: boolean;
}
export type VisualData = KpiData | ChartData | TableData;

/** One clicked point: a category, optionally one series. */
export interface DrillPoint {
  readonly category?: string;
  readonly measureId?: string;
  readonly pivotKey?: string;
}

export const DEFAULT_TABLE_LIMIT = 200;
export const MAX_TABLE_LIMIT = 5000;

/** Checks a visual against its dataset's fields. Returns readable problems (empty = fine). */
export function describeVisual(v: VisualDef, fields: readonly FieldInfo[] | undefined): string[] {
  const what = `"${v.title || v.id}"`;
  const errors: string[] = [];
  if (!ID_RE.test(v.id)) errors.push(`${what}: invalid id "${v.id}"`);
  if (!VISUAL_KINDS.includes(v.kind)) return [...errors, `${what}: unknown visual type "${String(v.kind)}"`];
  if (!VISUAL_SIZES.includes(v.size)) errors.push(`${what}: unknown size "${String(v.size)}"`);
  if (!fields) return [...errors, `${what}: dataset "${v.dataset}" not found`];
  const known = typeMap(fields);
  const field = (id: string | undefined, where: string) => {
    if (id !== undefined && !known.has(id)) errors.push(`${what}: ${where}: unknown field "${id}"`);
  };
  const formula = (src: string | undefined, where: string) => {
    if (src === undefined || !src.trim()) return;
    try {
      compileFormula(src, known);
    } catch (err) {
      errors.push(`${what}: ${where}: ${err instanceof FormulaError ? err.message : String(err)}`);
    }
  };
  formula(v.where, 'condition');
  v.groupBy.forEach((g) => field(g.field, 'group by'));
  field(v.pivot?.field, 'series');
  v.columns.forEach((c) => field(c, 'columns'));
  field(v.sort?.field, 'sort');
  const ids = new Set<string>();
  for (const m of v.measures) {
    if (ids.has(m.id)) errors.push(`${what}: value "${m.label}" is used twice`);
    ids.add(m.id);
    if (m.op !== 'count' && !m.field) errors.push(`${what}: value "${m.label}": pick a field`);
    field(m.field, `value "${m.label}"`);
    field(m.dateField, `value "${m.label}"`);
    formula(m.where, `value "${m.label}"`);
  }
  if (v.limit !== undefined && (!Number.isInteger(v.limit) || v.limit < 1 || v.limit > MAX_TABLE_LIMIT)) {
    errors.push(`${what}: show 1 to ${MAX_TABLE_LIMIT} rows`);
  }

  const needMeasure = () => v.measures.length === 0 && errors.push(`${what}: add a value to show`);
  switch (v.kind) {
    case 'kpi':
      needMeasure();
      if (v.groupBy.length) errors.push(`${what}: a KPI tile shows one number; remove the grouping`);
      break;
    case 'bar':
    case 'stackedBar':
    case 'line':
    case 'donut':
      needMeasure();
      if (v.groupBy.length !== 1) errors.push(`${what}: a chart needs exactly one grouping (its categories)`);
      if (v.kind === 'donut' && (v.measures.length > 1 || v.pivot)) errors.push(`${what}: a donut shows one value and no series`);
      if (v.pivot && v.measures.length > 1) errors.push(`${what}: use either several values or series per field, not both`);
      break;
    case 'pivot':
      needMeasure();
      if (v.groupBy.length === 0) errors.push(`${what}: a pivot table needs at least one grouping (its rows)`);
      break;
    case 'table':
      if (v.measures.length || v.groupBy.length) errors.push(`${what}: a table shows rows; remove groupings and values`);
      break;
  }
  return errors;
}

type Cond = (row: Row) => boolean;
function compileCond(src: string | undefined, known: Map<string, DataType>, today: string): Cond | undefined {
  if (src === undefined || !src.trim()) return undefined;
  const f = compileFormula(src, known);
  return (row) => truthy(f.evaluate((n) => row[n], { today }) as never);
}

function compare(a: AttributeValue, b: AttributeValue): number {
  if (a === b) return 0;
  if (a === null || a === '') return 1; // empty last
  if (b === null || b === '') return -1;
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  return String(a) < String(b) ? -1 : 1;
}

/** Applies board filters and cross-filters (those whose field the dataset has). */
export function applyFilters(
  rows: readonly Row[],
  fields: readonly FieldInfo[],
  filters: readonly ActiveFilter[],
  visualId?: string,
): { rows: Row[]; applied: string[]; skipped: string[] } {
  const known = new Set(fields.map((f) => f.id));
  const active = filters.filter((f) => f.values.length > 0 && (f.sourceVisual === undefined || f.sourceVisual !== visualId));
  const use = active.filter((f) => known.has(f.field));
  const skipped = active.filter((f) => !known.has(f.field)).map((f) => f.field);
  const sets = use.map((f) => ({ f, keys: new Set(f.values) }));
  return {
    rows: rows.filter((r) => sets.every(({ f, keys }) => keys.has(bucketOf(r[f.field] ?? null, f.bucket)))),
    applied: use.map((f) => f.field),
    skipped,
  };
}

export interface ComputeOptions {
  readonly today: string;
  readonly filters?: readonly ActiveFilter[];
}

/** Computes what a visual shows. Call describeVisual first; this throws on an invalid visual. */
export function computeVisual(v: VisualDef, input: { rows: readonly Row[]; fields: readonly FieldInfo[] }, opts: ComputeOptions): VisualData {
  const problems = describeVisual(v, input.fields);
  if (problems.length) throw new Error(problems.join('\n'));
  const known = typeMap(input.fields);
  const { rows: filtered, applied, skipped } = applyFilters(input.rows, input.fields, opts.filters ?? [], v.id);
  const cond = compileCond(v.where, known, opts.today);
  const rows = cond ? filtered.filter(cond) : filtered;
  const base = { rows, applied, skipped };

  if (v.kind === 'table') {
    let lineRows = [...rows];
    if (v.sort) {
      const { field, direction } = v.sort;
      const sign = direction === 'desc' ? -1 : 1;
      lineRows.sort((a, b) => {
        const av = a[field] ?? null;
        const bv = b[field] ?? null;
        if (av === null || av === '' || bv === null || bv === '') return compare(av, bv);
        return sign * compare(av, bv);
      });
    }
    const limit = v.limit ?? DEFAULT_TABLE_LIMIT;
    const truncated = lineRows.length > limit;
    lineRows = lineRows.slice(0, limit);
    return { kind: 'table', ...base, table: rowTable(lineRows, input.fields, v.columns), lineRows, truncated };
  }

  const where = new Map<string, (row: Row) => AttributeValue>();
  for (const m of v.measures) {
    const c = compileCond(m.where, known, opts.today);
    if (c) where.set(m.id, c);
  }
  const isChart = CHART_KINDS.includes(v.kind);
  const table = aggregate(rows, input.fields, {
    groupBy: v.groupBy,
    measures: v.measures,
    ...(v.pivot && v.kind !== 'donut' ? { pivot: v.pivot } : {}),
    where,
  });

  if (v.kind === 'pivot') return { kind: 'pivot', ...base, table, truncated: false };

  if (v.kind === 'kpi') {
    const m = v.measures[0] as Measure;
    const col = table.columns.findIndex((c) => c.id === m.id);
    return {
      kind: 'kpi',
      ...base,
      table,
      value: table.rows[0]?.[col] ?? null,
      label: m.label,
      dataType: table.columns[col]?.dataType ?? 'number',
    };
  }

  if (!isChart) throw new Error(`Unknown visual type ${v.kind}`);
  const g = v.groupBy[0] as GroupField;
  const categories = table.rows.map((r) => keyOf(r[0] ?? null));
  const series: ChartSeries[] = [];
  table.columns.forEach((c, i) => {
    if (c.role !== 'measure' || c.id.endsWith(':total')) return;
    const [measureId, pivotKey] = c.id.includes(':') ? [c.id.slice(0, c.id.indexOf(':')), c.id.slice(c.id.indexOf(':') + 1)] : [c.id, undefined];
    series.push({
      id: c.id,
      label: c.label,
      measureId,
      ...(pivotKey === undefined ? {} : { pivotKey }),
      values: table.rows.map((r) => {
        const val = r[i] ?? null;
        return typeof val === 'number' ? val : null;
      }),
    });
  });
  return {
    kind: 'chart',
    chart: v.kind as ChartData['chart'],
    ...base,
    table,
    categories,
    categoryLabel: table.columns[0]?.label ?? g.field,
    series,
  };
}

/** The group key of a value as it appears in a result table (null → "(empty)"). */
function keyOf(v: AttributeValue): string {
  return v === null ? EMPTY_KEY : String(v);
}

/**
 * The rows behind one clicked point: same category (and, for a series, the same pivot value and
 * the value's own condition). A value placed in time by another date uses that date.
 */
export function drillRows(v: VisualDef, data: VisualData, fields: readonly FieldInfo[], point: DrillPoint, today: string): Row[] {
  const known = typeMap(fields);
  const g = v.groupBy[0];
  const m = point.measureId ? v.measures.find((x) => x.id === point.measureId) : undefined;
  const cond = compileCond(m?.where, known, today);
  // Rows split by related objects repeat their object: list each object once.
  const seen = new Set<string>();
  return data.rows.filter((r) => {
    const id = r[ROW_ID];
    if (typeof id === 'string') {
      if (seen.has(id)) return false;
    }
    const keep = matches(r);
    if (keep && typeof id === 'string') seen.add(id);
    return keep;
  });
  function matches(r: Row): boolean {
    if (point.category !== undefined && g) {
      const field = m?.dateField && g.bucket ? m.dateField : g.field;
      if (bucketOf(r[field] ?? null, g.bucket) !== point.category) return false;
    }
    if (point.pivotKey !== undefined && v.pivot && bucketOf(r[v.pivot.field] ?? null, v.pivot.bucket) !== point.pivotKey) return false;
    return cond ? cond(r) : true;
  }
}

/** Distinct (bucketed) values of a field over several row sets, for a board filter's choices. */
export function valuesOf(field: string, sets: readonly { rows: readonly Row[]; fields: readonly FieldInfo[] }[], bucket?: Bucket): string[] {
  const seen = new Set<string>();
  let info: FieldInfo | undefined;
  for (const s of sets) {
    const f = s.fields.find((x) => x.id === field);
    if (!f) continue;
    info ??= f;
    for (const r of s.rows) seen.add(bucketOf(r[field] ?? null, bucket));
  }
  const order = info?.values ? new Map(info.values.map((x, i) => [x, i])) : null;
  return [...seen].sort((a, b) => {
    if (a === EMPTY_KEY) return 1;
    if (b === EMPTY_KEY) return -1;
    if (order?.has(a) && order.has(b)) return (order.get(a) as number) - (order.get(b) as number);
    if (info?.dataType === 'number') return Number(a) - Number(b);
    return a < b ? -1 : a > b ? 1 : 0;
  });
}

/** Default width of a visual type: KPI tiles a quarter, tables full width, charts half. */
export function defaultSize(kind: VisualKind): VisualSize {
  return kind === 'kpi' ? 's' : kind === 'table' || kind === 'pivot' ? 'xl' : 'l';
}

/** A new visual with sensible defaults for its type. */
export function newVisual(id: string, kind: VisualKind, dataset: string, fields: readonly FieldInfo[]): VisualDef {
  const cat = fields.find((f) => f.dataType === 'enum') ?? fields.find((f) => f.dataType === 'person') ?? fields[0];
  const count: Measure = { id: 'count', label: 'Count', op: 'count' };
  const grouped = kind !== 'kpi' && kind !== 'table' && cat;
  return {
    id,
    title: kind === 'kpi' ? 'Count' : 'New visual',
    kind,
    dataset,
    groupBy: grouped ? [{ field: cat.id, ...(cat.dataType === 'date' ? { bucket: 'month' as const } : {}) }] : [],
    measures: kind === 'table' ? [] : [count],
    columns: [],
    size: defaultSize(kind),
  };
}
