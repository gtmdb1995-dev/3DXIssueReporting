import type { ApiRequest, Direction } from '../types';
import { endpoint, limits } from './endpoints';
import { fillPath } from './path';

export interface ExpandOptions {
  readonly direction?: Direction;
  readonly select?: readonly string[];
  readonly top?: number;
}

/**
 * Follows one relationship level for each id (one call per id). "out" follows from → to
 * (Issue → its CAs); "in" follows to → from (CA → the Issues it resolves).
 */
export function buildExpandRequests(
  concept: string,
  ids: readonly string[],
  relationship: string,
  options: ExpandOptions = {},
): ApiRequest[] {
  const direction = options.direction ?? 'out';
  const top = options.top ?? limits.maxExpandItems;
  if (!Number.isInteger(top) || top < 1 || top > limits.maxExpandItems) {
    throw new Error(`top must be 1..${limits.maxExpandItems}`);
  }
  const ep = endpoint('expand');
  return ids.map((id) => ({
    method: ep.method,
    service: ep.service,
    path: fillPath(ep.path, { type: concept, id, relationship }),
    query: {
      direction,
      top,
      ...(options.select?.length ? { select: options.select.join(',') } : {}),
    },
    purpose: `Expand ${concept} ${id} via ${relationship} (${direction})`,
  }));
}
