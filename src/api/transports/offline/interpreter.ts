/**
 * Offline transport: turns a request into the response the platform would give, from the store.
 */
import { makeRef, memberList, relationshipField, toPlatformValue } from '../../platform-mapping';
import { CONCEPTS, RELATIONSHIPS, type MappedConcept } from '../../platform-model';
import type { ApiResponse, ApprovedRequest, ErrorResponse, PlatformRecord, PlatformRef } from '../../types';
import type { DataStore } from './store';
import type { DataObject } from './synthetic/generate';

/** Thrown for a request the offline data cannot answer; becomes an error response. */
class BadRequest extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

const MAX_TOP = 1000;

/**
 * Answers exactly the requests the builders produce (search and read per concept) from the
 * in-memory store, in the R2026x 3DSpace response shapes:
 * - Issue / Change Action search: `{ "issue": [ref] }` / `{ "changeAction": [ref] }` (ids only);
 * - Engineering Item search: `{ totalItems, member: [object] }`;
 * - read: the flat object (Engineering: wrapped in `member`), with the `$fields` blocks asked for;
 * - errors: `{ errorCode, errorMessage }`.
 * Anything else is answered with 501 "not supported offline", so gaps show up early (PLAN.md §5).
 */
export function interpret(store: DataStore, request: ApprovedRequest): ApiResponse {
  try {
    const search = CONCEPTS.find((c) => c.searchEndpoint === request.endpoint);
    if (search) return ok(searchConcept(store, search, request));
    const read = CONCEPTS.find((c) => c.readEndpoint === request.endpoint);
    if (read) return ok(readConcept(store, read, request));
    return fail(501, 'NotSupported', `endpoint "${request.endpoint}" is not supported offline`);
  } catch (err) {
    if (err instanceof BadRequest) return fail(err.status, err.code, err.message);
    throw err;
  }
}

function ok(body: unknown): ApiResponse {
  return { status: 200, body };
}
function fail(status: number, errorCode: string, errorMessage: string): ApiResponse {
  const body: ErrorResponse = { errorCode, errorMessage };
  return { status, body };
}

/** A reference to an object. Offline, relativePath names the endpoint key instead of a real path. */
function ref(obj: DataObject): PlatformRef {
  const concept = CONCEPTS.find((c) => c.name === obj.concept) as MappedConcept;
  return makeRef(concept.name, obj.id, `/${concept.readEndpoint}/${obj.id}`);
}

/** One object as the platform writes it: platform field names, values as text. */
function toRecord(store: DataStore, concept: MappedConcept, obj: DataObject, fields: readonly string[]): PlatformRecord {
  const record: Record<string, unknown> = { id: obj.id, type: concept.platformType };
  for (const a of concept.attributes) {
    if (a.field === null) continue;
    record[a.field] = toPlatformValue(obj.attributes[a.name] ?? null, a.dataType);
  }
  for (const rel of RELATIONSHIPS) {
    if (rel.from !== concept.name || !fields.includes(rel.field)) continue;
    record[rel.field] = relationshipField(rel, store.related(obj.id, rel.name, 'out').map((o) => ref(o)));
  }
  return record;
}

function intParam(request: ApprovedRequest, name: string, fallback: number, min: number, max: number): number {
  const raw = request.query?.[name];
  const value = raw === undefined ? fallback : Number(raw);
  if (!Number.isInteger(value) || value < min || value > max) throw new BadRequest(400, 'InvalidParameter', `${name} must be ${min}..${max}`);
  return value;
}

/**
 * `$searchStr` offline: every word must appear in the name or title (case-insensitive).
 * The real search engine is richer; VERIFY its syntax in the spike.
 */
function matchesText(obj: DataObject, text: string): boolean {
  const hay = `${String(obj.attributes.name ?? '')} ${String(obj.attributes.title ?? '')}`.toLowerCase();
  return text
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((word) => hay.includes(word));
}

function searchConcept(store: DataStore, concept: MappedConcept, request: ApprovedRequest) {
  const top = intParam(request, '$top', 50, 1, MAX_TOP);
  const skip = intParam(request, '$skip', 0, 0, Number.MAX_SAFE_INTEGER);
  const text = request.query?.$searchStr;
  let rows = [...store.list(concept.name)];
  if (text !== undefined && String(text).trim() !== '') rows = rows.filter((o) => matchesText(o, String(text)));
  const page = rows.slice(skip, skip + top);
  if (concept.search.kind === 'members') return memberList(page.map((o) => toRecord(store, concept, o, [])));
  return { [concept.search.listKey]: page.map((o) => ref(o)) };
}

function readConcept(store: DataStore, concept: MappedConcept, request: ApprovedRequest) {
  const raw = request.params.id;
  if (raw === undefined) throw new BadRequest(400, 'InvalidParameter', 'missing id');
  const id = decodeURIComponent(raw);
  const obj = store.get(id);
  if (!obj || obj.concept !== concept.name) throw new BadRequest(404, 'NotFound', `${concept.displayName} ${id} not found`);
  const fields = String(request.query?.$fields ?? '')
    .split(',')
    .map((f) => f.trim())
    .filter(Boolean);
  const record = toRecord(store, concept, obj, fields);
  return concept.readWrapped ? memberList([record]) : record;
}
