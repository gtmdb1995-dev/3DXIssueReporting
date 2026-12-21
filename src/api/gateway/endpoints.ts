/**
 * The endpoint allowlist: config/endpoints.json (method, service) with the paths of the platform
 * values (src/api/platform-values.ts), validated. `endpointConfig` holds the repository defaults;
 * `activeEndpointConfig()` the paths in use (the widget settings applied at start, if any).
 */
import rawEndpoints from '../../../config/endpoints.json';
import { activePlatformValues, defaultPlatformValues, withPaths, type PlatformValues } from '../platform-values';
import { parseEndpointConfig } from './endpoint-config';
import type { EndpointConfig } from '../types';

/** The validated endpoint templates with the repository's default paths. */
export const endpointConfig = parseEndpointConfig(withPaths(rawEndpoints, defaultPlatformValues));

let cache: { values: PlatformValues; config: EndpointConfig } = { values: defaultPlatformValues, config: endpointConfig };

/** The validated endpoint templates with the paths in use. Fails closed on an unsafe path. */
export function activeEndpointConfig(): EndpointConfig {
  const values = activePlatformValues();
  if (cache.values !== values) cache = { values, config: parseEndpointConfig(withPaths(rawEndpoints, values)) };
  return cache.config;
}
