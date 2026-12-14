/**
 * Public face of the gateway, the one door to the platform (CLAUDE.md rule 2). Everything that
 * talks to 3DEXPERIENCE goes through the ReadOnlyGateway built by createGateway/createLiveGateway.
 */

export { ReadOnlyGateway, GatewayRejection, type GatewayDecision, type RejectionCode } from './read-only-gateway';
export { RequestLog, type RequestLogEntry, type LogOutcome } from './request-log';
export { parseEndpointConfig, EndpointConfigError } from './endpoint-config';
export { isSafeSegmentValue } from './allowlist';
export { endpointConfig } from './endpoints';
export { createGateway, createLiveGateway, liveProblems, LiveDisabledError, platformConfig, securityContextHeader, type AmdRequire, type CreateGatewayOptions, type LiveGatewayOptions } from './create';
