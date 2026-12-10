/**
 * Space relations: where each logical part is meant to be (its intended space and intended
 * catalog part) against where its physical part is. Everything is read from the search index,
 * relations in batches (engine/expand.ts followViaIndex); nothing is written.
 *
 * The model (names illustrative, TODO_VERIFY in the platform spike):
 *   Logical Part ──spaceAssignment──▶ Design Space (Reference)      intended space
 *   Logical Part ──intendedPart─────▶ Catalog Part                   intended part
 *   Logical Part ──implementRelation▶ Physical Part                  placed
 *   Physical Part ─inVolume─────────▶ Physical Volume                any level between part and system
 *   Physical Volume ─volumeSpace────▶ Design Space                   actual space
 *
 * Status of a logical part, first match wins:
 *   noIntendedSpace   no space assignment
 *   placed            implemented, and its physical part is in a volume of the intended space
 *   wrongSpace        implemented, in a volume of another space
 *   noVolume          implemented, but its physical part is under no volume (breaks the rule that
 *                     every part of a system in a space sits under that system's volume)
 *   implementMissing  not implemented, but a physical part with the same instance identifier exists
 *   notPlaced         nothing physical yet: drag its intended catalog part to the native client
 */
import type { PlatformObject, SchemaResponse } from '../api/types';
import { followViaIndex } from './expand';
import type { Reader } from './reader';
import { runSearch } from './search';

export const SPACE_MODEL = {
  logicalPart: 'LogicalPart',
  system: 'LogicalSystem',
  space: 'DesignSpace',
  volume: 'PhysicalVolume',
  physicalPart: 'PhysicalPart',
  catalogPart: 'CatalogPart',
  inSystem: 'inSystem',
  spaceAssignment: 'spaceAssignment',
  intendedPart: 'intendedPart',
  implementRelation: 'implementRelation',
  inVolume: 'inVolume',
  volumeSpace: 'volumeSpace',
} as const;

export type SpaceStatus = 'placed' | 'wrongSpace' | 'noVolume' | 'implementMissing' | 'notPlaced' | 'noIntendedSpace';

export const SPACE_STATUSES: readonly SpaceStatus[] = ['placed', 'wrongSpace', 'noVolume', 'implementMissing', 'notPlaced', 'noIntendedSpace'];

export const SPACE_STATUS_LABELS: Record<SpaceStatus, string> = {
  placed: 'Placed in intended space',
  wrongSpace: 'Wrong space',
  noVolume: 'Placed, under no volume',
  implementMissing: 'Implement relation missing',
  notPlaced: 'Not placed',
  noIntendedSpace: 'No intended space',
};

export interface Ref {
  readonly id: string;
  readonly type: string;
  readonly name: string;
  readonly title: string;
}

export interface SpaceRow {
  /** The logical part. */
  readonly part: Ref;
  readonly kind: string;
  readonly system?: Ref & { readonly code: string };
  readonly intendedSpace?: Ref;
  readonly intendedPart?: Ref & { readonly revision: string };
  /** The physical part: the implemented one, or the one found by its instance identifier. */
  readonly physicalPart?: Ref;
  readonly volume?: Ref;
  readonly actualSpace?: Ref;
  /** The volume of this system in the intended space: where to drop the intended part. */
  readonly targetVolume?: Ref;
  readonly status: SpaceStatus;
}

export interface SpaceReport {
  readonly rows: readonly SpaceRow[];
  /** Logical parts on the platform; more than rows when the row cap was reached. */
  readonly total: number;
  readonly truncated: boolean;
}

/** Problems that stop the report: the platform schema lacks part of the space model. */
export function spaceModelProblems(schema: SchemaResponse): string[] {
  const concepts = new Set(schema.concepts.map((c) => c.name));
  const rels = new Set(schema.relationships.map((r) => r.name));
  const missing = [
    ...[SPACE_MODEL.logicalPart, SPACE_MODEL.system, SPACE_MODEL.space, SPACE_MODEL.volume, SPACE_MODEL.physicalPart, SPACE_MODEL.catalogPart].filter((c) => !concepts.has(c)),
    ...[SPACE_MODEL.inSystem, SPACE_MODEL.spaceAssignment, SPACE_MODEL.intendedPart, SPACE_MODEL.implementRelation, SPACE_MODEL.inVolume, SPACE_MODEL.volumeSpace].filter((r) => !rels.has(r)),
  ];
  return missing.length ? [`The space model is not available on this platform (missing: ${missing.join(', ')})`] : [];
}

const str = (o: PlatformObject, a: string) => {
  const v = o.attributes[a];
  return v === null || v === undefined ? '' : String(v);
};
const ref = (o: PlatformObject): Ref => ({ id: o.id, type: o.type, name: str(o, 'name'), title: str(o, 'title') });
const first = (m: Map<string, PlatformObject[]>, id: string): PlatformObject | undefined => m.get(id)?.[0];

/** Instance identifiers per search, when looking for physical parts without an implement relation. */
const IDENTIFIER_BATCH = 100;

export interface SpaceReportOptions {
  readonly maxRows?: number;
}

/** Reads the space model through the index and works out the status of every logical part. */
export async function runSpaceReport(reader: Reader, schema: SchemaResponse, options: SpaceReportOptions = {}): Promise<SpaceReport> {
  const problems = spaceModelProblems(schema);
  if (problems.length) throw new Error(problems.join('; '));
  const M = SPACE_MODEL;
  const follow = (ids: readonly string[], rel: string, select: string[]) => followViaIndex(reader, schema, ids, rel, 'out', select);

  // 1. The logical parts, and what the logical side says about them.
  const parts = await runSearch(reader, { concept: M.logicalPart, select: ['name', 'title', 'kind'] }, options.maxRows ? { maxRows: options.maxRows } : {});
  const ids = parts.rows.map((o) => o.id);
  const systems = await follow(ids, M.inSystem, ['name', 'title', 'systemCode']);
  const intended = await follow(ids, M.spaceAssignment, ['name', 'title']);
  const catalog = await follow(ids, M.intendedPart, ['name', 'title', 'revision']);
  const implemented = await follow(ids, M.implementRelation, ['name', 'title']);

  // 2. Physical parts with the same instance identifier, for parts without an implement relation.
  const unimplemented = parts.rows.filter((o) => !first(implemented, o.id) && first(intended, o.id));
  const byIdentifier = new Map<string, PlatformObject>();
  const names = [...new Set(unimplemented.map((o) => str(o, 'name')).filter(Boolean))];
  for (let i = 0; i < names.length; i += IDENTIFIER_BATCH) {
    const batch = names.slice(i, i + IDENTIFIER_BATCH);
    const found = await runSearch(reader, { concept: M.physicalPart, select: ['name', 'title'], filter: { attribute: 'name', op: 'in', value: batch } });
    for (const o of found.rows) if (!byIdentifier.has(str(o, 'name'))) byIdentifier.set(str(o, 'name'), o);
  }

  // 3. Where the physical parts are: their volume, and the volume's Design Space.
  const physicalIds = [...new Set([...[...implemented.values()].flat().map((o) => o.id), ...[...byIdentifier.values()].map((o) => o.id)])];
  const volumeOf = await follow(physicalIds, M.inVolume, ['name', 'title', 'systemCode']);
  // All volumes (one per system per space: few), to find where to drop a part that is not placed.
  const volumes = await runSearch(reader, { concept: M.volume, select: ['name', 'title', 'systemCode'] });
  const spaceOfVolume = await follow(volumes.rows.map((o) => o.id), M.volumeSpace, ['name', 'title']);
  const target = new Map<string, PlatformObject>();
  for (const v of volumes.rows) {
    const space = first(spaceOfVolume, v.id);
    if (space) target.set(`${str(v, 'systemCode')}|${space.id}`, v);
  }

  const rows = parts.rows.map((o): SpaceRow => {
    const sys = first(systems, o.id);
    const space = first(intended, o.id);
    const cat = first(catalog, o.id);
    const impl = first(implemented, o.id);
    const physical = impl ?? (space ? byIdentifier.get(str(o, 'name')) : undefined);
    const volume = physical ? first(volumeOf, physical.id) : undefined;
    const actual = volume ? first(spaceOfVolume, volume.id) : undefined;
    const code = sys ? str(sys, 'systemCode') : '';
    const drop = space ? target.get(`${code}|${space.id}`) : undefined;
    const status: SpaceStatus = !space
      ? 'noIntendedSpace'
      : impl
        ? !volume || !actual
          ? 'noVolume'
          : actual.id === space.id
            ? 'placed'
            : 'wrongSpace'
        : physical
          ? 'implementMissing'
          : 'notPlaced';
    return {
      part: ref(o),
      kind: str(o, 'kind'),
      ...(sys ? { system: { ...ref(sys), code } } : {}),
      ...(space ? { intendedSpace: ref(space) } : {}),
      ...(cat ? { intendedPart: { ...ref(cat), revision: str(cat, 'revision') } } : {}),
      ...(physical ? { physicalPart: ref(physical) } : {}),
      ...(volume ? { volume: ref(volume) } : {}),
      ...(actual ? { actualSpace: ref(actual) } : {}),
      ...(drop ? { targetVolume: ref(drop) } : {}),
      status,
    };
  });
  return { rows, total: parts.total, truncated: parts.truncated };
}

/** Number of logical parts per intended space and status ("" = no intended space). */
export function spaceMatrix(rows: readonly SpaceRow[]): { spaces: { key: string; label: string }[]; counts: Map<string, Map<SpaceStatus, number>> } {
  const labels = new Map<string, string>();
  const counts = new Map<string, Map<SpaceStatus, number>>();
  for (const r of rows) {
    const key = r.intendedSpace?.id ?? '';
    labels.set(key, r.intendedSpace?.title ?? '(no intended space)');
    const m = counts.get(key) ?? new Map<SpaceStatus, number>();
    m.set(r.status, (m.get(r.status) ?? 0) + 1);
    counts.set(key, m);
  }
  const spaces = [...labels].map(([key, label]) => ({ key, label })).sort((a, b) => (a.key === '' ? 1 : b.key === '' ? -1 : a.label.localeCompare(b.label)));
  return { spaces, counts };
}
