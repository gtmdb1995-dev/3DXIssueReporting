/**
 * Pure translation between platform responses (R2026x 3DSpace services) and the engine's own
 * PlatformObject. Used by the engine to read live and offline responses, and by the offline
 * transport to write its answers, so both directions are tested against each other.
 *
 * Nothing here calls the platform.
 */
import { conceptOf, type MappedConcept, type MappedRelationship } from './platform-model';
import type { AttributeValue, DataType, MemberList, PlatformObject, PlatformRecord, PlatformRef } from './types';

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

export class PlatformShapeError extends Error {
  override readonly name = 'PlatformShapeError';
}

// ---------------------------------------------------------------------------
// Values

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})/;
/** "3/5/2026 10:15:00 AM", a common 3DSpace display format. VERIFY the real format in the spike. */
const US_DATE = /^(\d{1,2})\/(\d{1,2})\/(\d{4})\b/;

/** A platform date text as YYYY-MM-DD, or null when it is empty or not understood. */
export function parsePlatformDate(text: string): string | null {
  const iso = ISO_DATE.exec(text);
  const us = iso ? null : US_DATE.exec(text);
  const [y, m, d] = iso ? [iso[1], iso[2], iso[3]] : us ? [us[3], us[1], us[2]] : [];
  if (!y || !m || !d) return null;
  const out = `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  // Reject impossible dates such as 2026-02-31.
  return new Date(`${out}T00:00:00Z`).toISOString().startsWith(out) ? out : null;
}

/** One platform field value (the services return text) as an engine value of the given type. */
export function parsePlatformValue(raw: unknown, dataType: DataType): AttributeValue {
  if (raw === undefined || raw === null) return null;
  if (Array.isArray(raw)) return raw.length ? raw.map(String).join(', ') : null;
  if (typeof raw === 'boolean') return dataType === 'bool' ? raw : String(raw);
  if (typeof raw === 'number') return dataType === 'number' ? raw : String(raw);
  if (typeof raw !== 'string') return null;
  const text = raw.trim();
  if (text === '') return null;
  switch (dataType) {
    case 'date':
      return parsePlatformDate(text);
    case 'number': {
      const n = Number(text);
      return Number.isFinite(n) ? n : null;
    }
    case 'bool':
      return /^(true|yes)$/i.test(text) ? true : /^(false|no)$/i.test(text) ? false : null;
    default:
      return text;
  }
}

/** The inverse, for the offline transport: dates as ISO date-time text, everything as text. */
export function toPlatformValue(value: AttributeValue, dataType: DataType): string {
  if (value === null) return '';
  if (dataType === 'date') return `${String(value)}T00:00:00Z`;
  return String(value);
}

// ---------------------------------------------------------------------------
// Objects

/** All mapped attributes of one platform record, as a PlatformObject of the concept. */
export function toPlatformObject(concept: MappedConcept, record: PlatformRecord): PlatformObject {
  const id = record.id;
  if (typeof id !== 'string' || id === '') throw new PlatformShapeError(`${concept.name}: response has no id`);
  const attributes: Record<string, AttributeValue> = {};
  for (const a of concept.attributes) attributes[a.name] = a.field === null ? null : parsePlatformValue(record[a.field], a.dataType);
  return { id, type: concept.name, attributes };
}

/** The object record in a read response (unwrapping `{ member: [object] }` where the service wraps). */
export function readRecord(concept: MappedConcept, body: unknown): PlatformRecord {
  if (concept.readWrapped) {
    const first = isRecord(body) && Array.isArray(body.member) ? body.member[0] : undefined;
    if (!isRecord(first)) throw new PlatformShapeError(`${concept.name}: read response has no member`);
    return first;
  }
  if (!isRecord(body)) throw new PlatformShapeError(`${concept.name}: read response is not an object`);
  return body;
}

/** What one search page returned: ids to read afterwards, or the records themselves. */
export type SearchPage = { readonly kind: 'refs'; readonly ids: readonly string[] } | { readonly kind: 'records'; readonly records: readonly PlatformRecord[] };

export function searchPage(concept: MappedConcept, body: unknown): SearchPage {
  if (!isRecord(body)) throw new PlatformShapeError(`${concept.name}: search response is not an object`);
  if (concept.search.kind === 'members') {
    const list = body.member ?? [];
    if (!Array.isArray(list)) throw new PlatformShapeError(`${concept.name}: search "member" is not a list`);
    return { kind: 'records', records: list.filter(isRecord) };
  }
  const list = body[concept.search.listKey] ?? [];
  if (!Array.isArray(list)) throw new PlatformShapeError(`${concept.name}: search "${concept.search.listKey}" is not a list`);
  return { kind: 'refs', ids: list.map(refId).filter((x): x is string => x !== null) };
}

// ---------------------------------------------------------------------------
// References (relationships)

function refId(ref: unknown): string | null {
  return isRecord(ref) && typeof ref.identifier === 'string' && ref.identifier !== '' ? ref.identifier : null;
}

/** Ids of the objects a relationship points to, from the read response of its `from` object. */
export function relationshipIds(rel: MappedRelationship, record: PlatformRecord): string[] {
  const value = record[rel.field];
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw new PlatformShapeError(`${rel.name}: "${rel.field}" is not a list`);
  const refs: unknown[] = [];
  for (const entry of value) {
    if (rel.shape === 'list') refs.push(entry);
    else if (rel.shape === 'where') refs.push(isRecord(entry) ? entry.where : undefined);
    else if (isRecord(entry) && Array.isArray(entry.elements)) refs.push(...entry.elements);
  }
  // A Change Action may name the same item in several proposed changes: keep each id once.
  return [...new Set(refs.map(refId).filter((x): x is string => x !== null))];
}

/** A reference as the services write it (offline transport). */
export function makeRef(conceptName: string, id: string, readPath: string): PlatformRef {
  const concept = conceptOf(conceptName);
  return { source: 'offline', type: concept.platformType, identifier: id, relativePath: readPath };
}

/** The inverse of relationshipIds, for the offline transport. */
export function relationshipField(rel: MappedRelationship, refs: readonly PlatformRef[]): unknown[] {
  switch (rel.shape) {
    case 'list':
      return [...refs];
    case 'where':
      return refs.map((where) => ({ where }));
    case 'elements':
      return refs.length ? [{ elements: [...refs] }] : [];
  }
}

/** Wraps records the way the Engineering services do. */
export function memberList(records: readonly PlatformRecord[]): MemberList {
  return { totalItems: records.length, member: [...records] };
}
