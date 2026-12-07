/**
 * Shared API types. Every data access is expressed as an ApiRequest and must pass the
 * ReadOnlyGateway (src/api/gateway) before any transport sees it (PLAN.md §2, §6).
 */

/** Methods the widget may ever use. The gateway rejects anything else. */
export const ALLOWED_METHODS = ['GET', 'POST'] as const;
export type AllowedMethod = (typeof ALLOWED_METHODS)[number];

export type QueryValue = string | number | boolean;

/** The exact call the live widget would make. Built by src/api/builders. */
export interface ApiRequest {
  /** Typed as string on purpose: the gateway must be able to see and reject anything. */
  readonly method: string;
  /** Platform service, e.g. "3dsearch" or "3dspace" (base URL is resolved by the transport). */
  readonly service: string;
  /** Path relative to the service base URL, matching a template in config/endpoints.json. */
  readonly path: string;
  readonly query?: Readonly<Record<string, QueryValue>>;
  readonly body?: unknown;
  readonly headers?: Readonly<Record<string, string>>;
  /** Human-readable reason, shown in the Request inspector. */
  readonly purpose: string;
}

declare const approved: unique symbol;

/**
 * A request the gateway has checked, frozen and logged. Only the gateway can create one,
 * and a transport only accepts this type.
 */
export type ApprovedRequest = ApiRequest & {
  readonly method: AllowedMethod;
  readonly endpoint: string;
  readonly requestId: number;
  readonly [approved]: true;
};

export interface ApiResponse<T = unknown> {
  readonly status: number;
  readonly body: T;
  /** Size of the response payload in bytes, if the transport knows it. */
  readonly bytes?: number;
}

export interface Transport {
  readonly name: string;
  send(request: ApprovedRequest): Promise<ApiResponse>;
}

/** One entry of config/endpoints.json. */
export interface EndpointTemplate {
  readonly service: string;
  readonly method: AllowedMethod;
  /** Relative path; `{name}` marks one path segment. */
  readonly path: string;
  /** Required (true) for POST: only read-only POST endpoints (search) are allowed. */
  readonly readOnly?: boolean;
}

export interface EndpointConfig {
  readonly schemaVersion: 1;
  readonly endpoints: Readonly<Record<string, EndpointTemplate>>;
}
