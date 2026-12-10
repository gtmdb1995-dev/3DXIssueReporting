/**
 * DEVELOPER NOTE – request builder: the schema (which object types, attributes and
 * relationships exist). Loaded once when the app starts.
 */
import type { ApiRequest } from '../types';
import { endpoint } from './endpoints';

/** Lists concepts, attributes and relationships. */
export function buildSchemaRequests(): ApiRequest[] {
  const ep = endpoint('typeInfo');
  return [{ method: ep.method, service: ep.service, path: ep.path, purpose: 'Load concepts and attributes' }];
}
