/**
 * DEVELOPER NOTE – request builder: search the index
 * One search request per page. `linkedTo` asks for "objects linked to any of these ids", which is
 * how relations are followed through the index instead of reading objects one by one.
 */
import type { ApiRequest, LinkedTo, QuerySpec, SearchBody } from '../types';
import { endpoint, limits } from './endpoints';

export interface PageOptions {
  /** 1-based page number. */
  readonly page: number;
  readonly pageSize?: number;
  /** Only objects linked to these ids (relations through the index). */
  readonly linkedTo?: LinkedTo;
}

/** One search call for one page of a QuerySpec. */
export function buildSearchRequests(spec: QuerySpec, options: PageOptions): ApiRequest[] {
  const pageSize = options.pageSize ?? limits.pageSize;
  if (!Number.isInteger(options.page) || options.page < 1) throw new Error('page must be an integer >= 1');
  if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > limits.maxPageSize) {
    throw new Error(`pageSize must be 1..${limits.maxPageSize}`);
  }
  if (!spec.concept) throw new Error('concept is required');
  const linked = options.linkedTo;
  if (linked) {
    if (!linked.relationship) throw new Error('linkedTo needs a relationship');
    if (linked.direction !== 'out' && linked.direction !== 'in') throw new Error('linkedTo direction must be out or in');
    if (linked.ids.length < 1 || linked.ids.length > limits.maxLinkedIds) throw new Error(`linkedTo needs 1..${limits.maxLinkedIds} ids`);
  }
  const ep = endpoint('search');
  const body: SearchBody = {
    type: spec.concept,
    select: [...spec.select],
    ...(spec.filter ? { where: spec.filter } : {}),
    ...(spec.orderBy ? { orderBy: spec.orderBy } : {}),
    ...(linked ? { linkedTo: { relationship: linked.relationship, direction: linked.direction, ids: [...linked.ids] } } : {}),
    top: pageSize,
    skip: (options.page - 1) * pageSize,
  };
  const what = linked ? `${spec.concept} linked to ${linked.ids.length} object${linked.ids.length === 1 ? '' : 's'} via ${linked.relationship} (${linked.direction})` : spec.concept;
  return [
    {
      method: ep.method,
      service: ep.service,
      path: ep.path,
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body,
      purpose: `Search ${what} (page ${options.page})`,
    },
  ];
}
