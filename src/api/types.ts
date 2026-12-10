/**
 * Shared API types. Every data access is expressed as an ApiRequest and must pass the
 * ReadOnlyGateway (src/api/gateway) before any transport sees it (PLAN.md §2, §6).
 *
 * Request bodies and response shapes below are PROVISIONAL: they follow the general shape of
 * platform search/REST responses but must be aligned with our release in the platform spike.
 * The offline transport answers in exactly these shapes, so the engine never notices the switch.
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
  /**
   * True when the attribute is in the search index. Fail-closed: an attribute without the flag is
   * treated as not indexed. The widget searches, filters and sorts only on indexed attributes.
   */
  readonly indexed?: boolean;
  /**
   * Set when the attribute comes from a classification (class) attached to the object, not from
   * its type. Objects without that classification have no value. A classification attribute that
   * is not indexed is read from the database, only when a report uses it (engine/classification.ts).
   */
  readonly classification?: string;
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

/** What the user wants to see: one concept, some attributes, optional filter and sort. */
export interface QuerySpec {
  readonly concept: string;
  readonly select: readonly string[];
  readonly filter?: FilterNode;
  readonly orderBy?: OrderBy;
}

export type Direction = 'out' | 'in';

// ---------------------------------------------------------------------------
// Request bodies and responses (PROVISIONAL, see top of file)

/**
 * "Objects of this type that are linked to any of these ids": how relations are followed through
 * the index, many objects per search instead of one database read per object. `direction` is seen
 * from the objects in `ids`: "out" finds the `to` side of `relationship`, "in" the `from` side.
 * TODO_VERIFY: the index fields that hold relationships, in the platform spike.
 */
export interface LinkedTo {
  readonly relationship: string;
  readonly direction: Direction;
  readonly ids: readonly string[];
}

/** Body of the search POST. */
export interface SearchBody {
  readonly type: string;
  readonly select: readonly string[];
  readonly where?: FilterNode;
  readonly orderBy?: OrderBy;
  readonly linkedTo?: LinkedTo;
  readonly top: number;
  readonly skip: number;
}

export interface PlatformObject {
  readonly id: string;
  readonly type: string;
  readonly attributes: Readonly<Record<string, AttributeValue>>;
  /** Only in answers to a search with `linkedTo`: which of the given ids this object is linked to. */
  readonly linkedFrom?: readonly string[];
}

export interface SearchResponse {
  readonly total: number;
  readonly skip: number;
  readonly top: number;
  readonly items: readonly PlatformObject[];
}

/** Answer to the classification read of one object: its classes and the asked attributes. */
export interface ClassificationResponse {
  readonly id: string;
  readonly classes: readonly string[];
  readonly attributes: Readonly<Record<string, AttributeValue>>;
}

export interface ErrorResponse {
  readonly error: string;
}
