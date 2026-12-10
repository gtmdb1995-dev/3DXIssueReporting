/**
 * DEVELOPER NOTE – runs one search over all its pages, up to the row cap.
 */
import { buildSearchRequests, limits } from '../api/builders';
import type { LinkedTo, PlatformObject, QuerySpec, SearchResponse } from '../api/types';
import { ApiError, errorText } from './api-error';
import type { Reader } from './reader';

export interface SearchResult {
  readonly rows: readonly PlatformObject[];
  /** Number of matching objects on the platform. */
  readonly total: number;
  /** True when the row cap stopped fetching before all matches were loaded. */
  readonly truncated: boolean;
  readonly pages: number;
}

export interface SearchOptions {
  readonly pageSize?: number;
  /** Hard cap per refresh (config/app.json maxRowsPerRefresh). */
  readonly maxRows?: number;
  /** Only objects linked to these ids (relations through the index). */
  readonly linkedTo?: LinkedTo;
}

/** Fetches every page of a QuerySpec through the gateway, up to the row cap. */
export async function runSearch(gateway: Reader, spec: QuerySpec, options: SearchOptions = {}): Promise<SearchResult> {
  const pageSize = options.pageSize ?? limits.pageSize;
  const maxRows = Math.min(options.maxRows ?? limits.maxRowsPerRefresh, limits.maxRowsPerRefresh);
  const rows: PlatformObject[] = [];
  let total = 0;
  let page = 0;
  while (rows.length < maxRows) {
    page += 1;
    const size = Math.min(pageSize, maxRows - rows.length);
    // Pages keep a fixed size so skip stays aligned; only the rows needed to reach the cap are kept.
    const [request] = buildSearchRequests(spec, { page, pageSize, ...(options.linkedTo ? { linkedTo: options.linkedTo } : {}) });
    if (!request) break;
    const response = await gateway.send(request);
    if (response.status !== 200) throw new ApiError(response.status, errorText(response.body, response.status));
    const body = response.body as SearchResponse;
    total = body.total;
    rows.push(...body.items.slice(0, size));
    if (body.items.length < pageSize || rows.length >= total) break;
  }
  return { rows, total, truncated: rows.length < total, pages: page };
}
