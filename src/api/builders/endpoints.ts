/**
 * Endpoint templates and paging limits for the builders, from config/endpoints.json.
 */
import raw from '../../../config/endpoints.json';
import app from '../../../config/app.json';

/** An endpoint template from config/endpoints.json (validated again by the gateway). */
export function endpoint(key: string): { service: string; method: string; path: string } {
  const ep = (raw.endpoints as Record<string, { service: string; method: string; path: string }>)[key];
  if (!ep) throw new Error(`endpoint "${key}" missing from config/endpoints.json`);
  return ep;
}

export const limits = {
  pageSize: app.pageSize,
  /** `$top` accepts at most 1000 (R2026x search services). */
  maxPageSize: 1000,
  maxRowsPerRefresh: app.maxRowsPerRefresh,
  /** Parallel object reads per refresh. */
  readConcurrency: app.readConcurrency,
} as const;
