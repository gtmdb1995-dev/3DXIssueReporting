/**
 * Node.js only: logging in and out through 3DPassport (CAS form flow). The only code that may
 * post a login form (CLAUDE.md rule 1, second exception).
 */
import { baseOf, type IXConfig } from './config';
import { PassportAuthError } from './errors';
import type { HttpResponse, HttpSession } from './http';
import type { Logger } from './logger';

/**
 * How a session gets authenticated. Pluggable, because the 3DPassport flow differs per release
 * and per company (CAS form, login tickets, SAML federation). The rest of the code only needs
 * login() to leave valid session cookies in the HttpSession, and logout() to end them.
 */
export interface AuthenticationProvider {
  readonly name: string;
  login(session: HttpSession, config: IXConfig, logger: Logger): Promise<void>;
  logout(session: HttpSession, config: IXConfig, logger: Logger): Promise<void>;
}

/**
 * Paths of the 3DPassport CAS flow, relative to PASSPORT_URL. The defaults follow the standard
 * CAS protocol plus the JSON login parameters 3DPassport offers; VERIFY them on our release.
 */
export interface CasPaths {
  /** Returns the login ticket (lt) as JSON. Empty string: read it from the login form instead. */
  readonly authParamsPath: string;
  /** The login form; credentials are posted here with ?service=<3DSpace URL>. */
  readonly loginPath: string;
  readonly logoutPath: string;
  /** Cookie 3DPassport sets after a good login (the CAS ticket-granting cookie). */
  readonly sessionCookie: string;
}

export const DEFAULT_CAS_PATHS: CasPaths = {
  authParamsPath: 'login?action=get_auth_params',
  loginPath: 'login',
  logoutPath: 'logout',
  sessionCookie: 'CASTGC',
};

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

function asJson(data: unknown): unknown {
  if (typeof data !== 'string') return data;
  try {
    return JSON.parse(data) as unknown;
  } catch {
    return data;
  }
}

/** Value of a hidden form field (`<input name="lt" value="...">`) in an HTML login page. */
export function formField(html: string, name: string): string | undefined {
  for (const tag of html.match(/<input\b[^>]*>/gi) ?? []) {
    const nameAttr = /\bname\s*=\s*["']([^"']*)["']/i.exec(tag)?.[1];
    if (nameAttr !== name) continue;
    return /\bvalue\s*=\s*["']([^"']*)["']/i.exec(tag)?.[1];
  }
  return undefined;
}

/** The login ticket and, for newer CAS versions, the "execution" key of the login form. */
export interface LoginParams {
  readonly lt?: string;
  readonly execution?: string;
}

export function loginParamsOf(response: HttpResponse): LoginParams {
  const body = asJson(response.data);
  if (isRecord(body)) {
    const lt = typeof body.lt === 'string' ? body.lt : undefined;
    const execution = typeof body.execution === 'string' ? body.execution : undefined;
    return { ...(lt ? { lt } : {}), ...(execution ? { execution } : {}) };
  }
  if (typeof body === 'string') {
    const lt = formField(body, 'lt');
    const execution = formField(body, 'execution');
    return { ...(lt ? { lt } : {}), ...(execution ? { execution } : {}) };
  }
  return {};
}

/**
 * Logs in with user name and password through the 3DPassport CAS form:
 * 1. fetch the login parameters (login ticket),
 * 2. post the credentials with service = 3DSpace; the redirects carry the service ticket to
 *    3DSpace, which sets its own session cookie in the jar,
 * 3. check that 3DPassport set its session cookie.
 */
export class CasPassportProvider implements AuthenticationProvider {
  readonly name = 'cas';
  private readonly paths: CasPaths;

  constructor(paths: Partial<CasPaths> = {}) {
    this.paths = { ...DEFAULT_CAS_PATHS, ...paths };
  }

  async login(session: HttpSession, config: IXConfig, logger: Logger): Promise<void> {
    const passport = baseOf(config.passportUrl);
    const service = baseOf(config.spaceUrl).href;

    const paramsUrl = new URL(this.paths.authParamsPath || this.paths.loginPath, passport);
    if (!this.paths.authParamsPath) paramsUrl.searchParams.set('service', service);
    const paramsRes = await session.request({ method: 'GET', url: paramsUrl.href, headers: { Accept: 'application/json, text/html' } });
    if (paramsRes.status >= 400) throw new PassportAuthError(`login parameters: status ${paramsRes.status}`);
    const params = loginParamsOf(paramsRes);
    if (!params.lt && !params.execution) throw new PassportAuthError('no login ticket in the 3DPassport response');

    const form = new URLSearchParams();
    if (params.lt) form.set('lt', params.lt);
    if (params.execution) form.set('execution', params.execution);
    form.set('username', config.username);
    form.set('password', config.password);
    // Standard CAS form fields; ignored where not needed.
    form.set('_eventId', 'submit');

    const loginUrl = new URL(this.paths.loginPath, passport);
    loginUrl.searchParams.set('service', service);
    const res = await session.request({
      method: 'POST',
      url: loginUrl.href,
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json, text/html' },
      data: form.toString(),
    });
    if (res.status >= 400) throw new PassportAuthError(`login: status ${res.status}`);

    const cookies = await session.cookieNames(passport.href);
    if (!cookies.includes(this.paths.sessionCookie)) {
      throw new PassportAuthError(`no ${this.paths.sessionCookie} session cookie after login (wrong user name or password?)`);
    }
    logger.info({ username: config.username, landedOn: new URL(res.finalUrl).origin }, 'Login successful');
  }

  async logout(session: HttpSession, config: IXConfig, logger: Logger): Promise<void> {
    try {
      const url = new URL(this.paths.logoutPath, baseOf(config.passportUrl));
      const res = await session.request({ method: 'GET', url: url.href });
      logger.info({ status: res.status }, 'Logout');
    } finally {
      await session.clearCookies();
    }
  }
}
