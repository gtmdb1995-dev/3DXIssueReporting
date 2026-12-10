import { ReadOnlyGateway, endpointConfig } from '../../src/api/gateway';
import type { ApiRequest, ApprovedRequest, EndpointConfig, Transport } from '../../src/api/types';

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

/**
 * The repository endpoints (all GET) plus one read-only POST that exists only in tests, so the
 * gateway's POST rules (body checks, readOnly flag) stay covered although no real endpoint uses POST.
 */
export const testConfig: EndpointConfig = {
  schemaVersion: 1,
  endpoints: {
    ...endpointConfig.endpoints,
    testPost: { service: '3dspace', method: 'POST', path: 'test/readonly-post', readOnly: true },
  },
};

export function makeGateway(reply?: { status: number; body: unknown }, headers?: Record<string, string>) {
  const transport = new RecordingTransport(reply);
  let t = 1000;
  const gateway = new ReadOnlyGateway({ config: testConfig, transport, now: () => (t += 5), ...(headers ? { headers } : {}) });
  return { gateway, transport };
}

const ID = '0123456789ABCDEF0123456789ABCDEF';
const BASE = 'TODO_VERIFY/resources/v1/modeler';

/** One valid request per endpoint, keyed by endpoint name. */
export const valid = {
  issueSearch: (): ApiRequest => ({
    method: 'GET',
    service: '3dspace',
    path: `${BASE}/dsiss/issue/search`,
    query: { $searchStr: 'crack', $top: 100, $skip: 0 },
    purpose: 'Search Issue (page 1)',
  }),
  issueRead: (): ApiRequest => ({
    method: 'GET',
    service: '3dspace',
    path: `${BASE}/dsiss/issue/${ID}`,
    query: { $fields: 'resolvedBy' },
    purpose: 'Read one Issue',
  }),
  changeActionSearch: (): ApiRequest => ({
    method: 'GET',
    service: '3dspace',
    path: `${BASE}/dslc/changeaction/search`,
    query: { $top: 50, $skip: 50 },
    purpose: 'Search Change Action (page 2)',
  }),
  changeActionRead: (): ApiRequest => ({
    method: 'GET',
    service: '3dspace',
    path: `${BASE}/dslc/changeaction/${ID}`,
    purpose: 'Read one Change Action',
  }),
  engItemSearch: (): ApiRequest => ({
    method: 'GET',
    service: '3dspace',
    path: `${BASE}/dseng/dseng:EngItem/search`,
    query: { $top: 10, $skip: 0 },
    purpose: 'Search Item (page 1)',
  }),
  engItemRead: (): ApiRequest => ({
    method: 'GET',
    service: '3dspace',
    path: `${BASE}/dseng/dseng:EngItem/${ID}`,
    purpose: 'Read one Item',
  }),
  testPost: (): ApiRequest => ({
    method: 'POST',
    service: '3dspace',
    path: 'test/readonly-post',
    body: { query: 'x', top: 100, skip: 0 },
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    purpose: 'Test read-only POST',
  }),
};

/** Shorthands used by the rule tests: a GET with a path parameter, and the test POST. */
export const object = valid.issueRead;
export const post = valid.testPost;
