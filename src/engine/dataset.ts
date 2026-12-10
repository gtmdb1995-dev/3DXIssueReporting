/**
 * A dataset is what a user builds in the UI, saved as plain versioned JSON (schemaVersion 1):
 * a base query on one concept, fields taken from related objects, calculated fields, a row
 * filter, and optionally a summary (group by, measures, pivot).
 */
import type { DataType, Direction, FilterNode, OrderBy, SchemaResponse } from '../api/types';
import { compileFormula, FormulaError, RESERVED_NAMES } from './formula';

export interface RelationStep {
  readonly relationship: string;
  readonly direction: Direction;
}

/**
 * count, exists, first and list give one value per row. "each" gives one row per related object
 * (a row with empty values when there is none): what a report needs to count Change Actions per
 * affected item type. Measures still count each object once.
 */
export type RelatedOutput = 'count' | 'exists' | 'first' | 'list' | 'each';
export const RELATED_OUTPUTS: readonly RelatedOutput[] = ['count', 'exists', 'first', 'list', 'each'];

/** A field taken from related objects, up to two relationship steps away. */
export interface RelatedField {
  readonly id: string;
  readonly label: string;
  readonly path: readonly RelationStep[];
  readonly output: RelatedOutput;
  /** Attribute of the related object, for "first" and "list". */
  readonly attribute?: string;
}

export interface CalculatedField {
  readonly id: string;
  readonly label: string;
  readonly formula: string;
}

export type Bucket = 'day' | 'week' | 'month' | 'quarter' | 'year';

export interface GroupField {
  readonly field: string;
  /** Only for date fields. */
  readonly bucket?: Bucket;
}

export type MeasureOp = 'count' | 'countDistinct' | 'sum' | 'avg' | 'min' | 'max';

export interface Measure {
  readonly id: string;
  readonly label: string;
  readonly op: MeasureOp;
  /** Not needed for count. */
  readonly field?: string;
  /** Only count rows where this formula is true. */
  readonly where?: string;
  /**
   * Put each row in the time bucket of this date field instead of the group's own date field
   * (e.g. "Closed" counted by closedDate next to "Created" counted by created).
   */
  readonly dateField?: string;
}

export interface DatasetDef {
  readonly schemaVersion: 1;
  readonly id: string;
  readonly name: string;
  readonly concept: string;
  /** Filter sent to the platform with the search (cheap: fewer rows come back). */
  readonly filter?: FilterNode;
  readonly orderBy?: OrderBy;
  readonly related: readonly RelatedField[];
  readonly calculated: readonly CalculatedField[];
  /** Formula; rows where it is not true are dropped (runs after related and calculated fields). */
  readonly rowFilter?: string;
  /** Columns for the row view (no summary). Empty = all fields. */
  readonly columns: readonly string[];
  /** Empty groupBy and measures = show individual rows. */
  readonly groupBy: readonly GroupField[];
  readonly measures: readonly Measure[];
  readonly pivot?: GroupField;
}

export interface FieldInfo {
  readonly id: string;
  readonly label: string;
  readonly dataType: DataType;
  readonly source: 'attribute' | 'related' | 'calculated';
  readonly values?: readonly string[];
  /** Set for fields with output "each": the path the rows are split by (see pathKey). */
  readonly via?: string;
}

/** A stable text key for a relationship path, e.g. "resolvedBy>|affectedItem>". */
export function pathKey(path: readonly RelationStep[]): string {
  return path.map((s) => `${s.relationship}${s.direction === 'out' ? '>' : '<'}`).join('|');
}

export const ID_RE = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/;
export const MAX_DEPTH = 2;
export const BUCKETS: readonly Bucket[] = ['day', 'week', 'month', 'quarter', 'year'];
export const MEASURE_OPS: readonly MeasureOp[] = ['count', 'countDistinct', 'sum', 'avg', 'min', 'max'];

export function emptyDataset(concept: string, id = 'dataset1', name = 'New dataset'): DatasetDef {
  return { schemaVersion: 1, id, name, concept, related: [], calculated: [], columns: [], groupBy: [], measures: [] };
}

/** Concept reached at the end of a relationship path (or an error message). */
export function targetOf(schema: SchemaResponse, concept: string, path: readonly RelationStep[]): string | { error: string } {
  let current = concept;
  for (const step of path) {
    const rel = schema.relationships.find((r) => r.name === step.relationship);
    if (!rel) return { error: `unknown relationship "${step.relationship}"` };
    const from = step.direction === 'out' ? rel.from : rel.to;
    if (from !== current) return { error: `${rel.displayName} cannot be followed ${step.direction} from ${current}` };
    current = step.direction === 'out' ? rel.to : rel.from;
  }
  return current;
}

/**
 * Checks a dataset against the schema and returns its fields in order (attributes, related,
 * calculated) plus every problem found. Calculated fields may use fields defined before them.
 */
export function describeDataset(
  def: DatasetDef,
  schema: SchemaResponse,
  calcTypes: ReadonlyMap<string, DataType> = new Map(),
): { fields: FieldInfo[]; errors: string[] } {
  const errors: string[] = [];
  const concept = schema.concepts.find((c) => c.name === def.concept);
  if (!concept) return { fields: [], errors: [`Unknown concept "${def.concept}"`] };

  // The search runs on the index: its filter and sort may only use indexed attributes.
  const searchAttrs: string[] = [];
  const walk = (n: FilterNode | undefined) => {
    if (!n) return;
    if ('combine' in n) n.items.forEach(walk);
    else searchAttrs.push(n.attribute);
  };
  walk(def.filter);
  if (def.orderBy) searchAttrs.push(def.orderBy.attribute);
  for (const name of new Set(searchAttrs)) {
    const a = concept.attributes.find((x) => x.name === name);
    if (!a) errors.push(`Search filter: unknown attribute "${name}"`);
    else if (a.indexed !== true) errors.push(`Search filter: "${a.displayName}" is not indexed; filter on it under "Keep rows where" instead`);
  }

  const fields: FieldInfo[] = concept.attributes.map((a) => ({
    id: a.name,
    label: a.displayName,
    dataType: a.dataType,
    source: 'attribute',
    ...(a.values ? { values: a.values } : {}),
  }));
  const taken = new Set(fields.map((f) => f.id));
  const claim = (id: string, what: string): boolean => {
    if (!ID_RE.test(id)) {
      errors.push(`${what}: name "${id}" must start with a letter and use only letters, digits and _`);
      return false;
    }
    if (RESERVED_NAMES.has(id.toLowerCase())) {
      errors.push(`${what}: "${id}" is a reserved word`);
      return false;
    }
    if (taken.has(id)) {
      errors.push(`${what}: name "${id}" is already used`);
      return false;
    }
    taken.add(id);
    return true;
  };

  for (const r of def.related) {
    const what = `Related field "${r.label || r.id}"`;
    if (!claim(r.id, what)) continue;
    if (r.path.length < 1 || r.path.length > MAX_DEPTH) {
      errors.push(`${what}: follow 1 or ${MAX_DEPTH} relationships`);
      continue;
    }
    const target = targetOf(schema, def.concept, r.path);
    if (typeof target !== 'string') {
      errors.push(`${what}: ${target.error}`);
      continue;
    }
    let dataType: DataType = 'number';
    let values: readonly string[] | undefined;
    if (r.output === 'exists') dataType = 'bool';
    else if (r.output === 'first' || r.output === 'list' || r.output === 'each') {
      const attr = schema.concepts.find((c) => c.name === target)?.attributes.find((a) => a.name === r.attribute);
      if (!attr) {
        errors.push(`${what}: pick an attribute of ${target}`);
        continue;
      }
      dataType = r.output === 'list' ? 'string' : attr.dataType;
      values = r.output === 'list' ? undefined : attr.values;
    } else if (r.output !== 'count') {
      errors.push(`${what}: unknown output "${String(r.output)}"`);
      continue;
    }
    fields.push({ id: r.id, label: r.label || r.id, dataType, source: 'related', ...(values ? { values } : {}), ...(r.output === 'each' ? { via: pathKey(r.path) } : {}) });
  }

  for (const c of def.calculated) {
    const what = `Calculated field "${c.label || c.id}"`;
    if (!claim(c.id, what)) continue;
    try {
      compileFormula(c.formula, typeMap(fields));
    } catch (err) {
      errors.push(`${what}: ${err instanceof FormulaError ? err.message : String(err)}`);
      continue;
    }
    fields.push({ id: c.id, label: c.label || c.id, dataType: calcTypes.get(c.id) ?? 'string', source: 'calculated' });
  }

  const known = typeMap(fields);
  const checkFormula = (src: string | undefined, what: string) => {
    if (src === undefined || src.trim() === '') return;
    try {
      compileFormula(src, known);
    } catch (err) {
      errors.push(`${what}: ${err instanceof FormulaError ? err.message : String(err)}`);
    }
  };
  checkFormula(def.rowFilter, 'Row filter');

  const checkField = (id: string | undefined, what: string) => {
    if (id !== undefined && !known.has(id)) errors.push(`${what}: unknown field "${id}"`);
  };
  def.columns.forEach((c) => checkField(c, 'Columns'));
  def.groupBy.forEach((g) => checkField(g.field, 'Group by'));
  checkField(def.pivot?.field, 'Pivot');
  const measureIds = new Set<string>();
  for (const m of def.measures) {
    const what = `Measure "${m.label || m.id}"`;
    if (measureIds.has(m.id)) errors.push(`${what}: name "${m.id}" is already used`);
    measureIds.add(m.id);
    if (!MEASURE_OPS.includes(m.op)) errors.push(`${what}: unknown operation "${String(m.op)}"`);
    if (m.op !== 'count' && m.field === undefined) errors.push(`${what}: pick a field`);
    checkField(m.field, what);
    checkField(m.dateField, what);
    checkFormula(m.where, `${what} condition`);
  }
  if (def.pivot && def.measures.length === 0) errors.push('Pivot needs at least one measure');
  return { fields, errors };
}

export function typeMap(fields: readonly FieldInfo[]): Map<string, DataType> {
  return new Map(fields.map((f) => [f.id, f.dataType]));
}

/** Turns a label into a field name usable in formulas: "Days open" → "daysOpen". */
export function toFieldId(label: string): string {
  const words = label
    .normalize('NFKD')
    .replace(/[^A-Za-z0-9 ]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  const id = words.map((w, i) => (i === 0 ? w.charAt(0).toLowerCase() + w.slice(1) : w.charAt(0).toUpperCase() + w.slice(1))).join('');
  return /^[A-Za-z_]/.test(id) ? id.slice(0, 64) : `f${id}`.slice(0, 64);
}
