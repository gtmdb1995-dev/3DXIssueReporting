/**
 * config/platform.json: where the live services are. Parsed strictly; any value that is not a
 * verified https base URL keeps the live transport locked.
 */
export const UNVERIFIED = 'TODO_VERIFY';

export interface PlatformConfig {
  readonly wafdataModule: string;
  /** Service name → base URL, or "TODO_VERIFY" until verified. */
  readonly services: Readonly<Record<string, string>>;
  readonly requestTimeoutMs: number;
  readonly preferences: { readonly maxBytes: number };
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

export function parsePlatformConfig(raw: unknown): PlatformConfig {
  if (!isObj(raw) || raw.schemaVersion !== 1) throw new Error('config/platform.json: schemaVersion 1 expected');
  const { wafdataModule, services, requestTimeoutMs, preferences } = raw;
  if (typeof wafdataModule !== 'string' || !/^[A-Za-z0-9_/.-]+$/.test(wafdataModule)) throw new Error('config/platform.json: invalid wafdataModule');
  if (!isObj(services) || Object.values(services).some((v) => typeof v !== 'string')) throw new Error('config/platform.json: services must map names to text');
  if (typeof requestTimeoutMs !== 'number' || requestTimeoutMs < 1000 || requestTimeoutMs > 300_000) {
    throw new Error('config/platform.json: requestTimeoutMs must be 1000 to 300000');
  }
  if (!isObj(preferences) || typeof preferences.maxBytes !== 'number' || preferences.maxBytes < 1000) {
    throw new Error('config/platform.json: preferences.maxBytes must be a number (at least 1000)');
  }
  return {
    wafdataModule,
    services: services as Record<string, string>,
    requestTimeoutMs,
    preferences: { maxBytes: preferences.maxBytes },
  };
}

/**
 * A usable service base URL: https, no user name or password, no query or fragment.
 * Returns the reason it is not usable, or null.
 */
export function baseUrlProblem(value: string): string | null {
  if (value === UNVERIFIED || value.includes(UNVERIFIED)) return 'not verified yet (TODO_VERIFY)';
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return 'not a valid URL';
  }
  if (url.protocol !== 'https:') return 'must use https';
  if (url.username || url.password) return 'must not contain a user name or password';
  if (url.search || url.hash) return 'must not contain a query or fragment';
  return null;
}
