/**
 * Builds the gateway: offline on the synthetic data, or live inside 3DDashboard behind three
 * locks (config flag, verified endpoints, security context). The only place transports are created.
 */
import app from '../../../config/app.json';
import rawPlatform from '../../../config/platform.json';
import { createOfflineTransport } from '../transports/offline';
import { createWafDataTransport, unverified } from '../transports/wafdata';
import { loadWafData, type AmdRequire } from '../transports/wafdata/load';
import { parsePlatformConfig, type PlatformConfig } from '../transports/wafdata/platform-config';
import { activePlatformValues, defaultPlatformValues, type PlatformValues } from '../platform-values';
import { activeEndpointConfig } from './endpoints';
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

const platformWith = (values: PlatformValues): PlatformConfig => parsePlatformConfig({ ...rawPlatform, services: { '3dspace': values.spaceUrl } });

/** The validated config/platform.json, with the repository's default 3DSpace address. */
export const platformConfig: PlatformConfig = platformWith(defaultPlatformValues);

/** config/platform.json with the 3DSpace address in use (the widget settings applied at start, if any). */
export function activePlatformConfig(): PlatformConfig {
  const values = activePlatformValues();
  return values === defaultPlatformValues ? platformConfig : platformWith(values);
}

export class LiveDisabledError extends Error {
  override readonly name = 'LiveDisabledError';
}

/** Builds the offline gateway. The only place transports are created (with createLiveGateway). */
export function createGateway(options: CreateGatewayOptions): ReadOnlyGateway {
  const kind = options.transport ?? app.transport;
  if (kind === 'wafdata') throw new LiveDisabledError('The live transport is created with createLiveGateway, inside 3DDashboard only');
  if (kind !== 'offline') throw new Error(`unknown transport "${kind}" in config/app.json`);
  return new ReadOnlyGateway({
    config: activeEndpointConfig(),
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
  /**
   * The user's security context, "Role.Organization.CollabSpace" (with or without the "ctx::"
   * prefix). Every 3DSpace call needs it as the SecurityContext header.
   */
  readonly securityContext?: string;
}

/** The SecurityContext header value: "ctx::" prefix, URL-encoded (Developer Assistance, "Consuming 3DSpace Web Service"). */
export function securityContextHeader(value: string): string {
  const trimmed = value.trim();
  // Three non-empty parts; names may contain spaces (organizations, collaborative spaces), not line breaks.
  if (!/^(ctx::)?[^.\s][^.\r\n\0]*\.[^.\s][^.\r\n\0]*\.[^.\s][^.\r\n\0]*$/.test(trimmed)) {
    throw new LiveDisabledError(`Security context "${value}" is not "Role.Organization.CollabSpace"`);
  }
  return encodeURIComponent(trimmed.startsWith('ctx::') ? trimmed : `ctx::${trimmed}`);
}

/** Why the live connection cannot be used now, or an empty list. Checks the flag first. */
export function liveProblems(
  enabled: boolean = app.liveTransportEnabled,
  platform: PlatformConfig = activePlatformConfig(),
  endpoints: EndpointConfig = activeEndpointConfig(),
): string[] {
  if (!enabled) return ['The live connection is switched off ("liveTransportEnabled": false in config/app.json)'];
  return unverified(platform, endpoints);
}

/**
 * Builds the gateway to the live platform, behind three locks: the flag in config/app.json,
 * every endpoint path and service URL verified (no TODO_VERIFY), and a security context for the
 * user. Throws LiveDisabledError otherwise.
 */
export async function createLiveGateway(options: LiveGatewayOptions): Promise<ReadOnlyGateway> {
  const platform = options.platform ?? activePlatformConfig();
  const endpoints = options.endpoints ?? activeEndpointConfig();
  const problems = liveProblems(options.enabled ?? app.liveTransportEnabled, platform, endpoints);
  if (problems.length) throw new LiveDisabledError(problems.join('; '));
  if (!options.securityContext) throw new LiveDisabledError('No security context: set the widget preference "securityContext" (Role.Organization.CollabSpace)');
  const securityContext = securityContextHeader(options.securityContext);
  const waf = await loadWafData(options.amdRequire, platform.wafdataModule);
  return new ReadOnlyGateway({
    config: endpoints,
    transport: createWafDataTransport({ waf, platform, endpoints }),
    headers: { SecurityContext: securityContext },
  });
}
