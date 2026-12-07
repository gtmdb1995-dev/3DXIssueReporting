import {
  FILTER_OPS,
  type ApiResponse,
  type ApprovedRequest,
  type AttributeValue,
  type ConceptDef,
  type Direction,
  type FilterNode,
  type OrderBy,
  type PlatformObject,
  type Predicate,
} from '../../types';
import type { DataStore } from './store';
import type { DataObject } from './synthetic/generate';

/** Thrown for a request the offline data cannot answer; becomes an error response. */
class BadRequest extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

const MAX_FILTER_DEPTH = 6;
const MAX_FILTER_ITEMS = 50;
const MAX_TOP = 1000;

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isScalar = (v: unknown): v is AttributeValue =>
  v === null || typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean';

/**
 * Answers exactly the request kinds the builders produce (schema, search, object, expand) from
 * the in-memory store, in the platform response shapes of src/api/types.ts. Anything else is
 * answered with 501 "not supported offline", so gaps show up early (PLAN.md §5).
 */
export function interpret(store: DataStore, request: ApprovedRequest): ApiResponse {
  try {
    switch (request.endpoint) {
      case 'typeInfo':
        return ok(store.schema);
      case 'search':
        return ok(search(store, request.body));
      case 'object':
        return ok(readObject(store, request));
      case 'expand':
        return ok(expand(store, request));
      default:
        return fail(501, `endpoint "${request.endpoint}" is not supported offline`);
    }
  } catch (err) {
    if (err instanceof BadRequest) return fail(err.status, err.message);
    throw err;
  }
}

function ok(body: unknown): ApiResponse {
  return { status: 200, body };
}
function fail(status: number, error: string): ApiResponse {
  return { status, body: { error } };
}

function concept(store: DataStore, name: unknown): ConceptDef {
  const def = store.schema.concepts.find((c) => c.name === name);
  if (!def) throw new BadRequest(400, `unknown type "${String(name)}"`);
  return def;
}

function checkAttributes(def: ConceptDef, names: readonly unknown[]): string[] {
  const known = new Set(def.attributes.map((a) => a.name));
  return names.map((n) => {
    if (typeof n !== 'string' || !known.has(n)) throw new BadRequest(400, `unknown attribute "${String(n)}" on ${def.name}`);
    return n;
  });
}

function toPlatform(obj: DataObject, select: readonly string[]): PlatformObject {
  const attributes: Record<string, AttributeValue> = {};
  for (const name of select) attributes[name] = obj.attributes[name] ?? null;
  return { id: obj.id, type: obj.concept, attributes };
}

function allAttributes(def: ConceptDef): string[] {
  return def.attributes.map((a) => a.name);
}

// ---------------------------------------------------------------------------
// Search

function search(store: DataStore, body: unknown) {
  if (!isRecord(body)) throw new BadRequest(400, 'search body must be an object');
  const def = concept(store, body.type);
  if (!Array.isArray(body.select)) throw new BadRequest(400, 'select must be an array');
  const select = body.select.length ? checkAttributes(def, body.select) : allAttributes(def);
  const top = body.top;
  const skip = body.skip;
  if (!Number.isInteger(top) || (top as number) < 1 || (top as number) > MAX_TOP) throw new BadRequest(400, `top must be 1..${MAX_TOP}`);
  if (!Number.isInteger(skip) || (skip as number) < 0) throw new BadRequest(400, 'skip must be >= 0');

  let rows = [...store.list(def.name)];
  if (body.where !== undefined) {
    const where = validateFilter(def, body.where, 0);
    rows = rows.filter((o) => matches(o, where));
  }
  if (body.orderBy !== undefined) rows = sortRows(rows, validateOrder(def, body.orderBy));

  return {
    total: rows.length,
    skip,
    top,
    items: rows.slice(skip as number, (skip as number) + (top as number)).map((o) => toPlatform(o, select)),
  };
}

function validateFilter(def: ConceptDef, node: unknown, depth: number): FilterNode {
  if (depth > MAX_FILTER_DEPTH) throw new BadRequest(400, 'filter is nested too deeply');
  if (!isRecord(node)) throw new BadRequest(400, 'filter must be an object');
  if ('combine' in node) {
    if (node.combine !== 'and' && node.combine !== 'or') throw new BadRequest(400, 'combine must be "and" or "or"');
    if (!Array.isArray(node.items) || node.items.length > MAX_FILTER_ITEMS) throw new BadRequest(400, 'filter group needs items');
    return { combine: node.combine, items: node.items.map((n) => validateFilter(def, n, depth + 1)) };
  }
  const [attribute] = checkAttributes(def, [node.attribute]);
  const op = node.op;
  if (typeof op !== 'string' || !(FILTER_OPS as readonly string[]).includes(op)) {
    throw new BadRequest(400, `unknown operator "${String(op)}"`);
  }
  const value = node.value;
  if (op === 'in') {
    if (!Array.isArray(value) || !value.every(isScalar)) throw new BadRequest(400, '"in" needs a list of values');
  } else if (op !== 'isEmpty' && op !== 'notEmpty') {
    if (!isScalar(value)) throw new BadRequest(400, `"${op}" needs one value`);
  }
  return { attribute: attribute as string, op: op as Predicate['op'], ...(value === undefined ? {} : { value }) } as Predicate;
}

function compare(a: AttributeValue, b: AttributeValue): number | null {
  if (a === null || b === null) return null;
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  if (typeof a === 'string' && typeof b === 'string') return a < b ? -1 : a > b ? 1 : 0;
  if (typeof a === 'boolean' && typeof b === 'boolean') return Number(a) - Number(b);
  return null;
}

function matches(obj: DataObject, node: FilterNode): boolean {
  if ('combine' in node) {
    return node.combine === 'and' ? node.items.every((n) => matches(obj, n)) : node.items.some((n) => matches(obj, n));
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

function validateOrder(def: ConceptDef, order: unknown): OrderBy {
  if (!isRecord(order)) throw new BadRequest(400, 'orderBy must be an object');
  const [attribute] = checkAttributes(def, [order.attribute]);
  if (order.direction !== 'asc' && order.direction !== 'desc') throw new BadRequest(400, 'direction must be asc or desc');
  return { attribute: attribute as string, direction: order.direction };
}

function sortRows(rows: DataObject[], order: OrderBy): DataObject[] {
  const sign = order.direction === 'asc' ? 1 : -1;
  return rows
    .map((o, i) => ({ o, i }))
    .sort((x, y) => {
      const a = x.o.attributes[order.attribute] ?? null;
      const b = y.o.attributes[order.attribute] ?? null;
      if (a === null && b === null) return x.i - y.i;
      if (a === null) return 1; // empty values last, either direction
      if (b === null) return -1;
      return (compare(a, b) ?? 0) * sign || x.i - y.i;
    })
    .map((r) => r.o);
}

// ---------------------------------------------------------------------------
// Object and expand

function decodeParam(request: ApprovedRequest, name: string): string {
  const raw = request.params[name];
  if (raw === undefined) throw new BadRequest(400, `missing path parameter ${name}`);
  return decodeURIComponent(raw);
}

function selectFromQuery(def: ConceptDef, request: ApprovedRequest): string[] {
  const raw = request.query?.select;
  if (raw === undefined) return allAttributes(def);
  return checkAttributes(def, String(raw).split(',').filter(Boolean));
}

function readObject(store: DataStore, request: ApprovedRequest) {
  const def = concept(store, decodeParam(request, 'type'));
  const id = decodeParam(request, 'id');
  const obj = store.get(id);
  if (!obj || obj.concept !== def.name) throw new BadRequest(404, `${def.name} ${id} not found`);
  return { item: toPlatform(obj, selectFromQuery(def, request)) };
}

function expand(store: DataStore, request: ApprovedRequest) {
  const def = concept(store, decodeParam(request, 'type'));
  const id = decodeParam(request, 'id');
  const relName = decodeParam(request, 'relationship');
  const direction = (request.query?.direction ?? 'out') as Direction;
  if (direction !== 'out' && direction !== 'in') throw new BadRequest(400, 'direction must be out or in');
  const rel = store.schema.relationships.find((r) => r.name === relName);
  if (!rel) throw new BadRequest(400, `unknown relationship "${relName}"`);
  if ((direction === 'out' ? rel.from : rel.to) !== def.name) {
    throw new BadRequest(400, `${relName} cannot be followed ${direction} from ${def.name}`);
  }
  const obj = store.get(id);
  if (!obj || obj.concept !== def.name) throw new BadRequest(404, `${def.name} ${id} not found`);
  const top = Number(request.query?.top ?? MAX_TOP);
  if (!Number.isInteger(top) || top < 1 || top > MAX_TOP) throw new BadRequest(400, `top must be 1..${MAX_TOP}`);
  const targetDef = concept(store, direction === 'out' ? rel.to : rel.from);
  const select = request.query?.select === undefined ? allAttributes(targetDef) : selectFromQuery(targetDef, request);
  return {
    id,
    relationship: relName,
    direction,
    items: store.related(id, relName, direction).slice(0, top).map((o) => toPlatform(o, select)),
  };
}
