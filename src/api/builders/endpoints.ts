/**
 * Endpoint templates and paging limits for the builders: config/endpoints.json with the paths in
 * use (src/api/platform-values.ts: the defaults, or the widget settings applied at start).
 */
import raw from '../../../config/endpoints.json';
import app from '../../../config/app.json';
import { withPaths } from '../platform-values';

/** An endpoint template (validated again by the gateway). */
export function endpoint(key: string): { service: string; method: string; path: string } {
  const ep = (withPaths(raw).endpoints as Record<string, { service: string; method: string; path: string }>)[key];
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
