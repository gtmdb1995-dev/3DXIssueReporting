/**
 * Node.js only (never in the widget pages): transport over a 3DPassport login, and the public
 * face of the passport session parts (client, login, config, HTTP, logger).
 */
import type { ApiResponse, ApprovedRequest, EndpointConfig, QueryValue, Transport } from '../../types';
import { UNVERIFIED } from '../wafdata/platform-config';
import { baseOf } from './config';
import type { ThreeDXClient } from './client';

export { ThreeDXClient, DEFAULT_TIMEOUT_MS, type ThreeDXClientOptions, type ClientResponse } from './client';
export { CasPassportProvider, DEFAULT_CAS_PATHS, type AuthenticationProvider, type CasPaths } from './auth';
export { loadConfigFromEnv, validateConfig, describeConfig, PassportConfigError, type IXConfig } from './config';
export { PassportAuthError, SecurityContextError, ProxyTimeoutError, HttpStatusError } from './errors';
export { createAxiosSession, type HttpSession, type HttpRequest, type HttpResponse } from './http';
export { createLogger, type Logger } from './logger';

export class PassportTransportError extends Error {
  override readonly name = 'PassportTransportError';
}

export interface PassportTransportOptions {
  readonly client: ThreeDXClient;
  /** The same endpoint config the gateway checks against. */
  readonly endpoints: EndpointConfig;
}

/** Why data calls may not be sent yet (endpoint paths still TODO_VERIFY), or an empty list. */
export function passportUnverified(endpoints: EndpointConfig): string[] {
  return Object.entries(endpoints.endpoints)
    .filter(([, ep]) => ep.path.includes(UNVERIFIED))
    .map(([name]) => `endpoint "${name}": path not verified yet (TODO_VERIFY)`);
}

/** Base URL of a platform service, from the passport config. */
function serviceBase(client: ThreeDXClient, service: string): string {
  if (service === '3dspace') return client.config.spaceUrl;
  if (service === '3dsearch') {
    if (client.config.searchUrl) return client.config.searchUrl;
    throw new PassportTransportError('No SEARCH_URL configured for service "3dsearch"');
  }
  throw new PassportTransportError(`Unknown service "${service}"`);
}

function queryString(query: Readonly<Record<string, QueryValue>> | undefined): string {
  if (!query) return '';
  const parts = Object.entries(query).map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`);
  return parts.length ? `?${parts.join('&')}` : '';
}

/**
 * Transport over a 3DPassport user-name/password session (Node.js only). Sends gateway-approved
 * requests with the ThreeDXClient. Locked while any endpoint path is TODO_VERIFY, and only GET
 * and the read-only POST, whatever the gateway let through (defence in depth).
 */
export function createPassportTransport(options: PassportTransportOptions): Transport {
  const { client, endpoints } = options;
  const locked = passportUnverified(endpoints);
  return {
    name: 'passport',
    async send(request: ApprovedRequest): Promise<ApiResponse> {
      if (locked.length) throw new PassportTransportError(`Passport transport locked: ${locked.join('; ')}`);
      const ep = endpoints.endpoints[request.endpoint];
      if (!ep || ep.method !== request.method || ep.service !== request.service) throw new PassportTransportError('Request does not match its endpoint');
      if (request.method !== 'GET' && !(request.method === 'POST' && ep.readOnly === true)) {
        throw new PassportTransportError(`Method ${String(request.method)} is not allowed`);
      }
      const root = baseOf(serviceBase(client, request.service));
      const url = new URL(request.path + queryString(request.query), root);
      // The path was checked by the gateway; this makes sure it cannot leave the service either.
      if (url.origin !== root.origin || !url.pathname.startsWith(root.pathname)) {
        throw new PassportTransportError('Request path leaves the service base URL');
      }
      const res = await client.request(request.method, url.href, request.method === 'POST' ? (request.body ?? {}) : undefined);
      return { status: res.status, body: res.data, bytes: JSON.stringify(res.data ?? null).length };
    },
  };
}
