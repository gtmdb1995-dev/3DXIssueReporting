/**
 * Shared API types. Every data access is expressed as an ApiRequest and must pass the
 * ReadOnlyGateway (src/api/gateway) before any transport sees it (PLAN.md §2, §6).
 *
 * The platform response shapes at the bottom follow the R2026x Developer Assistance (3DSpace
 * Issue, Change Action and Engineering services). They are documented, not yet verified on our
 * platform. The offline transport answers in exactly these shapes, so the engine never notices
 * the switch; src/api/platform-mapping.ts turns them into PlatformObject.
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
  /** Key of the matched endpoint in config/endpoints.json. */
  readonly endpoint: string;
  /** Values of the `{param}` segments of the matched path template (still URL-encoded). */
  readonly params: Readonly<Record<string, string>>;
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

// ---------------------------------------------------------------------------
// Schema

export type DataType = 'string' | 'number' | 'date' | 'enum' | 'person' | 'bool';
export type AttributeValue = string | number | boolean | null;

export interface AttributeDef {
  readonly name: string;
  readonly displayName: string;
  readonly dataType: DataType;
  /** Allowed values, for dataType "enum". */
  readonly values?: readonly string[];
}

export interface ConceptDef {
  readonly name: string;
  readonly displayName: string;
  readonly attributes: readonly AttributeDef[];
}

export interface RelationshipDef {
  readonly name: string;
  readonly displayName: string;
  readonly from: string;
  readonly to: string;
}

export interface SchemaResponse {
  readonly concepts: readonly ConceptDef[];
  readonly relationships: readonly RelationshipDef[];
}

// ---------------------------------------------------------------------------
// Queries

export const FILTER_OPS = ['eq', 'neq', 'in', 'contains', 'gt', 'gte', 'lt', 'lte', 'isEmpty', 'notEmpty'] as const;
export type FilterOp = (typeof FILTER_OPS)[number];

export interface Predicate {
  readonly attribute: string;
  readonly op: FilterOp;
  /** Array for "in"; absent for isEmpty / notEmpty. */
  readonly value?: AttributeValue | readonly AttributeValue[];
}

export interface FilterGroup {
  readonly combine: 'and' | 'or';
  readonly items: readonly FilterNode[];
}

export type FilterNode = Predicate | FilterGroup;

export interface OrderBy {
  readonly attribute: string;
  readonly direction: 'asc' | 'desc';
}

/**
 * What the user wants to see: one concept, some attributes, optional filter and sort.
 * The platform search only takes a search text and paging, so `filter` and `orderBy` are
 * applied by the engine after the objects are read (src/engine/query.ts).
 */
export interface QuerySpec {
  readonly concept: string;
  readonly select: readonly string[];
  readonly filter?: FilterNode;
  readonly orderBy?: OrderBy;
  /** Passed to the platform as `$searchStr`. Omitted: every object of the concept the user may see. */
  readonly searchText?: string;
}

export type Direction = 'out' | 'in';

/** One object in the engine's own shape, after mapping from the platform response. */
export interface PlatformObject {
  readonly id: string;
  /** Concept name (Issue, ChangeAction, Item), not the platform type name. */
  readonly type: string;
  readonly attributes: Readonly<Record<string, AttributeValue>>;
}

// ---------------------------------------------------------------------------
// Platform responses (R2026x Developer Assistance; VERIFY on our platform in the spike).
// Only the parts the widget reads are typed. The offline transport answers in these shapes.

/** A reference to an object, as search results and relationship fields return it. */
export interface PlatformRef {
  readonly source: string;
  readonly type: string;
  readonly identifier: string;
  readonly relativePath: string;
}

/** An Issue or Change Action as `GET .../issue/{id}` or `.../changeaction/{id}` returns it: flat fields. */
export type PlatformRecord = Readonly<Record<string, unknown>>;

/** Engineering services wrap objects: `{ totalItems, member: [...] }`. */
export interface MemberList {
  readonly totalItems: number;
  readonly member: readonly PlatformRecord[];
}

/** Error body of the 3DSpace services. */
export interface ErrorResponse {
  readonly errorCode?: string;
  readonly errorMessage?: string;
}
