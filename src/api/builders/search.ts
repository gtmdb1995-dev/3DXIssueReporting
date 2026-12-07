import type { ApiRequest, QuerySpec, SearchBody } from '../types';
import { endpoint, limits } from './endpoints';

export interface PageOptions {
  /** 1-based page number. */
  readonly page: number;
  readonly pageSize?: number;
}

/** One search call for one page of a QuerySpec. */
export function buildSearchRequests(spec: QuerySpec, options: PageOptions): ApiRequest[] {
  const pageSize = options.pageSize ?? limits.pageSize;
  if (!Number.isInteger(options.page) || options.page < 1) throw new Error('page must be an integer >= 1');
  if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > limits.maxPageSize) {
    throw new Error(`pageSize must be 1..${limits.maxPageSize}`);
  }
  if (!spec.concept) throw new Error('concept is required');
  const ep = endpoint('search');
  const body: SearchBody = {
    type: spec.concept,
    select: [...spec.select],
    ...(spec.filter ? { where: spec.filter } : {}),
    ...(spec.orderBy ? { orderBy: spec.orderBy } : {}),
    top: pageSize,
    skip: (options.page - 1) * pageSize,
  };
  return [
    {
      method: ep.method,
      service: ep.service,
      path: ep.path,
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body,
      purpose: `Search ${spec.concept} (page ${options.page})`,
    },
  ];
}
