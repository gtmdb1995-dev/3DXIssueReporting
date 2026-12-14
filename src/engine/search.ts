/**
 * The Query panel's search: runs a QuerySpec (search ids, read each object, then filter, sort
 * and select here) through the read-only gateway.
 */
import type { ReadOnlyGateway } from '../api/gateway';
import { conceptOf } from '../api/platform-model';
import type { PlatformObject, QuerySpec } from '../api/types';
import { matchesFilter, project, QueryError, sortObjects, validateQuery } from './query';
import { PlatformReader } from './reader';

export interface SearchResult {
  /** Objects that meet the filter, sorted, with the selected attributes. */
  readonly rows: readonly PlatformObject[];
  /** Number of rows (objects that meet the filter among those loaded). */
  readonly total: number;
  /** Objects read from the platform before the filter. */
  readonly loaded: number;
  /** True when the row cap stopped loading; there may be more objects on the platform. */
  readonly truncated: boolean;
  /** Search pages requested. */
  readonly pages: number;
}

export interface SearchOptions {
  readonly pageSize?: number;
  /** Hard cap per refresh (config/app.json maxRowsPerRefresh). */
  readonly maxRows?: number;
  /** Share reads with later relationship calls (one reader per run). */
  readonly reader?: PlatformReader;
  /** Relationship `$fields` to read along with each object. */
  readonly fields?: readonly string[];
}

/**
 * Runs a QuerySpec: search (ids), read each object, then filter, sort and select here.
 * The filter is checked before any call, so a wrong query costs nothing.
 */
export async function runSearch(gateway: ReadOnlyGateway, spec: QuerySpec, options: SearchOptions = {}): Promise<SearchResult> {
  let def;
  try {
    def = conceptOf(spec.concept);
  } catch {
    throw new QueryError(`unknown concept "${spec.concept}"`);
  }
  const { filter, orderBy } = validateQuery(def, spec);
  const reader = options.reader ?? new PlatformReader(gateway);
  const found = await reader.search(def.name, {
    ...(spec.searchText ? { searchText: spec.searchText } : {}),
    ...(options.pageSize ? { pageSize: options.pageSize } : {}),
    ...(options.maxRows ? { maxRows: options.maxRows } : {}),
    ...(options.fields ? { fields: options.fields } : {}),
  });
  let rows = filter ? found.objects.filter((o) => matchesFilter(o, filter)) : [...found.objects];
  if (orderBy) rows = sortObjects(rows, orderBy);
  return {
    rows: rows.map((o) => project(o, spec.select)),
    total: rows.length,
    loaded: found.objects.length,
    truncated: found.truncated,
    pages: found.pages,
  };
}
