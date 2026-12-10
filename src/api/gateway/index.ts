/**
 * DEVELOPER NOTE – the gateway: the ONE door to the platform
 * Every request to 3DEXPERIENCE goes through ReadOnlyGateway (CLAUDE.md hard rule 2). It checks
 * the method (GET, or POST only to endpoints marked readOnly), the path (allowlist.ts), and logs
 * every request for the Request inspector. Nothing outside this folder may call a transport.
 */

export { ReadOnlyGateway, GatewayRejection, type GatewayDecision, type RejectionCode } from './read-only-gateway';
export { RequestLog, type RequestLogEntry, type LogOutcome } from './request-log';
export { parseEndpointConfig, EndpointConfigError } from './endpoint-config';
export { isSafeSegmentValue } from './allowlist';
export { endpointConfig } from './endpoints';
export { createGateway, createLiveGateway, liveProblems, LiveDisabledError, platformConfig, type AmdRequire, type CreateGatewayOptions, type LiveGatewayOptions } from './create';
