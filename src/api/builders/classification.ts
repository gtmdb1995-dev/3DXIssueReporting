import type { ApiRequest } from '../types';
import { endpoint } from './endpoints';
import { fillPath } from './path';

/**
 * Reads the classification attributes of one object from the database. Only used for
 * classification attributes that are not in the search index, and only when a report uses them
 * (engine/classification.ts caps and caches these reads).
 */
export function buildClassificationRequest(concept: string, id: string, select: readonly string[]): ApiRequest {
  if (select.length === 0) throw new Error('select at least one classification attribute');
  const ep = endpoint('classification');
  return {
    method: ep.method,
    service: ep.service,
    path: fillPath(ep.path, { type: concept, id }),
    query: { select: [...select].sort().join(',') },
    purpose: `Read classification of ${concept} ${id}`,
  };
}
