import rawEndpoints from '../../../config/endpoints.json';
import { parseEndpointConfig } from './endpoint-config';

export { ReadOnlyGateway, GatewayRejection, type GatewayDecision, type RejectionCode } from './read-only-gateway';
export { RequestLog, type RequestLogEntry, type LogOutcome } from './request-log';
export { parseEndpointConfig, EndpointConfigError } from './endpoint-config';
export { isSafeSegmentValue } from './allowlist';

/** The validated endpoint templates from config/endpoints.json. */
export const endpointConfig = parseEndpointConfig(rawEndpoints);
