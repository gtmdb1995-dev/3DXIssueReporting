/**
 * DEVELOPER NOTE – the endpoint list, read once and validated (see endpoint-config.ts).
 */
import rawEndpoints from '../../../config/endpoints.json';
import { parseEndpointConfig } from './endpoint-config';

/** The validated endpoint templates from config/endpoints.json. */
export const endpointConfig = parseEndpointConfig(rawEndpoints);
