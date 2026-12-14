/**
 * Node.js only: the HTTP session (axios with a cookie jar), GET and POST only.
 */
import axios, { isAxiosError } from 'axios';
import { wrapper } from 'axios-cookiejar-support';
import { CookieJar } from 'tough-cookie';
import { ProxyTimeoutError } from './errors';

/** One HTTP call. Only GET and POST exist here: the passport session never writes data. */
export interface HttpRequest {
  readonly method: 'GET' | 'POST';
  readonly url: string;
  readonly headers?: Readonly<Record<string, string>>;
  /** Request body, already encoded (JSON or a urlencoded form). */
  readonly data?: string;
}

export interface HttpResponse {
  readonly status: number;
  readonly data: unknown;
  /** The URL that answered, after following redirects. */
  readonly finalUrl: string;
}

/**
 * An HTTP client with its own cookie jar, so the 3DPassport and 3DSpace session cookies are
 * kept and sent again. Redirects are followed. Error statuses are returned, not thrown.
 */
export interface HttpSession {
  request(request: HttpRequest): Promise<HttpResponse>;
  /** Names of the cookies the jar would send to this URL. */
  cookieNames(url: string): Promise<string[]>;
  clearCookies(): Promise<void>;
}

export interface AxiosSessionOptions {
  /** Timeout per request. */
  readonly timeoutMs: number;
  readonly maxRedirects?: number;
}

const TIMEOUT_CODES = new Set(['ECONNABORTED', 'ETIMEDOUT']);

/** The real HttpSession: axios with a tough-cookie jar (Node.js only). */
export function createAxiosSession(options: AxiosSessionOptions): HttpSession {
  const jar = new CookieJar();
  const client = wrapper(
    axios.create({
      jar,
      timeout: options.timeoutMs,
      maxRedirects: options.maxRedirects ?? 10,
      // Statuses are handled by the caller.
      validateStatus: () => true,
      // Keep the raw text when the platform answers HTML (a login page) instead of JSON.
      transitional: { silentJSONParsing: true, forcedJSONParsing: true, clarifyTimeoutError: true },
    }),
  );
  return {
    async request(request) {
      try {
        const res = await client.request({
          method: request.method,
          url: request.url,
          headers: { ...(request.headers ?? {}) },
          ...(request.data === undefined ? {} : { data: request.data }),
        });
        const final = (res.request as { res?: { responseUrl?: string } } | undefined)?.res?.responseUrl;
        return { status: res.status, data: res.data as unknown, finalUrl: final ?? request.url };
      } catch (err) {
        if (isAxiosError(err) && err.code !== undefined && TIMEOUT_CODES.has(err.code)) throw new ProxyTimeoutError();
        throw err;
      }
    },
    async cookieNames(url) {
      return (await jar.getCookies(url)).map((c) => c.key);
    },
    async clearCookies() {
      await jar.removeAllCookies();
    },
  };
}
