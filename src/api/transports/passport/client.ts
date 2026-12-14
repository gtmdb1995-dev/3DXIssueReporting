/**
 * Node.js only: ThreeDXClient, a logged-in 3DPassport/3DSpace session that adds the Security
 * Context, logs in again once on 401 and retries 502/503.
 */
import { CasPassportProvider, type AuthenticationProvider } from './auth';
import { baseOf, describeConfig, validateConfig, type IXConfig } from './config';
import { HttpStatusError, ProxyTimeoutError, SecurityContextError } from './errors';
import { createAxiosSession, type HttpSession } from './http';
import { createLogger, type Logger } from './logger';

export interface ThreeDXClientOptions {
  /** How to log in. Default: the 3DPassport CAS form. */
  readonly auth?: AuthenticationProvider;
  /** HTTP session with cookie jar. Default: axios + tough-cookie. Tests pass a fake. */
  readonly session?: HttpSession;
  readonly logger?: Logger;
  /** Per request. Default 60 seconds. */
  readonly timeoutMs?: number;
  /** Extra tries after a 502 or 503. Default 2. */
  readonly retries?: number;
  /** Wait before the first retry, doubled each time. Default 1 second. */
  readonly retryDelayMs?: number;
  /** For tests. */
  readonly sleep?: (ms: number) => Promise<void>;
}

export interface ClientResponse<T = unknown> {
  readonly status: number;
  readonly data: T;
}

export const DEFAULT_TIMEOUT_MS = 60_000;
const TRANSIENT = new Set([502, 503]);
const sleepFor = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * A logged-in session on 3DPassport and 3DSpace, for Node.js. Keeps the session cookies, adds
 * the Security Context to every call, logs in again once when the session has expired, and
 * retries 502/503. Only GET and POST, and only to the configured 3DSpace / 3DSearch hosts.
 * Data calls are only made through the read-only gateway (src/api/gateway/passport.ts).
 */
export class ThreeDXClient {
  readonly config: IXConfig;
  private readonly auth: AuthenticationProvider;
  private readonly session: HttpSession;
  private readonly logger: Logger;
  private readonly retries: number;
  private readonly retryDelayMs: number;
  private readonly sleep: (ms: number) => Promise<void>;
  private loggedIn = false;
  private pendingLogin: Promise<void> | undefined;

  constructor(config: IXConfig, options: ThreeDXClientOptions = {}) {
    this.config = validateConfig(config);
    this.auth = options.auth ?? new CasPassportProvider();
    this.session = options.session ?? createAxiosSession({ timeoutMs: options.timeoutMs ?? DEFAULT_TIMEOUT_MS });
    this.logger = options.logger ?? createLogger();
    this.retries = options.retries ?? 2;
    this.retryDelayMs = options.retryDelayMs ?? 1000;
    this.sleep = options.sleep ?? sleepFor;
  }

  get isLoggedIn(): boolean {
    return this.loggedIn;
  }

  /** Logs in (once, even when called in parallel). */
  login(): Promise<void> {
    if (this.loggedIn) return Promise.resolve();
    this.pendingLogin ??= (async () => {
      this.logger.info({ config: describeConfig(this.config), provider: this.auth.name }, 'Logging in through 3DPassport');
      try {
        await this.auth.login(this.session, this.config, this.logger);
        this.loggedIn = true;
      } catch (err) {
        this.logger.error({ err: errorForLog(err) }, 'Login failed');
        throw err;
      } finally {
        this.pendingLogin = undefined;
      }
    })();
    return this.pendingLogin;
  }

  async logout(): Promise<void> {
    if (!this.loggedIn) return;
    this.loggedIn = false;
    await this.auth.logout(this.session, this.config, this.logger);
  }

  /** login → work → logout, like the batch Java clients; logs out even when the work fails. */
  async withSession<T>(work: (client: ThreeDXClient) => Promise<T>): Promise<T> {
    await this.login();
    try {
      return await work(this);
    } finally {
      await this.logout().catch((err: unknown) => this.logger.error({ err: errorForLog(err) }, 'Logout failed'));
    }
  }

  async get<T>(url: string): Promise<T> {
    return (await this.request<T>('GET', url)).data;
  }

  async post<T>(url: string, body: unknown): Promise<T> {
    return (await this.request<T>('POST', url, body)).data;
  }

  /**
   * One call with the session: logs in first if needed. Throws SecurityContextError (401/403
   * after a fresh login), ProxyTimeoutError (timeout or 504) or HttpStatusError (other errors).
   */
  async request<T = unknown>(method: 'GET' | 'POST', url: string, body?: unknown): Promise<ClientResponse<T>> {
    this.checkTarget(url);
    await this.login();
    let res = await this.send(method, url, body);
    if (res.status === 401) {
      // The session may have expired: log in again, once.
      this.logger.info({ url }, 'Session expired, logging in again');
      this.loggedIn = false;
      await this.login();
      res = await this.send(method, url, body);
    }
    if (res.status === 401 || res.status === 403) throw new SecurityContextError(res.status);
    if (res.status === 504) throw new ProxyTimeoutError();
    if (res.status >= 400) throw new HttpStatusError(res.status, url);
    return { status: res.status, data: res.data as T };
  }

  private async send(method: 'GET' | 'POST', url: string, body: unknown): Promise<ClientResponse> {
    const headers: Record<string, string> = { Accept: 'application/json', SecurityContext: this.config.securityContext };
    if (method === 'POST') headers['Content-Type'] = 'application/json';
    const data = method === 'POST' ? JSON.stringify(body ?? {}) : undefined;
    for (let attempt = 0; ; attempt++) {
      this.logger.info({ method, url, attempt }, 'Calling 3DEXPERIENCE');
      const res = await this.session.request({ method, url, headers, ...(data === undefined ? {} : { data }) });
      if (!TRANSIENT.has(res.status) || attempt >= this.retries) return { status: res.status, data: res.data };
      const wait = this.retryDelayMs * 2 ** attempt;
      this.logger.warn({ status: res.status, url, waitMs: wait }, 'Transient error, retrying');
      await this.sleep(wait);
    }
  }

  /** Calls may only go to the configured 3DSpace or 3DSearch base URL. */
  private checkTarget(url: string): void {
    let target: URL;
    try {
      target = new URL(url);
    } catch {
      throw new Error(`Not a valid URL: ${url}`);
    }
    const bases = [this.config.spaceUrl, this.config.searchUrl].filter((b): b is string => !!b).map(baseOf);
    const ok = bases.some((b) => target.origin === b.origin && target.pathname.startsWith(b.pathname));
    if (!ok) throw new Error(`URL is outside the configured 3DSpace / 3DSearch base URLs: ${target.origin}${target.pathname}`);
  }
}

/** An error as plain fields, never with request data. */
function errorForLog(err: unknown): Record<string, unknown> {
  if (!(err instanceof Error)) return { message: String(err) };
  const detail = (err as { detail?: unknown }).detail;
  return { name: err.name, message: err.message, ...(typeof detail === 'string' ? { detail } : {}) };
}
