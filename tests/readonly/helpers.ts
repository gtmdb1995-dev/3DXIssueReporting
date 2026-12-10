import { ReadOnlyGateway, endpointConfig } from '../../src/api/gateway';
import type { ApiRequest, ApprovedRequest, Transport } from '../../src/api/types';

/** Records what reaches the transport. Anything recorded here passed the gateway. */
export class RecordingTransport implements Transport {
  readonly name = 'recording';
  readonly received: ApprovedRequest[] = [];
  constructor(private readonly reply: { status: number; body: unknown } = { status: 200, body: { data: [] } }) {}
  async send(request: ApprovedRequest) {
    this.received.push(request);
    return this.reply;
  }
}

export function makeGateway(reply?: { status: number; body: unknown }) {
  const transport = new RecordingTransport(reply);
  let t = 1000;
  const gateway = new ReadOnlyGateway({ config: endpointConfig, transport, now: () => (t += 5) });
  return { gateway, transport };
}

/** Valid requests for each endpoint in config/endpoints.json. */
export const valid = {
  search: (): ApiRequest => ({
    method: 'POST',
    service: '3dsearch',
    path: 'TODO_VERIFY/search',
    body: { query: 'type:Issue', top: 100, skip: 0 },
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    purpose: 'Search Issues (page 1)',
  }),
  classification: (): ApiRequest => ({
    method: 'GET',
    service: '3dspace',
    path: 'TODO_VERIFY/issue/0123456789ABCDEF/classification',
    query: { select: 'defectCode' },
    purpose: 'Read classification of one Issue',
  }),
  typeInfo: (): ApiRequest => ({
    method: 'GET',
    service: '3dspace',
    path: 'TODO_VERIFY/types',
    purpose: 'List concepts',
  }),
};
