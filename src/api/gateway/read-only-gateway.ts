/**
 * DEVELOPER NOTE – ReadOnlyGateway
 * The heart of the read-only guarantee. For every request it:
 *   1. checks the shape (method, service, path, body) and refuses anything else;
 *   2. allows only GET, or POST to an endpoint marked "readOnly": true;
 *   3. matches the path against config/endpoints.json (allowlist.ts);
 *   4. freezes a copy of the approved request, so it cannot be changed afterwards;
 *   5. hands it to the transport (offline, or the live platform transport) and logs the outcome (request-log.ts).
 * A refused request throws GatewayRejection and never reaches a transport.
 */
import {
  ALLOWED_METHODS,
  type AllowedMethod,
  type ApiRequest,
  type ApiResponse,
  type ApprovedRequest,
  type EndpointConfig,
  type Transport,
} from '../types';
import { findPathMatches } from './allowlist';
import { RequestLog } from './request-log';

export type RejectionCode =
  | 'MALFORMED_REQUEST'
  | 'METHOD_NOT_ALLOWED'
  | 'PATH_NOT_ALLOWLISTED'
  | 'SERVICE_MISMATCH'
  | 'METHOD_MISMATCH'
  | 'POST_NOT_READONLY'
  | 'CSRF_TOKEN'
  | 'HEADER_NOT_ALLOWED'
  | 'INVALID_QUERY'
  | 'BODY_NOT_ALLOWED'
  | 'INVALID_BODY';

export class GatewayRejection extends Error {
  override readonly name = 'GatewayRejection';
  constructor(
    readonly code: RejectionCode,
    message: string,
  ) {
    super(`${code}: ${message}`);
  }
}

export type GatewayDecision =
  | { readonly allowed: true; readonly request: ApprovedRequest }
  | { readonly allowed: false; readonly code: RejectionCode; readonly message: string };

/** Header names that carry anti-CSRF or security tokens. The widget never sends one. */
const TOKEN_NAME_RE = /csrf|xsrf|token/i;
/**
 * The only headers a request may carry (lower case). SecurityContext selects the user's role
 * on the platform; VERIFY in the platform spike. Authentication is handled by the live transport, never here.
 */
const ALLOWED_HEADERS = new Set(['accept', 'accept-language', 'content-type', 'securitycontext']);
const QUERY_KEY_RE = /^[A-Za-z0-9_.$[\]-]{1,64}$/;
const MAX_BODY_BYTES = 64 * 1024;

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const v of Object.values(value)) deepFreeze(v);
  }
  return value;
}

function bodyHasTokenKey(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(bodyHasTokenKey);
  if (!isRecord(value)) return false;
  return Object.entries(value).some(([k, v]) => /csrf|xsrf/i.test(k) || bodyHasTokenKey(v));
}

const reject = (code: RejectionCode, message: string): GatewayDecision => ({ allowed: false, code, message });

/**
 * The one door to the platform (CLAUDE.md rules 1 and 2). Every request is snapshotted,
 * checked against the allowlist from config/endpoints.json, logged, and only then handed to
 * the transport. GET to allowlisted paths; POST only to endpoints flagged readOnly.
 */
export class ReadOnlyGateway {
  readonly log: RequestLog;
  private readonly transport: Transport;
  private readonly config: EndpointConfig;
  private readonly now: () => number;
  private nextId = 1;

  constructor(options: { config: EndpointConfig; transport: Transport; log?: RequestLog; now?: () => number }) {
    this.config = options.config;
    this.transport = options.transport;
    this.log = options.log ?? new RequestLog();
    this.now = options.now ?? (() => Date.now());
  }

  /** Pure check: never calls the transport and never logs. */
  check(input: ApiRequest): GatewayDecision {
    // Snapshot first, so getters or later mutation cannot change what was checked.
    let req: ApiRequest;
    try {
      req = structuredClone(input);
    } catch {
      return reject('MALFORMED_REQUEST', 'request is not a plain data object');
    }
    if (!isRecord(req)) return reject('MALFORMED_REQUEST', 'request must be an object');
    const { method, service, path, purpose } = req;
    if (typeof method !== 'string' || typeof service !== 'string' || typeof path !== 'string') {
      return reject('MALFORMED_REQUEST', 'method, service and path must be strings');
    }
    if (typeof purpose !== 'string' || purpose.trim() === '') {
      return reject('MALFORMED_REQUEST', 'purpose is required');
    }

    // Rule: only GET and POST, exact spelling.
    if (!(ALLOWED_METHODS as readonly string[]).includes(method)) {
      return reject('METHOD_NOT_ALLOWED', `method "${method}" is not allowed`);
    }

    // Rule: no CSRF/security token anywhere; only allowlisted headers.
    if (req.headers !== undefined) {
      if (!isRecord(req.headers)) return reject('MALFORMED_REQUEST', 'headers must be an object');
      for (const [name, value] of Object.entries(req.headers)) {
        if (TOKEN_NAME_RE.test(name)) return reject('CSRF_TOKEN', `header "${name}" carries a token`);
        if (!ALLOWED_HEADERS.has(name.toLowerCase())) {
          return reject('HEADER_NOT_ALLOWED', `header "${name}" is not allowed`);
        }
        if (typeof value !== 'string' || /[\r\n\0]/.test(value)) {
          return reject('HEADER_NOT_ALLOWED', `header "${name}" has an invalid value`);
        }
      }
    }

    // Rule: query keys are plain, values scalar, no tokens.
    if (req.query !== undefined) {
      if (!isRecord(req.query)) return reject('INVALID_QUERY', 'query must be an object');
      for (const [key, value] of Object.entries(req.query)) {
        if (TOKEN_NAME_RE.test(key)) return reject('CSRF_TOKEN', `query parameter "${key}" carries a token`);
        if (!QUERY_KEY_RE.test(key)) return reject('INVALID_QUERY', `query key "${key}" is not allowed`);
        const t = typeof value;
        if (t !== 'string' && t !== 'number' && t !== 'boolean') {
          return reject('INVALID_QUERY', `query value for "${key}" must be a scalar`);
        }
      }
    }

    // Rule: never call a token or CSRF endpoint, even if a generic template would match it.
    if (path.split('/').some((segment) => TOKEN_NAME_RE.test(safeDecode(segment)))) {
      return reject('CSRF_TOKEN', `path "${path}" names a token endpoint`);
    }

    // Rule: path must match an allowlisted template exactly.
    const matches = findPathMatches(this.config, path);
    if (matches.length === 0) return reject('PATH_NOT_ALLOWLISTED', `path "${path}" is not allowlisted`);
    const sameService = matches.filter((m) => m.template.service === service);
    if (sameService.length === 0) {
      return reject('SERVICE_MISMATCH', `path "${path}" is not allowlisted for service "${service}"`);
    }
    const match = sameService.find((m) => m.template.method === method);
    if (!match) return reject('METHOD_MISMATCH', `${method} is not the method allowlisted for "${path}"`);

    // Rule: POST only to endpoints flagged readOnly (checked again here, not only at config load).
    if (method === 'POST' && match.template.readOnly !== true) {
      return reject('POST_NOT_READONLY', `endpoint "${match.endpoint}" is not flagged readOnly`);
    }

    // Rule: GET has no body; POST body is a JSON object of bounded size without token fields.
    if (method === 'GET' && req.body !== undefined) return reject('BODY_NOT_ALLOWED', 'GET must not have a body');
    if (method === 'POST') {
      if (!isRecord(req.body)) return reject('INVALID_BODY', 'POST body must be a JSON object');
      let json: string;
      try {
        json = JSON.stringify(req.body);
      } catch {
        return reject('INVALID_BODY', 'POST body is not JSON-serialisable');
      }
      if (new TextEncoder().encode(json).length > MAX_BODY_BYTES) return reject('INVALID_BODY', 'POST body too large');
      if (bodyHasTokenKey(req.body)) return reject('CSRF_TOKEN', 'POST body carries a token field');
    }

    const approved = deepFreeze({
      ...req,
      method: method as AllowedMethod,
      endpoint: match.endpoint,
      params: { ...match.params },
      requestId: 0,
    }) as unknown as ApprovedRequest;
    return { allowed: true, request: approved };
  }

  /** Checks, logs and (if allowed) sends the request. Throws GatewayRejection when refused. */
  async send(input: ApiRequest): Promise<ApiResponse> {
    const decision = this.check(input);
    const id = this.nextId++;
    const started = this.now();
    const base = {
      id,
      time: started,
      method: String(input?.method),
      service: String(input?.service),
      path: String(input?.path),
      purpose: String(input?.purpose ?? ''),
      requestBytes: input?.body === undefined ? 0 : safeSize(input.body),
    };

    if (!decision.allowed) {
      this.log.add({ ...base, outcome: 'rejected', reason: `${decision.code}: ${decision.message}` });
      throw new GatewayRejection(decision.code, decision.message);
    }

    const request = deepFreeze({ ...decision.request, requestId: id }) as ApprovedRequest;
    this.log.add({
      ...base,
      ...(request.query ? { query: request.query } : {}),
      ...(request.body !== undefined ? { body: request.body } : {}),
      endpoint: request.endpoint,
      outcome: 'ok',
    });
    try {
      const response = await this.transport.send(request);
      this.log.update(id, {
        status: response.status,
        responseBytes: response.bytes ?? safeSize(response.body),
        durationMs: this.now() - started,
        outcome: response.status >= 400 ? 'error' : 'ok',
      });
      return response;
    } catch (err) {
      this.log.update(id, { outcome: 'error', reason: String(err), durationMs: this.now() - started });
      throw err;
    }
  }
}

function safeDecode(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

function safeSize(value: unknown): number {
  try {
    return new TextEncoder().encode(JSON.stringify(value) ?? '').length;
  } catch {
    return 0;
  }
}
