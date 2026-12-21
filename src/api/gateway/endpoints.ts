/**
 * The endpoint allowlist: config/endpoints.json (method, service) with the paths from
 * config/platform-values.json, validated once at start.
 */
import rawEndpoints from '../../../config/endpoints.json';
import { withPaths } from '../platform-values';
import { parseEndpointConfig } from './endpoint-config';

/** The validated endpoint templates. */
export const endpointConfig = parseEndpointConfig(withPaths(rawEndpoints));
