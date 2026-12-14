/**
 * Builds the search request of a concept (one page of ids).
 */
import { conceptOf } from '../platform-model';
import type { ApiRequest } from '../types';
import { endpoint, limits } from './endpoints';

export interface PageOptions {
  /** 1-based page number. */
  readonly page: number;
  readonly pageSize?: number;
  /** `$searchStr`; omitted when empty, so the service returns every object the user may see. */
  readonly searchText?: string;
}

/**
 * One page of the search service of a concept, e.g.
 * `GET .../dsiss/issue/search?$searchStr=crack&$top=100&$skip=0`.
 * The service takes no filter, attribute list or sort: the engine does those after reading.
 */
export function buildSearchRequest(conceptName: string, options: PageOptions): ApiRequest {
  const pageSize = options.pageSize ?? limits.pageSize;
  if (!Number.isInteger(options.page) || options.page < 1) throw new Error('page must be an integer >= 1');
  if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > limits.maxPageSize) {
    throw new Error(`pageSize must be 1..${limits.maxPageSize}`);
  }
  if (!conceptName) throw new Error('concept is required');
  const concept = conceptOf(conceptName);
  const ep = endpoint(concept.searchEndpoint);
  const text = options.searchText?.trim();
  return {
    method: ep.method,
    service: ep.service,
    path: ep.path,
    query: { ...(text ? { $searchStr: text } : {}), $top: pageSize, $skip: (options.page - 1) * pageSize },
    purpose: `Search ${concept.displayName} (page ${options.page})`,
  };
}
