/**
 * DEVELOPER NOTE – endpoint templates and limits for the builders
 * Reads config/endpoints.json (paths) and config/app.json (page size, batch sizes, caps). Paths
 * are TODO_VERIFY placeholders until checked on the real platform (CLAUDE.md hard rule 6).
 */
import raw from '../../../config/endpoints.json';
import app from '../../../config/app.json';

type Key = 'search' | 'classification' | 'typeInfo';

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
  /** Ids per "linked to" search (relations through the index). */
  relatedBatchSize: app.relatedBatchSize,
  maxLinkedIds: 200,
  /** Database reads of classification attributes per refresh. */
  maxClassificationReads: app.maxClassificationReads,
  cacheSeconds: app.cacheSeconds,
  minRefreshSeconds: app.minRefreshSeconds,
} as const;
