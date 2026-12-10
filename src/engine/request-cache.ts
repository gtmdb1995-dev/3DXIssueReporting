/**
 * Keeps answers for a while, so the same question is not asked twice: opening a tab again,
 * two visuals that need the same objects, or a re-run while editing. Only successful answers are
 * kept. It sits in front of the gateway and sends nothing itself: a miss goes through the gateway
 * like any other call (and shows in the Request inspector); a hit is answered from memory.
 */
import { limits } from '../api/builders';
import type { ApiRequest, ApiResponse } from '../api/types';
import type { Reader } from './reader';

/** How long answers are kept (config/app.json cacheSeconds). */
export const CACHE_TTL_MS = limits.cacheSeconds * 1000;
/** Refresh (which skips the cache) at most this often (config/app.json minRefreshSeconds). */
export const MIN_REFRESH_MS = limits.minRefreshSeconds * 1000;

export interface CacheOptions {
  /** How long an answer is kept, in milliseconds. 0 keeps nothing. */
  readonly ttlMs: number;
  /** At most this many answers; the oldest go first. */
  readonly maxEntries?: number;
  /** For tests. */
  readonly now?: () => number;
}

interface Entry {
  readonly at: number;
  readonly response: Promise<ApiResponse>;
}

/** The parts of a request that decide its answer (not the purpose text or headers). */
export function cacheKey(r: ApiRequest): string {
  return JSON.stringify([r.method, r.service, r.path, r.query ?? null, r.body ?? null]);
}

export class CachedReader implements Reader {
  private readonly entries = new Map<string, Entry>();
  private readonly now: () => number;
  private readonly maxEntries: number;
  /** Answers given from memory since the reader was made. */
  hits = 0;

  constructor(
    private readonly inner: Reader,
    private readonly options: CacheOptions,
  ) {
    this.now = options.now ?? (() => Date.now());
    this.maxEntries = options.maxEntries ?? 20_000;
  }

  get log() {
    return this.inner.log;
  }

  send(request: ApiRequest): Promise<ApiResponse> {
    if (this.options.ttlMs <= 0) return this.inner.send(request);
    const key = cacheKey(request);
    const hit = this.entries.get(key);
    if (hit && this.now() - hit.at < this.options.ttlMs) {
      this.hits += 1;
      return hit.response;
    }
    const response = this.inner.send(request).then(
      (res) => {
        if (res.status !== 200) this.entries.delete(key);
        return res;
      },
      (err: unknown) => {
        this.entries.delete(key);
        throw err;
      },
    );
    this.entries.delete(key);
    this.entries.set(key, { at: this.now(), response });
    while (this.entries.size > this.maxEntries) {
      const oldest = this.entries.keys().next().value;
      if (oldest === undefined) break;
      this.entries.delete(oldest);
    }
    return response;
  }

  /** Forget everything: the next calls go to the platform again (the Refresh button). */
  clear(): void {
    this.entries.clear();
  }

  get size(): number {
    return this.entries.size;
  }
}
