/**
 * Public face of the gateway, the one door to the platform (CLAUDE.md rule 2). Everything that
 * talks to 3DEXPERIENCE goes through the ReadOnlyGateway built by createGateway/createLiveGateway.
 */

export { ReadOnlyGateway, GatewayRejection } from './read-only-gateway';
export { RequestLog, type RequestLogEntry } from './request-log';
export { parseEndpointConfig, EndpointConfigError } from './endpoint-config';
export { endpointConfig, activeEndpointConfig } from './endpoints';
export { createGateway, createLiveGateway, liveProblems, LiveDisabledError, platformConfig, activePlatformConfig, securityContextHeader, type AmdRequire } from './create';
// The platform values the gateway sends to: the widget applies its settings once, at start.
export { LIVE_SETTINGS, usePlatformValues, valuesFromSettings } from '../platform-values';
