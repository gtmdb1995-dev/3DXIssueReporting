/**
 * Report visuals: built like in Power BI, by putting fields in wells (X-axis, Values, Legend,
 * Filters, Columns). A report visual keeps its wells in `VisualDef.report`; compileReport turns
 * them into the dataset to run (with the related fields the wells use) and into the visual's
 * groupBy, measures, series, columns and condition, so the rest of the engine is unchanged.
 */
import type { DataType, SchemaResponse } from '../api/types';
import { EMPTY_KEY } from './aggregate';
import { emptyDataset, MEASURE_OPS, type Bucket, type DatasetDef, type Measure, type MeasureOp, type RelatedField } from './dataset';
import { modelFieldMap, modelGroups, type ModelField, type ModelGroup } from './model';
import { CHART_KINDS, type VisualDef } from './visual';

export interface ReportGroup {
  readonly field: string;
  readonly bucket?: Bucket;
}

export interface ReportValue {
  readonly id: string;
  readonly op: MeasureOp;
  /** Not used by count (which counts the root objects). */
  readonly field?: string;
  /** Own label; empty = "Count of Issue", "Sum of Mass (kg)", … */
  readonly label?: string;
}

export type ReportFilterOp = 'in' | 'notIn' | 'empty' | 'notEmpty' | 'beforeToday' | 'afterToday' | 'before' | 'after' | 'gt' | 'lt';
export const REPORT_FILTER_OPS: readonly ReportFilterOp[] = ['in', 'notIn', 'empty', 'notEmpty', 'beforeToday', 'afterToday', 'before', 'after', 'gt', 'lt'];

export interface ReportFilter {
  readonly field: string;
  readonly op: ReportFilterOp;
  /** For in / notIn. */
  readonly values?: readonly string[];
  /** For before / after (YYYY-MM-DD) and gt / lt (a number). */
  readonly value?: string;
}

export interface ReportSpec {
  /** Root concept whose objects are counted. Absent: the visual's dataset (a saved dataset) is the root. */
  readonly concept?: string;
  /** Charts: the first is the axis. Pivot: all are rows. */
  readonly axis: readonly ReportGroup[];
  readonly values: readonly ReportValue[];
  /** Charts: one series per value (stacked for stacked bars). Pivot: the columns. */
  readonly legend?: ReportGroup;
  readonly filters: readonly ReportFilter[];
  /** Table: the columns. */
  readonly columns: readonly string[];
}

export const MAX_REPORT_FILTERS = 10;
export const MAX_REPORT_FIELDS = 30;

export const emptyReport = (concept?: string): ReportSpec => ({ ...(concept ? { concept } : {}), axis: [], values: [], filters: [], columns: [] });

/** Which filter operations suit a field type. */
export function filterOpsFor(type: DataType): ReportFilterOp[] {
  switch (type) {
    case 'date':
      return ['beforeToday', 'afterToday', 'before', 'after', 'empty', 'notEmpty'];
    case 'number':
      return ['gt', 'lt', 'in', 'notIn', 'empty', 'notEmpty'];
    default:
      return ['in', 'notIn', 'empty', 'notEmpty'];
  }
}

export const FILTER_OP_LABELS: Record<ReportFilterOp, string> = {
  in: 'is one of',
  notIn: 'is not one of',
  empty: 'is empty',
  notEmpty: 'is not empty',
  beforeToday: 'is before today',
  afterToday: 'is after today',
  before: 'is before',
  after: 'is after',
  gt: 'is more than',
  lt: 'is less than',
};

const OP_WORDS: Record<MeasureOp, string> = {
  count: 'Count of',
  countDistinct: 'Count of',
  sum: 'Sum of',
  avg: 'Average of',
  min: 'Lowest',
  max: 'Highest',
};
export const VALUE_OP_LABELS: Record<MeasureOp, string> = {
  count: 'Count',
  countDistinct: 'Count (distinct)',
  sum: 'Sum',
  avg: 'Average',
  min: 'Lowest',
  max: 'Highest',
};

/** Operations a value of this type can use (count needs no field). */
export function valueOpsFor(type: DataType | undefined): MeasureOp[] {
  if (type === undefined) return ['count'];
  if (type === 'number') return ['sum', 'avg', 'min', 'max', 'countDistinct'];
  if (type === 'date') return ['countDistinct', 'min', 'max'];
  return ['countDistinct'];
}

/** The value a field gets when dropped on Values: numbers are summed, other fields counted. */
export function defaultValueFor(field: ModelField | undefined, id: string): ReportValue {
  if (!field) return { id, op: 'count' };
  if (field.path.length === 0 && field.id === 'name') return { id, op: 'count' };
  return { id, op: field.dataType === 'number' ? 'sum' : 'countDistinct', field: field.id };
}

/** Where a field goes when clicked without a chosen well (Power BI-like). */
export function smartWell(kind: VisualDef['kind'], spec: ReportSpec, field: ModelField): 'axis' | 'values' | 'legend' | 'columns' {
  if (kind === 'table') return 'columns';
  if (kind === 'kpi' || field.dataType === 'number') return 'values';
  if (spec.axis.length === 0) return 'axis';
  if (kind === 'pivot') return spec.legend ? 'axis' : 'legend';
  return spec.legend || kind === 'donut' ? 'axis' : 'legend';
}

/** Text a formula can hold: "Open \"A\"". */
const quote = (s: string) => `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
const literal = (v: string, type: DataType): string => {
  if (type === 'number' && Number.isFinite(Number(v)) && v.trim() !== '') return String(Number(v));
  if (type === 'bool' && (v === 'true' || v === 'false')) return v;
  return quote(v);
};
const ISO = /^\d{4}-\d{2}-\d{2}$/;

/** A filter as a formula (the engine's own language, no eval). Undefined when it filters nothing yet. */
export function filterFormula(f: ReportFilter, field: ModelField): string | undefined {
  const id = field.id;
  switch (f.op) {
    case 'in':
    case 'notIn': {
      const values = f.values ?? [];
      if (values.length === 0) return undefined;
      const any = values.map((v) => (v === EMPTY_KEY ? `isEmpty(${id})` : `${id} = ${literal(v, field.dataType)}`)).join(' or ');
      return f.op === 'in' ? `(${any})` : `not (${any})`;
    }
    case 'empty':
      return `isEmpty(${id})`;
    case 'notEmpty':
      return `not isEmpty(${id})`;
    case 'beforeToday':
      return `${id} < today()`;
    case 'afterToday':
      return `${id} > today()`;
    case 'before':
    case 'after':
      if (!f.value || !ISO.test(f.value)) return undefined;
      return `${id} ${f.op === 'before' ? '<' : '>'} date(${quote(f.value)})`;
    case 'gt':
    case 'lt':
      if (f.value === undefined || f.value.trim() === '' || !Number.isFinite(Number(f.value))) return undefined;
      return `${id} ${f.op === 'gt' ? '>' : '<'} ${Number(f.value)}`;
  }
}

export interface CompiledReport {
  /** The dataset to run; undefined when the root cannot be found. */
  readonly dataset?: DatasetDef;
  /** The visual with groupBy, measures, pivot, columns and condition taken from the wells. */
  readonly visual: VisualDef;
  /** The field list for the editor. */
  readonly groups: readonly ModelGroup[];
  /** Problems with fields that no longer exist (e.g. a dataset changed). */
  readonly problems: readonly string[];
}

/** Every field id the wells use, in order. */
export function reportFields(spec: ReportSpec): string[] {
  return [
    ...spec.axis.map((g) => g.field),
    ...spec.values.flatMap((v) => (v.field ? [v.field] : [])),
    ...(spec.legend ? [spec.legend.field] : []),
    ...spec.filters.map((f) => f.field),
    ...spec.columns,
  ];
}

/** The root dataset of a report: an empty dataset of its concept, or the saved dataset without its summary. */
export function reportBase(v: VisualDef, datasetById: (id: string) => DatasetDef | undefined): DatasetDef | undefined {
  const spec = v.report;
  if (!spec) return undefined;
  if (spec.concept) return emptyDataset(spec.concept, 'report', spec.concept);
  const saved = datasetById(v.dataset);
  if (!saved) return undefined;
  const { pivot: _pivot, ...rest } = saved;
  void _pivot;
  return { ...rest, columns: [], groupBy: [], measures: [] };
}

export function rootLabel(schema: SchemaResponse, base: DatasetDef, spec: ReportSpec): string {
  return spec.concept ? (schema.concepts.find((c) => c.name === spec.concept)?.displayName ?? spec.concept) : base.name;
}

export function valueLabel(value: ReportValue, fields: ReadonlyMap<string, ModelField>, root: string): string {
  if (value.label && value.label.trim()) return value.label.trim();
  if (value.op === 'count' || !value.field) return `Count of ${root}`;
  return `${OP_WORDS[value.op]} ${fields.get(value.field)?.fullLabel ?? value.field}`;
}

/** A title from the wells, e.g. "Count of Issue by Maturity State and Priority". */
export function autoTitle(v: VisualDef, schema: SchemaResponse, datasetById: (id: string) => DatasetDef | undefined): string {
  const spec = v.report;
  const base = reportBase(v, datasetById);
  if (!spec || !base) return 'New visual';
  const fields = modelFieldMap(modelGroups(schema, base));
  const root = rootLabel(schema, base, spec);
  const label = (id: string) => fields.get(id)?.fullLabel ?? id;
  if (v.kind === 'table') return `${root} list`;
  const value = spec.values[0] ? valueLabel(spec.values[0], fields, root) : `Count of ${root}`;
  const by = [...spec.axis.slice(0, v.kind === 'pivot' ? 3 : 1), ...(spec.legend && v.kind !== 'donut' ? [spec.legend] : [])].map((g) => label(g.field));
  return by.length && v.kind !== 'kpi' ? `${value} by ${by.join(' and ')}` : value;
}

/** Turns the wells into a dataset and the visual's own settings. */
export function compileReport(v: VisualDef, schema: SchemaResponse, datasetById: (id: string) => DatasetDef | undefined): CompiledReport {
  const spec = v.report;
  if (!spec) return { visual: v, groups: [], problems: [] };
  const base = reportBase(v, datasetById);
  if (!base) {
    return { visual: v, groups: [], problems: [spec.concept ? `Unknown object type "${spec.concept}"` : `Dataset "${v.dataset}" not found`] };
  }
  if (spec.concept && !schema.concepts.some((c) => c.name === spec.concept)) {
    return { visual: v, groups: [], problems: [`Unknown object type "${spec.concept}"`] };
  }
  const groups = modelGroups(schema, base);
  const fields = modelFieldMap(groups);
  const problems: string[] = [];
  const used = reportFields(spec);
  if (used.length > MAX_REPORT_FIELDS) problems.push(`At most ${MAX_REPORT_FIELDS} fields in one visual`);
  if (spec.filters.length > MAX_REPORT_FILTERS) problems.push(`At most ${MAX_REPORT_FILTERS} filters on one visual`);

  // Related fields: one "each" field per path field the wells use.
  const related: RelatedField[] = [...base.related];
  for (const id of new Set(used)) {
    const f = fields.get(id);
    if (!f) {
      problems.push(`The field "${id}" is not available any more`);
      continue;
    }
    if (f.path.length && f.attribute && !related.some((r) => r.id === f.id)) {
      related.push({ id: f.id, label: f.fullLabel, path: f.path, output: 'each', attribute: f.attribute });
    }
  }
  const dataset: DatasetDef = { ...base, related };

  const root = rootLabel(schema, base, spec);
  const measures: Measure[] = spec.values
    .filter((x) => MEASURE_OPS.includes(x.op))
    .map((x, i) => ({
      id: /^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(x.id) ? x.id : `m${i + 1}`,
      label: valueLabel(x, fields, root),
      op: x.op,
      ...(x.op !== 'count' && x.field ? { field: x.field } : {}),
    }));
  const group = (g: ReportGroup) => {
    const f = fields.get(g.field);
    return { field: g.field, ...(f?.dataType === 'date' ? { bucket: g.bucket ?? 'month' } : {}) };
  };
  const conditions = spec.filters.flatMap((f) => {
    const field = fields.get(f.field);
    const src = field ? filterFormula(f, field) : undefined;
    return src ? [src] : [];
  });
  const isChart = CHART_KINDS.includes(v.kind);
  const { groupBy: _g, measures: _m, pivot: _p, columns: _c, where: _w, ...rest } = v;
  void [_g, _m, _p, _c, _w];
  const legend = spec.legend && (isChart || v.kind === 'pivot') && v.kind !== 'donut' ? group(spec.legend) : undefined;
  const visual: VisualDef = {
    ...rest,
    groupBy: v.kind === 'kpi' || v.kind === 'table' ? [] : isChart ? spec.axis.slice(0, 1).map(group) : spec.axis.map(group),
    measures: v.kind === 'table' ? [] : v.kind === 'kpi' || v.kind === 'donut' ? measures.slice(0, 1) : legend && isChart ? measures.slice(0, 1) : measures,
    ...(legend ? { pivot: legend } : {}),
    columns: v.kind === 'table' ? spec.columns.filter((c) => fields.has(c)) : [],
    ...(conditions.length ? { where: conditions.join(' and ') } : {}),
  };
  return { dataset, visual, groups, problems };
}

/** What to do next, for an unfinished report visual (shown instead of an error). */
export function reportHint(v: VisualDef): string | undefined {
  const spec = v.report;
  if (!spec) return undefined;
  if (v.kind === 'table') return spec.columns.length ? undefined : 'Drag fields to Columns.';
  if (v.kind === 'kpi') return spec.values.length ? undefined : 'Drag a field to Values, or use "Count".';
  const parts: string[] = [];
  if (spec.axis.length === 0) parts.push(v.kind === 'pivot' ? 'Rows' : v.kind === 'donut' ? 'Slices' : 'X-axis');
  if (spec.values.length === 0) parts.push('Values');
  return parts.length ? `Drag a field to ${parts.join(' and ')}.` : undefined;
}
