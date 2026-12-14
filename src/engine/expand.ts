/**
 * Relationships of an object: which ones a concept has (both directions), and following one
 * from one object through the read-only gateway.
 */
import type { ReadOnlyGateway } from '../api/gateway';
import type { Direction, PlatformObject, RelationshipDef, SchemaResponse } from '../api/types';
import { project } from './query';
import { PlatformReader } from './reader';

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

/**
 * Follows one relationship from one object. Pass the run's reader to share its cache;
 * "in" is costly without one (see PlatformReader.related).
 */
export async function expandOne(
  gateway: ReadOnlyGateway,
  concept: string,
  id: string,
  relationship: string,
  direction: Direction,
  select: readonly string[] = [],
  reader: PlatformReader = new PlatformReader(gateway),
): Promise<readonly PlatformObject[]> {
  const objects = await reader.related(concept, id, relationship, direction);
  return objects.map((o) => project(o, select));
}
