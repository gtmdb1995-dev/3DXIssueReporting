/**
 * Builds the read request of one object, with the relationship blocks asked for.
 */
import { conceptOf } from '../platform-model';
import type { ApiRequest } from '../types';
import { endpoint } from './endpoints';
import { fillPath } from './path';

/**
 * Reads one object, e.g. `GET .../dsiss/issue/{id}?$fields=resolvedBy`.
 * `fields` are the extra `$fields` blocks (relationships) to include; the base attributes always come.
 */
export function buildReadRequest(conceptName: string, id: string, fields: readonly string[] = []): ApiRequest {
  const concept = conceptOf(conceptName);
  // ".../issue/search" is the search service, so "search" can never be read as an id.
  if (id === 'search') throw new Error('"search" is a reserved path segment, not an object id');
  const ep = endpoint(concept.readEndpoint);
  const extra = [...new Set(fields)].sort();
  return {
    method: ep.method,
    service: ep.service,
    path: fillPath(ep.path, { id }),
    ...(extra.length ? { query: { $fields: extra.join(',') } } : {}),
    purpose: `Read ${concept.displayName} ${id}${extra.length ? ` with ${extra.join(', ')}` : ''}`,
  };
}
