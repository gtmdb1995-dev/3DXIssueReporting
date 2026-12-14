/**
 * Live transport inside 3DDashboard: sends gateway-approved requests with the platform's
 * WAFData module. Locked until every TODO_VERIFY is resolved (config/app.json flag stays off).
 */
import type { ApiResponse, ApprovedRequest, EndpointConfig, QueryValue, Transport } from '../../types';
import { baseUrlProblem, UNVERIFIED, type PlatformConfig } from './platform-config';

/**
 * The part of the platform's WAFData module this transport uses. Only authenticatedRequest; the
 * platform adds the user's session. VERIFY the option and callback names in the platform spike.
 */
export interface WafData {
  authenticatedRequest(url: string, options: WafRequestOptions): unknown;
}
export interface WafRequestOptions {
  readonly method: 'GET' | 'POST';
  readonly type: 'json';
  readonly headers: Readonly<Record<string, string>>;
  readonly data?: string;
  readonly timeout: number;
  readonly onComplete: (body: unknown) => void;
  readonly onFailure: (error: unknown, body?: unknown) => void;
  readonly onTimeout: () => void;
}

export class LiveTransportError extends Error {
  override readonly name = 'LiveTransportError';
}

export interface WafDataTransportOptions {
  readonly waf: WafData;
  readonly platform: PlatformConfig;
  /** The same endpoint config the gateway checks against. */
  readonly endpoints: EndpointConfig;
}

/** Why the live transport may not send yet (TODO_VERIFY anywhere), or an empty list. */
export function unverified(platform: PlatformConfig, endpoints: EndpointConfig): string[] {
  const problems: string[] = [];
  for (const [name, ep] of Object.entries(endpoints.endpoints)) {
    if (ep.path.includes(UNVERIFIED)) problems.push(`endpoint "${name}": path not verified yet (TODO_VERIFY)`);
    const base = platform.services[ep.service];
    if (base === undefined) problems.push(`endpoint "${name}": no base URL for service "${ep.service}" in config/platform.json`);
  }
  for (const [service, base] of Object.entries(platform.services)) {
    const p = baseUrlProblem(base);
    if (p) problems.push(`service "${service}": ${p}`);
  }
  return problems;
}

function queryString(query: Readonly<Record<string, QueryValue>> | undefined): string {
  if (!query) return '';
  const parts = Object.entries(query).map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`);
  return parts.length ? `?${parts.join('&')}` : '';
}

/** The errorMessage of a 3DSpace error body (object or JSON text), if any. */
function backendMessage(body: unknown): string | undefined {
  let value = body;
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value);
    } catch {
      return undefined;
    }
  }
  if (typeof value !== 'object' || value === null) return undefined;
  const { errorCode, errorMessage } = value as { errorCode?: unknown; errorMessage?: unknown };
  const parts = [errorCode, errorMessage].filter((p): p is string => typeof p === 'string' && p !== '');
  return parts.length ? parts.join(': ') : undefined;
}

/** The full URL of an approved request: the service's verified base URL + the checked path. */
export function urlOf(request: ApprovedRequest, platform: PlatformConfig): string {
  const base = platform.services[request.service];
  if (base === undefined) throw new LiveTransportError(`No base URL for service "${request.service}"`);
  const problem = baseUrlProblem(base);
  if (problem) throw new LiveTransportError(`Service "${request.service}": ${problem}`);
  const root = new URL(base.endsWith('/') ? base : `${base}/`);
  const url = new URL(request.path + queryString(request.query), root);
  // The path was checked by the gateway; this makes sure it cannot leave the service either.
  if (url.origin !== root.origin || !url.pathname.startsWith(root.pathname)) {
    throw new LiveTransportError('Request path leaves the service base URL');
  }
  return url.href;
}

/**
 * Live platform transport: sends gateway-approved requests with WAFData.authenticatedRequest.
 * Locked until every endpoint path and service URL is verified, and only GET and the read-only
 * POST, whatever the gateway let through (defence in depth). It never asks for a security token.
 */
export function createWafDataTransport(options: WafDataTransportOptions): Transport {
  const { waf, platform, endpoints } = options;
  const locked = unverified(platform, endpoints);
  return {
    name: 'wafdata',
    send(request: ApprovedRequest): Promise<ApiResponse> {
      try {
        if (locked.length) throw new LiveTransportError(`Live transport locked: ${locked.join('; ')}`);
        const ep = endpoints.endpoints[request.endpoint];
        if (!ep || ep.method !== request.method || ep.service !== request.service) throw new LiveTransportError('Request does not match its endpoint');
        if (request.method !== 'GET' && !(request.method === 'POST' && ep.readOnly === true)) {
          throw new LiveTransportError(`Method ${String(request.method)} is not allowed`);
        }
        const url = urlOf(request, platform);
        const headers: Record<string, string> = { Accept: 'application/json', ...(request.headers ?? {}) };
        let data: string | undefined;
        if (request.method === 'POST') {
          headers['Content-Type'] = 'application/json';
          data = JSON.stringify(request.body ?? {});
        }
        return new Promise<ApiResponse>((resolve, reject) => {
          let done = false;
          const finish = (fn: () => void) => {
            if (done) return;
            done = true;
            fn();
          };
          waf.authenticatedRequest(url, {
            method: request.method as 'GET' | 'POST',
            type: 'json',
            headers,
            ...(data === undefined ? {} : { data }),
            timeout: platform.requestTimeoutMs,
            onComplete: (body) =>
              finish(() => resolve({ status: 200, body, bytes: typeof body === 'string' ? body.length : JSON.stringify(body ?? null).length })),
            // onFailure gets (error, backendResponse, headers); 3DSpace errors carry { errorCode, errorMessage }.
            onFailure: (error, body) =>
              finish(() => {
                const detail = backendMessage(body);
                const base = error instanceof Error ? error.message : String(error);
                reject(new LiveTransportError(`Platform request failed: ${base}${detail ? ` (${detail})` : ''}`));
              }),
            onTimeout: () => finish(() => reject(new LiveTransportError(`Platform request timed out after ${platform.requestTimeoutMs} ms`))),
          });
        });
      } catch (err) {
        return Promise.reject(err instanceof Error ? err : new LiveTransportError(String(err)));
      }
    },
  };
}
