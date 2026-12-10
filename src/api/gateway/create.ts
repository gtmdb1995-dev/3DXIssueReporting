/**
 * DEVELOPER NOTE – building the gateway
 * createGateway() gives the offline gateway (synthetic data). createLiveGateway() gives the
 * gateway that talks to the platform through the platform transport – but only when config/app.json has
 * "liveTransportEnabled": true AND every TODO_VERIFY in the config is resolved; otherwise it
 * refuses (liveProblems() says why). Either way the same ReadOnlyGateway checks every request.
 */
import app from '../../../config/app.json';
import rawPlatform from '../../../config/platform.json';
import { createOfflineTransport } from '../transports/offline';
import { createWafDataTransport, unverified } from '../transports/wafdata';
import { loadWafData, type AmdRequire } from '../transports/wafdata/load';
import { parsePlatformConfig, type PlatformConfig } from '../transports/wafdata/platform-config';
import { endpointConfig } from './endpoints';
import { ReadOnlyGateway } from './read-only-gateway';
import type { EndpointConfig } from '../types';

export type { AmdRequire };

export interface CreateGatewayOptions {
  /** YYYY-MM-DD reference date for the offline data. */
  readonly asOf: string;
  readonly seed?: number;
  /** Overrides config/app.json, for tests. Only "offline" can be created this way. */
  readonly transport?: 'offline' | 'wafdata';
}

/** The validated config/platform.json. */
export const platformConfig: PlatformConfig = parsePlatformConfig(rawPlatform);

export class LiveDisabledError extends Error {
  override readonly name = 'LiveDisabledError';
}

/** Builds the offline gateway. The only place transports are created (with createLiveGateway). */
export function createGateway(options: CreateGatewayOptions): ReadOnlyGateway {
  const kind = options.transport ?? app.transport;
  if (kind === 'wafdata') throw new LiveDisabledError('The live transport is created with createLiveGateway, inside 3DDashboard only');
  if (kind !== 'offline') throw new Error(`unknown transport "${kind}" in config/app.json`);
  return new ReadOnlyGateway({
    config: endpointConfig,
    transport: createOfflineTransport({ asOf: options.asOf, ...(options.seed === undefined ? {} : { seed: options.seed }) }),
  });
}

export interface LiveGatewayOptions {
  /** The AMD loader of the 3DDashboard page. */
  readonly amdRequire: AmdRequire | undefined;
  /** For tests only; defaults to config/app.json and config/platform.json. */
  readonly enabled?: boolean;
  readonly platform?: PlatformConfig;
  readonly endpoints?: EndpointConfig;
}

/** Why the live connection cannot be used now, or an empty list. Checks the flag first. */
export function liveProblems(
  enabled: boolean = app.liveTransportEnabled,
  platform: PlatformConfig = platformConfig,
  endpoints: EndpointConfig = endpointConfig,
): string[] {
  if (!enabled) return ['The live connection is switched off ("liveTransportEnabled": false in config/app.json)'];
  return unverified(platform, endpoints);
}

/**
 * Builds the gateway to the live platform, behind two locks: the flag in config/app.json, and
 * every endpoint path and service URL verified (no TODO_VERIFY). Throws LiveDisabledError otherwise.
 */
export async function createLiveGateway(options: LiveGatewayOptions): Promise<ReadOnlyGateway> {
  const platform = options.platform ?? platformConfig;
  const endpoints = options.endpoints ?? endpointConfig;
  const problems = liveProblems(options.enabled ?? app.liveTransportEnabled, platform, endpoints);
  if (problems.length) throw new LiveDisabledError(problems.join('; '));
  const waf = await loadWafData(options.amdRequire, platform.wafdataModule);
  return new ReadOnlyGateway({ config: endpoints, transport: createWafDataTransport({ waf, platform, endpoints }) });
}
