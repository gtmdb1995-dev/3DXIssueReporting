import type { RequestLog } from '../api/gateway';
import type { ApiRequest, ApiResponse } from '../api/types';

/**
 * What the engine needs to read: the read-only gateway itself, or the cache in front of it
 * (request-cache.ts). Either way every call that is really sent passes the gateway.
 */
export interface Reader {
  send(request: ApiRequest): Promise<ApiResponse>;
  readonly log: RequestLog;
}
