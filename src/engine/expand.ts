/**
 * DEVELOPER NOTE – following relationships
 * "Which Change Actions resolve these Issues?" is answered with index searches in batches
 * (followViaIndex), never by opening each object. See PLAN.md M9.
 */
import { limits } from '../api/builders';
import type { Direction, PlatformObject, RelationshipDef, SchemaResponse } from '../api/types';
import type { Reader } from './reader';
import { runSearch } from './search';

export interface RelationshipView {
  readonly relationship: RelationshipDef;
  readonly direction: Direction;
  /** Display label from the point of view of the starting concept. */
  readonly label: string;
  /** Concept on the other end. */
  readonly target: string;
}

/** Relationships that can be followed from a concept, in both directions. */
export function relationshipsOf(schema: SchemaResponse, concept: string): RelationshipView[] {
  const views: RelationshipView[] = [];
  for (const rel of schema.relationships) {
    if (rel.from === concept) views.push({ relationship: rel, direction: 'out', label: rel.displayName, target: rel.to });
    if (rel.to === concept) {
      const from = schema.concepts.find((c) => c.name === rel.from)?.displayName ?? rel.from;
      views.push({ relationship: rel, direction: 'in', label: `${rel.displayName} (from ${from})`, target: rel.from });
    }
  }
  return views;
}

export interface FollowOptions {
  /** Ids per search (config/app.json relatedBatchSize). */
  readonly batchSize?: number;
  /** Searches running at the same time. */
  readonly concurrency?: number;
}

/**
 * Follows one relationship from many objects at once, through the search index: one search per
 * batch of ids ("objects of the other type linked to any of these"), not one read per object.
 * Returns, for every given id, the objects linked to it (an empty list when there are none).
 * `select` must hold indexed attributes of the target only.
 */
export async function followViaIndex(
  reader: Reader,
  schema: SchemaResponse,
  ids: readonly string[],
  relationship: string,
  direction: Direction,
  select: readonly string[],
  options: FollowOptions = {},
): Promise<Map<string, PlatformObject[]>> {
  const rel = schema.relationships.find((r) => r.name === relationship);
  if (!rel) throw new Error(`unknown relationship "${relationship}"`);
  const target = direction === 'out' ? rel.to : rel.from;
  const unique = [...new Set(ids)];
  const out = new Map<string, PlatformObject[]>(unique.map((id) => [id, []]));
  const size = Math.max(1, Math.min(options.batchSize ?? limits.relatedBatchSize, limits.maxLinkedIds));
  const batches: string[][] = [];
  for (let i = 0; i < unique.length; i += size) batches.push(unique.slice(i, i + size));
  let next = 0;
  const worker = async () => {
    while (next < batches.length) {
      const batch = batches[next++] as string[];
      const result = await runSearch(reader, { concept: target, select }, { linkedTo: { relationship, direction, ids: batch } });
      if (result.truncated) throw new Error(`Too many objects linked via ${rel.displayName}: add a filter first`);
      for (const obj of result.rows) {
        const { linkedFrom, ...plain } = obj;
        for (const id of linkedFrom ?? []) out.get(id)?.push(plain);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(options.concurrency ?? 2, batches.length) }, worker));
  return out;
}
