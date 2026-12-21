/**
 * Endpoint templates and paging limits for the builders: config/endpoints.json with the paths
 * from config/platform-values.json.
 */
import raw from '../../../config/endpoints.json';
import app from '../../../config/app.json';
import { withPaths } from '../platform-values';

const templates = withPaths(raw).endpoints as Record<string, { service: string; method: string; path: string }>;

/** An endpoint template (validated again by the gateway). */
export function endpoint(key: string): { service: string; method: string; path: string } {
  const ep = templates[key];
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
