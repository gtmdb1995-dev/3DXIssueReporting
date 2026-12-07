import { buildExpandRequests } from '../api/builders';
import type { ReadOnlyGateway } from '../api/gateway';
import type { Direction, ExpandResponse, PlatformObject, RelationshipDef, SchemaResponse } from '../api/types';
import { ApiError, errorText } from './api-error';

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

/** Follows one relationship from one object. */
export async function expandOne(
  gateway: ReadOnlyGateway,
  concept: string,
  id: string,
  relationship: string,
  direction: Direction,
  select: readonly string[] = [],
): Promise<readonly PlatformObject[]> {
  const [request] = buildExpandRequests(concept, [id], relationship, { direction, select });
  if (!request) return [];
  const response = await gateway.send(request);
  if (response.status !== 200) throw new ApiError(response.status, errorText(response.body, response.status));
  return (response.body as ExpandResponse).items;
}
