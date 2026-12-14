/**
 * The endpoint allowlist (config/endpoints.json), validated once at start.
 */
import rawEndpoints from '../../../config/endpoints.json';
import { parseEndpointConfig } from './endpoint-config';

/** The validated endpoint templates from config/endpoints.json. */
export const endpointConfig = parseEndpointConfig(rawEndpoints);
