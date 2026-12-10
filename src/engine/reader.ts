/**
 * Reads platform objects through the gateway, with a cache per run.
 *
 * The R2026x services work in two steps: a search returns references (ids), and each object is
 * then read on its own (`GET .../issue/{id}`). Relationships come back in that same read when
 * asked for with `$fields`. This class does those calls, at most `concurrency` at a time, and
 * reads every object only once per run, so a dataset that shows an Issue and follows its
 * Change Actions does not read the Issue twice.
 */
import { buildReadRequest, buildSearchRequest, limits } from '../api/builders';
import type { ReadOnlyGateway } from '../api/gateway';
import { readRecord, relationshipIds, searchPage, toPlatformObject } from '../api/platform-mapping';
import { conceptOf, relationshipOf, type MappedRelationship } from '../api/platform-model';
import type { ApiRequest, Direction, PlatformObject, PlatformRecord } from '../api/types';
import { ApiError, errorText } from './api-error';
import { QueryError } from './query';

export interface SearchAllOptions {
  readonly searchText?: string;
  readonly pageSize?: number;
  /** Stop after this many objects (config/app.json maxRowsPerRefresh at most). */
  readonly maxRows?: number;
  /** Relationship `$fields` to include when the objects are read, so following them later needs no extra call. */
  readonly fields?: readonly string[];
}

export interface SearchAllResult {
  readonly objects: readonly PlatformObject[];
  readonly pages: number;
  /** True when the row cap stopped the search; there may be more objects on the platform. */
  readonly truncated: boolean;
}

interface CacheEntry {
  readonly fields: ReadonlySet<string>;
  readonly record: Promise<PlatformRecord>;
}

/** Runs `work` for every item, at most `limit` at a time, keeping the order of the results (used by run-dataset). */
export async function pool<T, R>(items: readonly T[], limit: number, work: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  const runners = Array.from({ length: Math.min(Math.max(1, limit), items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await work(items[i] as T);
    }
  });
  await Promise.all(runners);
  return results;
}

export class PlatformReader {
  private readonly cache = new Map<string, CacheEntry>();
  private readonly reverse = new Map<string, Promise<ReadonlyMap<string, readonly string[]>>>();
  private readonly concurrency: number;
  /** True once a reverse lookup could not see every object (row cap reached). */
  incomplete = false;

  constructor(
    private readonly gateway: ReadOnlyGateway,
    options: { concurrency?: number } = {},
  ) {
    this.concurrency = Math.max(1, options.concurrency ?? limits.readConcurrency);
  }

  private active = 0;
  private readonly waiting: (() => void)[] = [];

  /**
   * Sends one request, with at most `concurrency` requests in flight for the whole run, however
   * many loops call in parallel (one dataset may follow several relationships at once).
   */
  private async send(request: ApiRequest): Promise<unknown> {
    if (this.active >= this.concurrency) await new Promise<void>((resolve) => this.waiting.push(resolve));
    this.active += 1;
    try {
      const response = await this.gateway.send(request);
      if (response.status !== 200) throw new ApiError(response.status, errorText(response.body, response.status));
      return response.body;
    } finally {
      this.active -= 1;
      this.waiting.shift()?.();
    }
  }

  /** Pages through the search service, then reads every object found. */
  async search(conceptName: string, options: SearchAllOptions = {}): Promise<SearchAllResult> {
    const concept = conceptOf(conceptName);
    const pageSize = options.pageSize ?? limits.pageSize;
    const maxRows = Math.min(options.maxRows ?? limits.maxRowsPerRefresh, limits.maxRowsPerRefresh);
    const ids: string[] = [];
    const seen = new Set<string>();
    let truncated = false;
    let pages = 0;

    while (ids.length < maxRows) {
      pages += 1;
      const body = await this.send(buildSearchRequest(concept.name, { page: pages, pageSize, ...(options.searchText ? { searchText: options.searchText } : {}) }));
      const page = searchPage(concept, body);
      const found: string[] = [];
      if (page.kind === 'refs') found.push(...page.ids);
      else {
        // The Engineering search returns the objects themselves: keep them, no read needed.
        for (const record of page.records) {
          const id = typeof record.id === 'string' ? record.id : '';
          if (!id) continue;
          found.push(id);
          if (!this.cache.has(this.key(concept.name, id))) this.cache.set(this.key(concept.name, id), { fields: new Set(), record: Promise.resolve(record) });
        }
      }
      for (const id of found) {
        if (seen.has(id)) continue;
        if (ids.length >= maxRows) {
          truncated = true;
          break;
        }
        seen.add(id);
        ids.push(id);
      }
      if (found.length < pageSize) break;
      // A full last page at the cap: the platform may have more.
      if (ids.length >= maxRows) truncated = true;
    }

    const objects = await this.readMany(concept.name, ids, options.fields ?? []);
    return { objects, pages, truncated };
  }

  private key(conceptName: string, id: string): string {
    return `${conceptName}|${id}`;
  }

  /** The raw platform record of one object, with at least the given `$fields`. */
  readRecord(conceptName: string, id: string, fields: readonly string[] = []): Promise<PlatformRecord> {
    const key = this.key(conceptName, id);
    const hit = this.cache.get(key);
    if (hit && fields.every((f) => hit.fields.has(f))) return hit.record;
    // Ask for what was read before as well, so the cached record never loses fields.
    const all = new Set([...(hit?.fields ?? []), ...fields]);
    const concept = conceptOf(conceptName);
    const record = this.send(buildReadRequest(concept.name, id, [...all])).then((body) => readRecord(concept, body));
    this.cache.set(key, { fields: all, record });
    // A failed read is not cached, so a later attempt can try again.
    record.catch(() => {
      if (this.cache.get(key)?.record === record) this.cache.delete(key);
    });
    return record;
  }

  async read(conceptName: string, id: string, fields: readonly string[] = []): Promise<PlatformObject> {
    return toPlatformObject(conceptOf(conceptName), await this.readRecord(conceptName, id, fields));
  }

  /** Reads several objects, in the order of `ids` (send() limits how many calls run at once). */
  readMany(conceptName: string, ids: readonly string[], fields: readonly string[] = []): Promise<PlatformObject[]> {
    return Promise.all(ids.map((id) => this.read(conceptName, id, fields)));
  }

  /**
   * Objects linked to one object by a relationship. "out" (from → to) reads the object with
   * `$fields` and then the objects it points to. "in" (to → from) has no platform service: it
   * reads every `from` object once per run and indexes them (expensive; see docs).
   */
  async related(conceptName: string, id: string, relationship: string, direction: Direction): Promise<PlatformObject[]> {
    const rel = relationshipOf(relationship);
    const start = direction === 'out' ? rel.from : rel.to;
    if (start !== conceptName) throw new QueryError(`${rel.displayName} cannot be followed ${direction} from ${conceptName}`);
    if (direction === 'out') {
      const ids = relationshipIds(rel, await this.readRecord(rel.from, id, [rel.field]));
      return this.readMany(rel.to, ids);
    }
    const index = await this.reverseIndex(rel);
    return this.readMany(rel.from, index.get(id) ?? []);
  }

  /** Target id → ids of the `from` objects pointing at it, for one relationship. */
  private reverseIndex(rel: MappedRelationship): Promise<ReadonlyMap<string, readonly string[]>> {
    let hit = this.reverse.get(rel.name);
    if (!hit) {
      hit = (async () => {
        const { objects, truncated } = await this.search(rel.from, { fields: [rel.field] });
        if (truncated) this.incomplete = true;
        const index = new Map<string, string[]>();
        for (const o of objects) {
          for (const target of relationshipIds(rel, await this.readRecord(rel.from, o.id, [rel.field]))) {
            const list = index.get(target) ?? [];
            list.push(o.id);
            index.set(target, list);
          }
        }
        return index;
      })();
      this.reverse.set(rel.name, hit);
    }
    return hit;
  }
}
