/**
 * Filter and sort of a QuerySpec, applied to objects that have already been read.
 *
 * The R2026x search services only take a search text and paging, so the conditions a user
 * builds in the query panel or a dataset run here, in the widget, after the objects are loaded.
 * Pure functions: no platform calls.
 */
import { FILTER_OPS, type AttributeValue, type ConceptDef, type FilterNode, type OrderBy, type PlatformObject, type Predicate } from '../api/types';

const MAX_FILTER_DEPTH = 6;
const MAX_FILTER_ITEMS = 50;

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isScalar = (v: unknown): v is AttributeValue => v === null || typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean';

/** A filter or sort that does not fit the concept (unknown attribute, wrong value). */
export class QueryError extends Error {
  override readonly name = 'QueryError';
}

function checkAttribute(def: ConceptDef, name: unknown): string {
  if (typeof name !== 'string' || !def.attributes.some((a) => a.name === name)) {
    throw new QueryError(`unknown attribute "${String(name)}" on ${def.name}`);
  }
  return name;
}

/** Checks attribute names, selected attributes, filter and sort against the concept. */
export function validateQuery(def: ConceptDef, spec: { select: readonly string[]; filter?: unknown; orderBy?: unknown }): { filter?: FilterNode; orderBy?: OrderBy } {
  spec.select.forEach((s) => checkAttribute(def, s));
  return {
    ...(spec.filter === undefined ? {} : { filter: validateFilter(def, spec.filter, 0) }),
    ...(spec.orderBy === undefined ? {} : { orderBy: validateOrder(def, spec.orderBy) }),
  };
}

function validateFilter(def: ConceptDef, node: unknown, depth: number): FilterNode {
  if (depth > MAX_FILTER_DEPTH) throw new QueryError('filter is nested too deeply');
  if (!isRecord(node)) throw new QueryError('filter must be an object');
  if ('combine' in node) {
    if (node.combine !== 'and' && node.combine !== 'or') throw new QueryError('combine must be "and" or "or"');
    if (!Array.isArray(node.items) || node.items.length > MAX_FILTER_ITEMS) throw new QueryError('filter group needs items');
    return { combine: node.combine, items: node.items.map((n) => validateFilter(def, n, depth + 1)) };
  }
  const attribute = checkAttribute(def, node.attribute);
  const op = node.op;
  if (typeof op !== 'string' || !(FILTER_OPS as readonly string[]).includes(op)) throw new QueryError(`unknown operator "${String(op)}"`);
  const value = node.value;
  if (op === 'in') {
    if (!Array.isArray(value) || !value.every(isScalar)) throw new QueryError('"in" needs a list of values');
  } else if (op !== 'isEmpty' && op !== 'notEmpty') {
    if (!isScalar(value)) throw new QueryError(`"${op}" needs one value`);
  }
  return { attribute, op: op as Predicate['op'], ...(value === undefined ? {} : { value }) } as Predicate;
}

function validateOrder(def: ConceptDef, order: unknown): OrderBy {
  if (!isRecord(order)) throw new QueryError('orderBy must be an object');
  const attribute = checkAttribute(def, order.attribute);
  if (order.direction !== 'asc' && order.direction !== 'desc') throw new QueryError('direction must be asc or desc');
  return { attribute, direction: order.direction };
}

function compare(a: AttributeValue, b: AttributeValue): number | null {
  if (a === null || b === null) return null;
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  if (typeof a === 'string' && typeof b === 'string') return a < b ? -1 : a > b ? 1 : 0;
  if (typeof a === 'boolean' && typeof b === 'boolean') return Number(a) - Number(b);
  return null;
}

/** True when the object meets the filter. Dates are YYYY-MM-DD text, so they compare as text. */
export function matchesFilter(obj: PlatformObject, node: FilterNode): boolean {
  if ('combine' in node) {
    return node.combine === 'and' ? node.items.every((n) => matchesFilter(obj, n)) : node.items.some((n) => matchesFilter(obj, n));
  }
  const actual = obj.attributes[node.attribute] ?? null;
  const empty = actual === null || actual === '';
  switch (node.op) {
    case 'isEmpty':
      return empty;
    case 'notEmpty':
      return !empty;
    case 'eq':
      return actual === node.value;
    case 'neq':
      return actual !== node.value;
    case 'in':
      return (node.value as readonly AttributeValue[]).includes(actual);
    case 'contains':
      return typeof actual === 'string' && actual.toLowerCase().includes(String(node.value).toLowerCase());
    default: {
      const c = compare(actual, node.value as AttributeValue);
      if (c === null) return false;
      return node.op === 'gt' ? c > 0 : node.op === 'gte' ? c >= 0 : node.op === 'lt' ? c < 0 : c <= 0;
    }
  }
}

/** A stable sort; empty values last in either direction. */
export function sortObjects(objects: readonly PlatformObject[], order: OrderBy): PlatformObject[] {
  const sign = order.direction === 'asc' ? 1 : -1;
  return objects
    .map((o, i) => ({ o, i }))
    .sort((x, y) => {
      const a = x.o.attributes[order.attribute] ?? null;
      const b = y.o.attributes[order.attribute] ?? null;
      if (a === null && b === null) return x.i - y.i;
      if (a === null) return 1;
      if (b === null) return -1;
      return (compare(a, b) ?? 0) * sign || x.i - y.i;
    })
    .map((r) => r.o);
}

/** Only the selected attributes (all of them when none are selected). */
export function project(obj: PlatformObject, select: readonly string[]): PlatformObject {
  if (!select.length) return obj;
  const attributes: Record<string, AttributeValue> = {};
  for (const name of select) attributes[name] = obj.attributes[name] ?? null;
  return { ...obj, attributes };
}
