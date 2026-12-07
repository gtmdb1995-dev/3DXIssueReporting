import { buildSchemaRequests } from '../api/builders';
import type { ReadOnlyGateway } from '../api/gateway';
import type { SchemaResponse } from '../api/types';
import { ApiError, errorText } from './api-error';

export async function loadSchema(gateway: ReadOnlyGateway): Promise<SchemaResponse> {
  const [request] = buildSchemaRequests();
  if (!request) throw new Error('no schema request');
  const response = await gateway.send(request);
  if (response.status !== 200) throw new ApiError(response.status, errorText(response.body, response.status));
  return response.body as SchemaResponse;
}
