// @vitest-environment node
/// <reference types="node" />
import { describe, expect, it } from 'vitest';
import { createServer, type Server } from 'node:http';
import { Writable } from 'node:stream';
import { checkPassportLogin, createPassportGateway, passportProblems } from '../../src/api/gateway/passport';
import { LiveDisabledError } from '../../src/api/gateway';
import {
  CasPassportProvider,
  createAxiosSession,
  createLogger,
  createPassportTransport,
  describeConfig,
  HttpStatusError,
  loadConfigFromEnv,
  PassportAuthError,
  PassportConfigError,
  PassportTransportError,
  ProxyTimeoutError,
  SecurityContextError,
  ThreeDXClient,
  type HttpRequest,
  type HttpResponse,
  type HttpSession,
  type IXConfig,
} from '../../src/api/transports/passport';
import type { ApprovedRequest, EndpointConfig } from '../../src/api/types';

/**
 * The 3DPassport login, tested with a fake HTTP session. Hosts, paths and credentials here are
 * test values, not real platform data (CLAUDE.md rules 5 and 6).
 */
const PASSWORD = 'Sup3r-Secret-Test-Pw';
const config: IXConfig = {
  passportUrl: 'https://passport.test/3dpassport',
  spaceUrl: 'https://space.test/3dspace',
  searchUrl: 'https://search.test/federated',
  username: 'test.batch.user',
  password: PASSWORD,
  securityContext: 'ctx::TestRole.TestOrg.TestSpace',
};

type Handler = (req: HttpRequest) => { status: number; data?: unknown; finalUrl?: string; setCookie?: string } | Promise<never>;

/** A scripted HttpSession: records every call, sets cookies when a handler asks. */
class FakeSession implements HttpSession {
  readonly calls: HttpRequest[] = [];
  readonly cookies = new Map<string, Set<string>>();
  cleared = 0;
  constructor(private readonly handler: Handler) {}
  async request(req: HttpRequest): Promise<HttpResponse> {
    this.calls.push(req);
    const r = await this.handler(req);
    if (r.setCookie) {
      const origin = new URL(req.url).origin;
      const set = this.cookies.get(origin) ?? new Set();
      set.add(r.setCookie);
      this.cookies.set(origin, set);
    }
    return { status: r.status, data: r.data ?? null, finalUrl: r.finalUrl ?? req.url };
  }
  async cookieNames(url: string) {
    return [...(this.cookies.get(new URL(url).origin) ?? [])];
  }
  async clearCookies() {
    this.cleared++;
    this.cookies.clear();
  }
}

/** A platform that accepts the test password, and answers data calls with `data`. */
function platform(data: (req: HttpRequest, n: number) => { status: number; data?: unknown } | Promise<never> = () => ({ status: 200, data: { ok: true } })): FakeSession {
  let dataCalls = 0;
  return new FakeSession((req) => {
    const url = new URL(req.url);
    if (url.hostname === 'passport.test') {
      if (url.pathname.endsWith('/login') && req.method === 'GET') return { status: 200, data: { lt: 'LT-test-1' } };
      if (url.pathname.endsWith('/login') && req.method === 'POST') {
        const form = new URLSearchParams(req.data ?? '');
        if (form.get('password') !== PASSWORD || form.get('lt') !== 'LT-test-1') return { status: 200, data: '<html>login</html>' };
        return { status: 200, data: '<html>3dspace</html>', setCookie: 'CASTGC', finalUrl: 'https://space.test/3dspace/' };
      }
      if (url.pathname.endsWith('/logout')) return { status: 200 };
    }
    return data(req, ++dataCalls);
  });
}

const quietLogger = () => createLogger({ level: 'silent' });
const noSleep = async () => undefined;
const client = (session: HttpSession, extra: Partial<ConstructorParameters<typeof ThreeDXClient>[1]> = {}) =>
  new ThreeDXClient(config, { session, logger: quietLogger(), sleep: noSleep, ...extra });

describe('passport config', () => {
  const env = {
    PASSPORT_URL: config.passportUrl,
    SPACE_URL: config.spaceUrl,
    USERNAME: 'windows-user',
    THREEDX_USERNAME: config.username,
    PASSWORD,
    SECURITY_CONTEXT: config.securityContext,
  };
  it('reads the environment; THREEDX_USERNAME wins over the Windows USERNAME', () => {
    const c = loadConfigFromEnv(env);
    expect(c).toMatchObject({ username: config.username, password: PASSWORD, spaceUrl: config.spaceUrl });
    expect(c.searchUrl).toBeUndefined();
  });
  it('lists every missing variable, never a value', () => {
    expect(() => loadConfigFromEnv({ PASSWORD })).toThrow(/PASSPORT_URL, SPACE_URL, USERNAME .*SECURITY_CONTEXT/);
    try {
      loadConfigFromEnv({ PASSWORD });
    } catch (err) {
      expect(String(err)).not.toContain(PASSWORD);
    }
  });
  it('only accepts https base URLs without credentials', () => {
    expect(() => loadConfigFromEnv({ ...env, SPACE_URL: 'http://space.test/3dspace' })).toThrow(PassportConfigError);
    expect(() => loadConfigFromEnv({ ...env, PASSPORT_URL: 'https://u:p@passport.test' })).toThrow(/user name or password/);
  });
  it('describeConfig leaves out the password', () => {
    expect(JSON.stringify(describeConfig(config))).not.toContain(PASSWORD);
  });
});

describe('3DPassport CAS login', () => {
  it('gets the login ticket, posts the form with service = 3DSpace, and checks the session cookie', async () => {
    const session = platform();
    const c = client(session);
    await c.login();
    expect(c.isLoggedIn).toBe(true);
    const [params, login] = session.calls;
    expect(params).toMatchObject({ method: 'GET', url: 'https://passport.test/3dpassport/login?action=get_auth_params' });
    expect(login?.method).toBe('POST');
    const loginUrl = new URL(login?.url ?? '');
    expect(loginUrl.origin + loginUrl.pathname).toBe('https://passport.test/3dpassport/login');
    expect(loginUrl.searchParams.get('service')).toBe('https://space.test/3dspace/');
    expect(login?.headers?.['Content-Type']).toBe('application/x-www-form-urlencoded');
    const form = new URLSearchParams(login?.data ?? '');
    expect([form.get('lt'), form.get('username'), form.get('password')]).toEqual(['LT-test-1', config.username, PASSWORD]);
  });

  it('can read lt and execution from an HTML login form instead', async () => {
    const html = '<form><input type="hidden" name="lt" value="LT-html"/><input name="execution" value="e1s1" type="hidden"></form>';
    const session = new FakeSession((req) => {
      if (req.method === 'GET') return { status: 200, data: html };
      const form = new URLSearchParams(req.data ?? '');
      return form.get('lt') === 'LT-html' && form.get('execution') === 'e1s1' ? { status: 200, setCookie: 'CASTGC' } : { status: 200 };
    });
    await client(session, { auth: new CasPassportProvider({ authParamsPath: '' }) }).login();
    expect(new URL(session.calls[0]?.url ?? '').searchParams.get('service')).toBe('https://space.test/3dspace/');
  });

  it('fails with "3DPassport authentication failed" on a wrong password', async () => {
    const session = platform();
    const c = new ThreeDXClient({ ...config, password: 'wrong' }, { session, logger: quietLogger() });
    await expect(c.login()).rejects.toThrow('3DPassport authentication failed');
    expect(c.isLoggedIn).toBe(false);
  });

  it('fails when 3DPassport gives no login ticket', async () => {
    const session = new FakeSession(() => ({ status: 200, data: { something: 'else' } }));
    await expect(client(session).login()).rejects.toBeInstanceOf(PassportAuthError);
    expect(session.calls).toHaveLength(1);
  });

  it('logs in once when several calls start together', async () => {
    const session = platform();
    const c = client(session);
    await Promise.all([c.login(), c.login(), c.get('https://space.test/3dspace/x')]);
    expect(session.calls.filter((r) => r.method === 'POST')).toHaveLength(1);
  });

  it('logout calls 3DPassport and empties the cookie jar', async () => {
    const session = platform();
    const c = client(session);
    await c.login();
    await c.logout();
    expect(session.calls.at(-1)?.url).toBe('https://passport.test/3dpassport/logout');
    expect(session.cleared).toBe(1);
    expect(c.isLoggedIn).toBe(false);
  });
});

describe('calls with the session', () => {
  it('logs in automatically and sends the Security Context on every call', async () => {
    const session = platform();
    expect(await client(session).get('https://space.test/3dspace/resource')).toEqual({ ok: true });
    const data = session.calls.at(-1);
    expect(data?.headers).toMatchObject({ SecurityContext: config.securityContext, Accept: 'application/json' });
  });

  it('retries 502 and 503 with growing waits, then succeeds', async () => {
    const waits: number[] = [];
    const session = platform((_, n) => (n === 1 ? { status: 502 } : n === 2 ? { status: 503 } : { status: 200, data: { ok: 3 } }));
    const c = client(session, { retryDelayMs: 100, sleep: async (ms: number) => void waits.push(ms) });
    expect(await c.post('https://search.test/federated/q', { q: 1 })).toEqual({ ok: 3 });
    expect(waits).toEqual([100, 200]);
  });

  it('gives up after the retries', async () => {
    const session = platform(() => ({ status: 503 }));
    await expect(client(session, { retries: 2 }).get('https://space.test/3dspace/x')).rejects.toBeInstanceOf(HttpStatusError);
    expect(session.calls.filter((r) => new URL(r.url).hostname === 'space.test')).toHaveLength(3);
  });

  it('logs in again once after a 401, then succeeds', async () => {
    const session = platform((_, n) => (n === 1 ? { status: 401 } : { status: 200, data: { ok: 'again' } }));
    expect(await client(session).get('https://space.test/3dspace/x')).toEqual({ ok: 'again' });
    expect(session.calls.filter((r) => r.method === 'POST')).toHaveLength(2);
  });

  it('maps 403 to "Security Context not authorized" and 504 to "3DSpace proxy timeout"', async () => {
    await expect(client(platform(() => ({ status: 403 }))).get('https://space.test/3dspace/x')).rejects.toThrow(SecurityContextError);
    await expect(client(platform(() => ({ status: 403 }))).get('https://space.test/3dspace/x')).rejects.toThrow('Security Context not authorized');
    await expect(client(platform(() => ({ status: 504 }))).get('https://space.test/3dspace/x')).rejects.toThrow('3DSpace proxy timeout');
  });

  it('passes on a timeout from the HTTP layer', async () => {
    const session = platform(() => Promise.reject(new ProxyTimeoutError()));
    await expect(client(session).get('https://space.test/3dspace/x')).rejects.toBeInstanceOf(ProxyTimeoutError);
  });

  it('refuses URLs outside the configured 3DSpace / 3DSearch base URLs, before logging in', async () => {
    const session = platform();
    const c = client(session);
    await expect(c.get('https://elsewhere.test/3dspace/x')).rejects.toThrow(/outside the configured/);
    await expect(c.get('https://space.test/other/x')).rejects.toThrow(/outside the configured/);
    expect(session.calls).toHaveLength(0);
  });

  it('withSession logs out even when the work fails', async () => {
    const session = platform();
    await expect(
      client(session).withSession(async () => {
        throw new Error('work failed');
      }),
    ).rejects.toThrow('work failed');
    expect(session.cleared).toBe(1);
  });

  it('checkPassportLogin logs in and out without reading data', async () => {
    const session = platform();
    await checkPassportLogin(config, { session, logger: quietLogger() });
    expect(session.calls.map((r) => new URL(r.url).pathname)).toEqual(['/3dpassport/login', '/3dpassport/login', '/3dpassport/logout']);
  });
});

describe('logging never contains the password', () => {
  it('not on success, not on failure', async () => {
    let out = '';
    const destination = new Writable({
      write(chunk, _enc, done) {
        out += String(chunk);
        done();
      },
    });
    const logger = createLogger({ level: 'trace', destination });
    await new ThreeDXClient(config, { session: platform(), logger }).withSession((c) => c.post('https://space.test/3dspace/x', { a: 1 }));
    await new ThreeDXClient({ ...config, password: `${PASSWORD}-wrong` }, { session: platform(), logger }).login().catch(() => undefined);
    logger.info({ config, password: PASSWORD, headers: { cookie: 'CASTGC=abc' } }, 'careless call');
    expect(out).toContain('Login successful');
    expect(out).toContain('Login failed');
    expect(out).not.toContain(PASSWORD);
    expect(out).not.toContain('CASTGC=abc');
  });
});

const verified: EndpointConfig = {
  schemaVersion: 1,
  endpoints: {
    search: { service: '3dsearch', method: 'POST', path: 'test/search', readOnly: true },
    object: { service: '3dspace', method: 'GET', path: 'test/{type}/{id}' },
    write: { service: '3dspace', method: 'POST', path: 'test/write' },
  },
};
const forged = (over: Partial<ApprovedRequest>) =>
  ({ method: 'GET', service: '3dspace', path: 'test/issue/1', purpose: 'x', endpoint: 'object', params: {}, requestId: 1, ...over }) as unknown as ApprovedRequest;

describe('passport gateway and transport (read-only)', () => {
  it('is locked by the repository config: paths TODO_VERIFY (and the flag, when off)', () => {
    expect(passportProblems(false)).toEqual(['The live connection is switched off ("liveTransportEnabled": false in config/app.json)']);
    expect(passportProblems().join('\n')).toMatch(/endpoint "\w+": path not verified/);
    expect(() => createPassportGateway({ config })).toThrow(LiveDisabledError);
  });

  it('sends approved requests to the right service with the session', async () => {
    const session = platform(() => ({ status: 200, data: { total: 0, items: [] } }));
    const { gateway } = createPassportGateway({ config, enabled: true, endpoints: verified, session, logger: quietLogger() });
    const res = await gateway.send({
      method: 'POST',
      service: '3dsearch',
      path: 'test/search',
      body: { type: 'Issue', top: 10, skip: 0 },
      headers: { 'Content-Type': 'application/json' },
      purpose: 'test search',
    });
    expect(res.body).toEqual({ total: 0, items: [] });
    const sent = session.calls.at(-1);
    expect(sent).toMatchObject({ method: 'POST', url: 'https://search.test/federated/test/search' });
    expect(JSON.parse(sent?.data ?? '')).toEqual({ type: 'Issue', top: 10, skip: 0 });
  });

  it('the gateway rejects writes before anything is sent', async () => {
    const session = platform();
    const { gateway } = createPassportGateway({ config, enabled: true, endpoints: { schemaVersion: 1, endpoints: { object: { service: '3dspace', method: 'GET', path: 'test/{type}/{id}' } } }, session, logger: quietLogger() });
    await expect(gateway.send({ method: 'PUT', service: '3dspace', path: 'test/issue/1', purpose: 'write' })).rejects.toThrow(/METHOD_NOT_ALLOWED/);
    expect(session.calls).toHaveLength(0);
  });

  it('the transport refuses what the gateway would never approve (defence in depth)', async () => {
    const session = platform();
    const c = client(session);
    const transport = createPassportTransport({ client: c, endpoints: verified });
    await expect(transport.send(forged({ method: 'PUT' as never }))).rejects.toThrow(PassportTransportError);
    await expect(transport.send(forged({ method: 'POST', endpoint: 'write', path: 'test/write' }))).rejects.toThrow(/not allowed/);
    await expect(transport.send(forged({ path: '../../other/x' }))).rejects.toThrow(/leaves the service/);
    const locked = createPassportTransport({ client: c, endpoints: { schemaVersion: 1, endpoints: { object: { service: '3dspace', method: 'GET', path: 'TODO_VERIFY/{id}' } } } });
    await expect(locked.send(forged({ path: 'TODO_VERIFY/1' }))).rejects.toThrow(/locked/);
    expect(session.calls).toHaveLength(0);
  });
});

describe('axios session (real HTTP, local test server)', () => {
  it('follows the redirect, keeps cookies per host and sends them back', async () => {
    process.env.NO_PROXY = '127.0.0.1,localhost';
    process.env.no_proxy = '127.0.0.1,localhost';
    let seenCookie = '';
    const server: Server = createServer((req, res) => {
      if (req.url?.startsWith('/login')) {
        res.writeHead(302, { 'Set-Cookie': 'CASTGC=TGT-test; Path=/', Location: '/space/?ticket=ST-test' });
        res.end();
      } else if (req.url?.startsWith('/space/')) {
        res.writeHead(200, { 'Set-Cookie': 'JSESSIONID=s1; Path=/space', 'Content-Type': 'application/json' });
        res.end('{"ok":true}');
      } else {
        seenCookie = req.headers.cookie ?? '';
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end('{}');
      }
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as { port: number };
    const base = `http://127.0.0.1:${port}`;
    try {
      const session = createAxiosSession({ timeoutMs: 5000 });
      const res = await session.request({ method: 'POST', url: `${base}/login`, data: 'a=1', headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
      expect(res.status).toBe(200);
      expect(res.data).toEqual({ ok: true });
      expect(new URL(res.finalUrl).pathname).toBe('/space/');
      expect((await session.cookieNames(`${base}/space/x`)).sort()).toEqual(['CASTGC', 'JSESSIONID']);
      await session.request({ method: 'GET', url: `${base}/other` });
      expect(seenCookie).toContain('CASTGC=TGT-test');
      await session.clearCookies();
      expect(await session.cookieNames(`${base}/`)).toEqual([]);
    } finally {
      server.close();
    }
  });
});
