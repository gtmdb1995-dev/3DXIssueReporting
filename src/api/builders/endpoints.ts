import raw from '../../../config/endpoints.json';
import app from '../../../config/app.json';

type Key = 'search' | 'object' | 'expand' | 'typeInfo';

/** Endpoint templates from config/endpoints.json (validated again by the gateway). */
export function endpoint(key: Key): { service: string; method: string; path: string } {
  const ep = (raw.endpoints as Record<string, { service: string; method: string; path: string }>)[key];
  if (!ep) throw new Error(`endpoint "${key}" missing from config/endpoints.json`);
  return ep;
}

export const limits = {
  pageSize: app.pageSize,
  maxPageSize: 1000,
  maxRowsPerRefresh: app.maxRowsPerRefresh,
  maxExpandItems: 1000,
} as const;
