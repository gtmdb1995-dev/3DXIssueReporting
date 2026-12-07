import type { ApiRequest } from '../types';
import { endpoint } from './endpoints';
import { fillPath } from './path';

/** Reads one object with the given attributes. */
export function buildObjectRequest(concept: string, id: string, select: readonly string[]): ApiRequest {
  const ep = endpoint('object');
  return {
    method: ep.method,
    service: ep.service,
    path: fillPath(ep.path, { type: concept, id }),
    ...(select.length ? { query: { select: select.join(',') } } : {}),
    purpose: `Read ${concept} ${id}`,
  };
}
