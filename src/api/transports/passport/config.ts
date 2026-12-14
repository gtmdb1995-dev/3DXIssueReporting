/**
 * Node.js only: the passport login settings from environment variables, checked, and shown
 * without the password.
 */
import { baseUrlProblem } from '../wafdata/platform-config';

/**
 * Settings for logging in with a user name and password through 3DPassport (Node.js only).
 * Read from environment variables, never from a file in git (CLAUDE.md rule 5).
 */
export interface IXConfig {
  /** Base URL of 3DPassport. */
  readonly passportUrl: string;
  /** Base URL of 3DSpace. Also the CAS "service" that 3DPassport issues the ticket for. */
  readonly spaceUrl: string;
  /** Base URL of 3DSearch, if searches go to a separate host. */
  readonly searchUrl?: string;
  readonly username: string;
  readonly password: string;
  /** Sent as the SecurityContext header on every 3DSpace call (the exact format: VERIFY per release). */
  readonly securityContext: string;
}

export class PassportConfigError extends Error {
  override readonly name = 'PassportConfigError';
}

type Env = Readonly<Record<string, string | undefined>>;

/** The first non-empty value among the given variable names. */
function pick(env: Env, names: readonly string[]): string | undefined {
  for (const name of names) {
    const value = env[name]?.trim();
    if (value) return value;
  }
  return undefined;
}

/**
 * Builds the config from environment variables:
 * PASSPORT_URL, SPACE_URL, SEARCH_URL (optional), USERNAME, PASSWORD, SECURITY_CONTEXT.
 * THREEDX_USERNAME and THREEDX_PASSWORD take precedence over USERNAME and PASSWORD, because
 * Windows always sets USERNAME to the Windows user.
 */
export function loadConfigFromEnv(env: Env): IXConfig {
  const missing: string[] = [];
  const need = (label: string, names: readonly string[]): string => {
    const value = pick(env, names);
    if (value === undefined) missing.push(label);
    return value ?? '';
  };
  const passportUrl = need('PASSPORT_URL', ['PASSPORT_URL']);
  const spaceUrl = need('SPACE_URL', ['SPACE_URL']);
  const username = need('USERNAME (or THREEDX_USERNAME)', ['THREEDX_USERNAME', 'USERNAME']);
  // The password is not trimmed: spaces may be part of it.
  const password = env.THREEDX_PASSWORD || env.PASSWORD || '';
  if (!password) missing.push('PASSWORD (or THREEDX_PASSWORD)');
  const securityContext = need('SECURITY_CONTEXT', ['SECURITY_CONTEXT']);
  if (missing.length) throw new PassportConfigError(`Missing environment variables: ${missing.join(', ')}`);
  const searchUrl = pick(env, ['SEARCH_URL']);
  return validateConfig({ passportUrl, spaceUrl, ...(searchUrl ? { searchUrl } : {}), username, password, securityContext });
}

/** Checks every URL (https, no user name, password, query or fragment). Returns the config unchanged. */
export function validateConfig(config: IXConfig): IXConfig {
  const urls: [string, string | undefined][] = [
    ['PASSPORT_URL', config.passportUrl],
    ['SPACE_URL', config.spaceUrl],
    ['SEARCH_URL', config.searchUrl],
  ];
  for (const [name, value] of urls) {
    if (value === undefined) continue;
    const problem = baseUrlProblem(value);
    if (problem) throw new PassportConfigError(`${name}: ${problem}`);
  }
  if (!config.username) throw new PassportConfigError('User name is empty');
  if (!config.password) throw new PassportConfigError('Password is empty');
  if (!config.securityContext) throw new PassportConfigError('Security Context is empty');
  return config;
}

/** The config without the password, for logs and messages. */
export function describeConfig(config: IXConfig): Record<string, string> {
  return {
    passportUrl: config.passportUrl,
    spaceUrl: config.spaceUrl,
    ...(config.searchUrl ? { searchUrl: config.searchUrl } : {}),
    username: config.username,
    securityContext: config.securityContext,
  };
}

/** A base URL with exactly one trailing slash, so relative paths resolve under it. */
export function baseOf(url: string): URL {
  return new URL(url.endsWith('/') ? url : `${url}/`);
}
