/**
 * Visuals: what a board shows of a dataset's rows. Pure functions; the UI draws the result.
 * A visual groups and measures the dataset's rows itself (with the same aggregate as datasets),
 * so board filters and cross-filters can be applied before counting.
 */
import type { AttributeValue, DataType } from '../api/types';
import { aggregate, bucketEnd, bucketOf, EMPTY_KEY, ROW_ID, rowTable, timeline, type ResultTable, type Row } from './aggregate';
import { ID_RE, typeMap, type Bucket, type FieldInfo, type GroupField, type Measure } from './dataset';
import { compileFormula, FormulaError, truthy } from './formula';
import { filterFormula, REPORT_FILTER_OPS, type ReportFilter } from './filters';
import type { ReportSpec } from './report';

// ==============================================================================================
// VISUALS: definition, checks and computation of what a board shows.
// This file is organised in modules; each starts with a MODULE banner that says what it does.
//
//    1. VISUAL DEFINITION
//    2. COMPUTED DATA
//    3. CHECKS
//    4. COMPUTING A VISUAL
//    5. STATUS AND HIGHLIGHTS
//    6. DRILL-DOWN
//    7. BURN DOWN
//    8. FILTER VALUES AND NEW VISUALS
// ==============================================================================================

// ==============================================================================================
// MODULE 1 · VISUAL DEFINITION
// What a visual is: kind, size, KPI target, burn down, highlights, Top N, sort, and the
// VisualDef saved in a board.
// ==============================================================================================
export type VisualKind = 'kpi' | 'bar' | 'stackedBar' | 'line' | 'donut' | 'table' | 'pivot' | 'burndown';
export const VISUAL_KINDS: readonly VisualKind[] = ['kpi', 'bar', 'stackedBar', 'line', 'donut', 'table', 'pivot', 'burndown'];
export const CHART_KINDS: readonly VisualKind[] = ['bar', 'stackedBar', 'line', 'donut'];

/** Width on the board: a quarter, a third, half or the full width. */
export type VisualSize = 's' | 'm' | 'l' | 'xl';
export const VISUAL_SIZES: readonly VisualSize[] = ['s', 'm', 'l', 'xl'];

/** Status levels (shown with an icon and a word, never colour alone). */
export type Level = 'warning' | 'critical';
export const LEVELS: readonly Level[] = ['warning', 'critical'];

/** KPI target: which way is better, and from which value the tile warns or turns critical. */
export interface KpiTarget {
  readonly better: 'higher' | 'lower';
  readonly warning?: number;
  readonly critical?: number;
}

/**
 * Burn down: how many objects were still open at the end of each period, from the first start
 * date up to today. Open at a day = started on or before it, and not done yet on that day.
 */
export interface BurndownSpec {
  /** Date the work starts, e.g. created. */
  readonly start: string;
  /** Date the work is done, e.g. closedDate; empty = still open. */
  readonly end: string;
  readonly bucket?: Bucket;
  /** Optional first day shown (YYYY-MM-DD); default: the first start date. */
  readonly from?: string;
}
export const BURNDOWN_BUCKETS: readonly Bucket[] = ['day', 'week', 'month'];
export const MAX_BURNDOWN_POINTS = 400;

/** Table rule: cells of `field` (or the row's first cell when the field is not shown) where the filter holds get a level. */
export interface Highlight extends ReportFilter {
  readonly level: Level;
}

/** Visual types that can show the top N categories plus "Other". */
export const TOP_KINDS: readonly VisualKind[] = ['bar', 'stackedBar', 'donut'];
export const MAX_TOP = 50;
export const MAX_HIGHLIGHTS = 10;
/** The category that holds everything outside the top N. */
export const OTHER_KEY = '(other)';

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
  /** Drill-through: clicking a point opens this tab, filtered to the objects behind the point. */
  readonly drillTo?: string;
  /** Bar, stacked bar, donut: show the N largest categories and put the rest in "Other". */
  readonly top?: number;
  /** KPI: target levels. */
  readonly target?: KpiTarget;
  /** Table: cell highlight rules. */
  readonly highlights?: readonly Highlight[];
  /** Burn down: the start and done dates (kind "burndown" only). */
  readonly burndown?: BurndownSpec;
}

// ==============================================================================================
// MODULE 2 · COMPUTED DATA
// What a computed visual gives the UI: a KPI value, chart series, a table or pivot, the filters
// applied, and a clicked point.
// ==============================================================================================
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
  /** Set when the visual has a target and the value is a number. */
  readonly status?: Level | 'good';
}
export interface ChartData extends Base {
  readonly kind: 'chart';
  readonly chart: 'bar' | 'stackedBar' | 'line' | 'donut';
  /** Category keys (as grouped) in display order. */
  readonly categories: readonly string[];
  readonly categoryLabel: string;
  readonly series: readonly ChartSeries[];
  /** With Top N: the category keys folded into "Other" (OTHER_KEY). */
  readonly otherKeys?: readonly string[];
}
export interface TableData extends Base {
  readonly kind: 'table' | 'pivot';
  /** For a row table: the row each table line came from (to drill into it). */
  readonly lineRows?: readonly Row[];
  readonly truncated: boolean;
  /** Row table with highlights: a level (or null) per table row and column. */
  readonly levels?: readonly (readonly (Level | null)[])[];
}
export type VisualData = KpiData | ChartData | TableData;

/** One clicked point: a category, optionally one series. */
export interface DrillPoint {
  readonly category?: string;
  readonly measureId?: string;
  readonly pivotKey?: string;
}

// ==============================================================================================
// MODULE 3 · CHECKS
// Table row limits and describeVisual: readable problems before a visual is computed.
// ==============================================================================================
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

  if (v.top !== undefined) {
    if (!TOP_KINDS.includes(v.kind)) errors.push(`${what}: "Top" works on bar, stacked bar and donut charts`);
    else if (!Number.isInteger(v.top) || v.top < 1 || v.top > MAX_TOP) errors.push(`${what}: "Top" must be 1 to ${MAX_TOP}`);
  }
  if (v.target) {
    const t = v.target;
    if (v.kind !== 'kpi') errors.push(`${what}: a target works on KPI tiles only`);
    if (t.better !== 'higher' && t.better !== 'lower') errors.push(`${what}: target: say whether higher or lower is better`);
    for (const [k, n] of [['warning', t.warning], ['critical', t.critical]] as const) {
      if (n !== undefined && !Number.isFinite(n)) errors.push(`${what}: target: the ${k} level must be a number`);
    }
    if (t.warning !== undefined && t.critical !== undefined) {
      const wrong = t.better === 'lower' ? t.warning > t.critical : t.warning < t.critical;
      if (wrong) errors.push(`${what}: target: the warning level must come before the critical level (${t.better} is better)`);
    }
  }
  if (v.highlights?.length) {
    if (v.kind !== 'table') errors.push(`${what}: highlights work on tables only`);
    if (v.highlights.length > MAX_HIGHLIGHTS) errors.push(`${what}: at most ${MAX_HIGHLIGHTS} highlight rules`);
    for (const h of v.highlights) {
      field(h.field, 'highlight');
      if (!REPORT_FILTER_OPS.includes(h.op)) errors.push(`${what}: highlight: unknown rule "${String(h.op)}"`);
      if (!LEVELS.includes(h.level)) errors.push(`${what}: highlight: unknown level "${String(h.level)}"`);
    }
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
    case 'burndown': {
      const b = v.burndown;
      if (!b) {
        errors.push(`${what}: a burn down needs a start date and a done date`);
        break;
      }
      for (const [id, name] of [[b.start, 'start date'], [b.end, 'done date']] as const) {
        if (!known.has(id)) errors.push(`${what}: ${name}: unknown field "${id}"`);
        else if (known.get(id) !== 'date') errors.push(`${what}: ${name}: "${id}" is not a date`);
      }
      if (b.bucket !== undefined && !BURNDOWN_BUCKETS.includes(b.bucket)) errors.push(`${what}: a burn down goes per day, week or month`);
      if (b.from !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(b.from)) errors.push(`${what}: "from" must be a date (YYYY-MM-DD)`);
      if (v.groupBy.length) errors.push(`${what}: a burn down has a time line; remove the grouping`);
      break;
    }
  }
  if (v.burndown && v.kind !== 'burndown') errors.push(`${what}: start and done dates work on a burn down only`);
  return errors;
}

// ==============================================================================================
// MODULE 4 · COMPUTING A VISUAL
// Applies board filters and the chart selection, then groups and measures the rows into KPI,
// chart, table or pivot data; Top N.
// ==============================================================================================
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
  // A filter on ROW_ID (drill-through) keeps exactly the given objects; every dataset has it.
  const has = (f: ActiveFilter) => f.field === ROW_ID || known.has(f.field);
  const use = active.filter(has);
  const skipped = active.filter((f) => !has(f)).map((f) => f.field);
  const sets = use.map((f) => ({ f, keys: new Set(f.values) }));
  const keyOfRow = (r: Row, f: ActiveFilter) => (f.field === ROW_ID ? String(r[ROW_ID] ?? '') : bucketOf(r[f.field] ?? null, f.bucket));
  return {
    rows: rows.filter((r) => sets.every(({ f, keys }) => keys.has(keyOfRow(r, f)))),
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

  if (v.kind === 'burndown') return burndownData(v, rows, input.fields, opts.today, base);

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
    const table = rowTable(lineRows, input.fields, v.columns);
    const levels = highlightLevels(v, table, lineRows, known, opts.today);
    return { kind: 'table', ...base, table, lineRows, truncated, ...(levels ? { levels } : {}) };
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
      ...withStatus(table.rows[0]?.[col] ?? null, v.target),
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
  const chartData: ChartData = {
    kind: 'chart',
    chart: v.kind as ChartData['chart'],
    ...base,
    table,
    categories,
    categoryLabel: table.columns[0]?.label ?? g.field,
    series,
  };
  return v.top !== undefined && TOP_KINDS.includes(v.kind) ? topN(chartData, v.top, v.measures.every((m) => m.op === 'count' || m.op === 'sum')) : chartData;
}

/**
 * Keeps the N categories with the largest total (over all series, ties in the original order),
 * largest first, and adds one "Other" category with the sum of the rest. Sums are only right for
 * additive values (count, sum); for other values "Other" is left empty.
 */
export function topN(data: ChartData, n: number, additive = true): ChartData {
  if (data.categories.length <= n) return data;
  const total = (i: number) => data.series.reduce((sum, s) => sum + (s.values[i] ?? 0), 0);
  const order = data.categories.map((_, i) => i).sort((a, b) => total(b) - total(a) || a - b);
  const keep = order.slice(0, n);
  const rest = order.slice(n);
  return {
    ...data,
    categories: [...keep.map((i) => data.categories[i] as string), OTHER_KEY],
    series: data.series.map((s) => ({
      ...s,
      values: [...keep.map((i) => s.values[i] ?? null), additive ? rest.reduce((sum, i) => sum + (s.values[i] ?? 0), 0) : null],
    })),
    otherKeys: rest.map((i) => data.categories[i] as string),
  };
}

// ==============================================================================================
// MODULE 5 · STATUS AND HIGHLIGHTS
// The KPI status against its target, and the warning or critical level of table cells.
// ==============================================================================================
/** The KPI status for a value and a target (none without a number or a level). */
export function kpiStatus(value: AttributeValue, t: KpiTarget | undefined): Level | 'good' | undefined {
  if (!t || typeof value !== 'number' || (t.warning === undefined && t.critical === undefined)) return undefined;
  const reached = (level: number | undefined) => level !== undefined && (t.better === 'lower' ? value >= level : value <= level);
  if (reached(t.critical)) return 'critical';
  if (reached(t.warning)) return 'warning';
  return 'good';
}
function withStatus(value: AttributeValue, t: KpiTarget | undefined): { status?: Level | 'good' } {
  const status = kpiStatus(value, t);
  return status ? { status } : {};
}

/** Per table line and column: the strongest level of the highlight rules that hold. */
function highlightLevels(
  v: VisualDef,
  table: ResultTable,
  lines: readonly Row[],
  known: Map<string, DataType>,
  today: string,
): (Level | null)[][] | undefined {
  const rules = (v.highlights ?? []).flatMap((h) => {
    const dataType = known.get(h.field);
    const src = dataType ? filterFormula(h, { id: h.field, dataType }) : undefined;
    const cond = compileCond(src, known, today);
    if (!cond) return [];
    const col = table.columns.findIndex((c) => c.id === h.field);
    return [{ cond, col: col >= 0 ? col : 0, level: h.level }];
  });
  if (!rules.length) return undefined;
  return lines.map((row) => {
    const out: (Level | null)[] = table.columns.map(() => null);
    for (const r of rules) if (r.cond(row) && out[r.col] !== 'critical') out[r.col] = r.level;
    return out;
  });
}

// ==============================================================================================
// MODULE 6 · DRILL-DOWN
// The rows behind a clicked chart point or table cell.
// ==============================================================================================
/** The group key of a value as it appears in a result table (null → "(empty)"). */
function keyOf(v: AttributeValue): string {
  return v === null ? EMPTY_KEY : String(v);
}

/**
 * The rows behind one clicked point: same category (and, for a series, the same pivot value and
 * the value's own condition). A value placed in time by another date uses that date.
 */
export function drillRows(v: VisualDef, data: VisualData, fields: readonly FieldInfo[], point: DrillPoint, today: string): Row[] {
  if (v.kind === 'burndown' && v.burndown) {
    // The objects still open at the end of the clicked period (and in the clicked line).
    const b = v.burndown;
    const day = point.category === undefined ? today : minIso(bucketEnd(point.category, b.bucket ?? 'week'), today);
    const seen = new Set<string>();
    return data.rows.filter((r) => {
      if (!openAt(r, b, day)) return false;
      if (point.pivotKey !== undefined && v.pivot && bucketOf(r[v.pivot.field] ?? null, v.pivot.bucket) !== point.pivotKey) return false;
      const id = String(r[ROW_ID] ?? '');
      if (seen.has(id)) return false;
      seen.add(id);
      return true;
    });
  }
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
      const key = bucketOf(r[field] ?? null, g.bucket);
      const other = point.category === OTHER_KEY && data.kind === 'chart' && data.otherKeys;
      if (other ? !other.includes(key) : key !== point.category) return false;
    }
    if (point.pivotKey !== undefined && v.pivot && bucketOf(r[v.pivot.field] ?? null, v.pivot.bucket) !== point.pivotKey) return false;
    return cond ? cond(r) : true;
  }
}

// ==============================================================================================
// MODULE 7 · BURN DOWN
// How many objects are still open, period by period, up to today.
// ==============================================================================================
const minIso = (a: string, b: string) => (a < b ? a : b);
const isoOf = (v: AttributeValue) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : undefined);

/** Started on or before `day`, and not done on that day yet. */
function openAt(r: Row, b: BurndownSpec, day: string): boolean {
  const start = isoOf(r[b.start] ?? null);
  if (!start || start > day) return false;
  const end = isoOf(r[b.end] ?? null);
  return !end || end > day;
}

/** The burn down line(s): one value per period, one line per value of the "one line per" field. */
function burndownData(v: VisualDef, rows: readonly Row[], fieldList: readonly FieldInfo[], today: string, base: { rows: readonly Row[]; applied: readonly string[]; skipped: readonly string[] }): ChartData {
  const b = v.burndown as BurndownSpec;
  const bucket = b.bucket ?? 'week';
  const starts = rows.map((r) => isoOf(r[b.start] ?? null)).filter((s): s is string => !!s && s <= today);
  const first = b.from ?? starts.reduce((m, s) => (s < m ? s : m), today);
  // Keep the newest periods when the time line would be too long to read.
  const categories = first <= today ? timeline(first, today, bucket).slice(-MAX_BURNDOWN_POINTS) : [];
  const ends = categories.map((k) => minIso(bucketEnd(k, bucket), today));

  const groups = new Map<string, Row[]>();
  for (const r of rows) {
    const key = v.pivot ? bucketOf(r[v.pivot.field] ?? null, v.pivot.bucket) : '';
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  const fields = new Map(fieldList.map((f) => [f.id, f]));
  const pivotField = v.pivot ? fields.get(v.pivot.field) : undefined;
  const order = pivotField?.values ? new Map(pivotField.values.map((x, i) => [x, i])) : null;
  const keys = [...groups.keys()].sort((a, c) => {
    if (a === EMPTY_KEY || c === EMPTY_KEY) return a === EMPTY_KEY ? 1 : -1;
    if (order?.has(a) && order.has(c)) return (order.get(a) as number) - (order.get(c) as number);
    return a < c ? -1 : a > c ? 1 : 0;
  });
  const label = v.measures[0]?.label || 'Still open';
  const series: ChartSeries[] = keys.map((key) => {
    const group = groups.get(key) ?? [];
    return {
      id: v.pivot ? `open:${key}` : 'open',
      label: v.pivot ? key : label,
      measureId: 'open',
      ...(v.pivot ? { pivotKey: key } : {}),
      // Count objects, not rows: a row per related object repeats its object.
      values: ends.map((day) => new Set(group.filter((r) => openAt(r, b, day)).map((r) => String(r[ROW_ID] ?? ''))).size),
    };
  });
  const periodLabel = bucket === 'day' ? 'Day' : bucket === 'week' ? 'Week' : 'Month';
  const table: ResultTable = {
    columns: [
      { id: 'period', label: periodLabel, dataType: 'string', role: 'group' },
      ...series.map((s) => ({ id: s.id, label: s.label, dataType: 'number' as const, role: 'measure' as const })),
    ],
    rows: categories.map((c, i) => [c, ...series.map((s) => s.values[i] ?? null)]),
  };
  return { kind: 'chart', chart: 'line', ...base, table, categories, categoryLabel: periodLabel, series };
}

// ==============================================================================================
// MODULE 8 · FILTER VALUES AND NEW VISUALS
// The values a filter can choose from, the default size per kind, and a new visual with
// sensible defaults.
// ==============================================================================================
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
  return kind === 'kpi' ? 's' : kind === 'table' || kind === 'pivot' || kind === 'burndown' ? 'xl' : 'l';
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
