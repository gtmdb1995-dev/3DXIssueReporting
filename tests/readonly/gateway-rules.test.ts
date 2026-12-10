// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { GatewayRejection } from '../../src/api/gateway';
import type { ApiRequest } from '../../src/api/types';
import { makeGateway, valid } from './helpers';

const codeOf = (gw: ReturnType<typeof makeGateway>['gateway'], req: ApiRequest) => {
  const d = gw.check(req);
  return d.allowed ? 'ALLOWED' : d.code;
};

describe('ReadOnlyGateway: allowed calls', () => {
  it.each(Object.entries(valid))('allows the %s endpoint and tags it', async (name, make) => {
    const { gateway, transport } = makeGateway();
    await gateway.send(make());
    expect(transport.received).toHaveLength(1);
    expect(transport.received[0]?.endpoint).toBe(name);
  });

  it('hands the transport a frozen snapshot, not the caller object', async () => {
    const { gateway, transport } = makeGateway();
    const req = { ...valid.testPost(), body: { query: 'type:Issue' } };
    await gateway.send(req);
    const sent = transport.received[0];
    if (!sent) throw new Error('nothing sent');
    expect(sent).not.toBe(req);
    expect(Object.isFrozen(sent)).toBe(true);
    expect(Object.isFrozen(sent.body)).toBe(true);
    req.body.query = 'changed after send';
    expect((sent.body as { query: string }).query).toBe('type:Issue');
  });
});

describe('ReadOnlyGateway: one rule per test', () => {
  const { gateway } = makeGateway();

  it('rule: method must be GET or POST', () => {
    expect(codeOf(gateway, { ...valid.issueRead(), method: 'DELETE' })).toBe('METHOD_NOT_ALLOWED');
  });

  it('rule: path must match an allowlisted template', () => {
    expect(codeOf(gateway, { ...valid.issueRead(), path: 'TODO_VERIFY/issue' })).toBe('PATH_NOT_ALLOWLISTED');
  });

  it('rule: service must match the template', () => {
    expect(codeOf(gateway, { ...valid.issueRead(), service: '3dsearch' })).toBe('SERVICE_MISMATCH');
  });

  it('rule: method must match the template', () => {
    expect(codeOf(gateway, { ...valid.issueRead(), method: 'POST', body: {} })).toBe('METHOD_MISMATCH');
    expect(codeOf(gateway, { ...valid.testPost(), method: 'GET', body: undefined })).toBe('METHOD_MISMATCH');
  });

  it('rule: POST only to endpoints flagged readOnly (also checked at request time)', async () => {
    const { ReadOnlyGateway } = await import('../../src/api/gateway');
    const gw = new ReadOnlyGateway({
      // Bypasses parseEndpointConfig on purpose, to prove the runtime check exists.
      config: { schemaVersion: 1, endpoints: { s: { service: '3dsearch', method: 'POST', path: 'x/search' } } },
      transport: { name: 'none', send: () => Promise.reject(new Error('must not be called')) },
    });
    expect(codeOf(gw as never, { ...valid.testPost(), service: '3dsearch', path: 'x/search' })).toBe('POST_NOT_READONLY');
  });

  it('rule: no CSRF / security-token header', () => {
    expect(codeOf(gateway, { ...valid.testPost(), headers: { ENO_CSRF_TOKEN: 'abc' } })).toBe('CSRF_TOKEN');
  });

  it('rule: no token or CSRF endpoint, even when a generic template matches', () => {
    expect(codeOf(gateway, { ...valid.issueRead(), path: 'TODO_VERIFY/csrf/token' })).toBe('CSRF_TOKEN');
    expect(codeOf(gateway, { ...valid.issueRead(), path: 'TODO_VERIFY/issue/%43SRF' })).toBe('CSRF_TOKEN');
  });

  it('rule: only allowlisted headers', () => {
    expect(codeOf(gateway, { ...valid.issueRead(), headers: { Authorization: 'Basic x' } })).toBe('HEADER_NOT_ALLOWED');
    expect(codeOf(gateway, { ...valid.issueRead(), headers: { SecurityContext: 'ctx' } })).toBe('ALLOWED');
  });

  it('rule: header values cannot inject new lines', () => {
    expect(codeOf(gateway, { ...valid.issueRead(), headers: { Accept: 'x\r\nX-CSRF: 1' } })).toBe('HEADER_NOT_ALLOWED');
  });

  it('rule: no token in query parameters', () => {
    expect(codeOf(gateway, { ...valid.issueRead(), query: { csrf: 'x' } })).toBe('CSRF_TOKEN');
  });

  it('rule: query keys plain and values scalar', () => {
    expect(codeOf(gateway, { ...valid.issueRead(), query: { 'a b': 'x' } })).toBe('INVALID_QUERY');
    expect(codeOf(gateway, { ...valid.issueRead(), query: { a: { b: 1 } as never } })).toBe('INVALID_QUERY');
  });

  it('rule: GET has no body', () => {
    expect(codeOf(gateway, { ...valid.issueRead(), body: { a: 1 } })).toBe('BODY_NOT_ALLOWED');
  });

  it('rule: POST body is a JSON object without token fields and of bounded size', () => {
    expect(codeOf(gateway, { ...valid.testPost(), body: 'text' })).toBe('INVALID_BODY');
    expect(codeOf(gateway, { ...valid.testPost(), body: [1] })).toBe('INVALID_BODY');
    expect(codeOf(gateway, { ...valid.testPost(), body: { nested: { csrf: 'x' } } })).toBe('CSRF_TOKEN');
    expect(codeOf(gateway, { ...valid.testPost(), body: { q: 'x'.repeat(70_000) } })).toBe('INVALID_BODY');
  });

  it('rule: purpose is required (it is shown in the Request inspector)', () => {
    expect(codeOf(gateway, { ...valid.issueRead(), purpose: ' ' })).toBe('MALFORMED_REQUEST');
  });

  it('rule: request must be plain data (no functions, proxies)', () => {
    expect(codeOf(gateway, { ...valid.testPost(), body: { f: () => 1 } })).toBe('MALFORMED_REQUEST');
  });
});

describe('ReadOnlyGateway: rejection behaviour and logging', () => {
  it('throws GatewayRejection and never calls the transport', async () => {
    const { gateway, transport } = makeGateway();
    await expect(gateway.send({ ...valid.issueRead(), method: 'PATCH' })).rejects.toBeInstanceOf(GatewayRejection);
    expect(transport.received).toHaveLength(0);
  });

  it('logs rejected calls with the reason', async () => {
    const { gateway } = makeGateway();
    await gateway.send({ ...valid.issueRead(), method: 'PUT' }).catch(() => undefined);
    const [entry] = gateway.log.all();
    expect(entry).toMatchObject({ outcome: 'rejected', method: 'PUT', path: valid.issueRead().path });
    expect(entry?.reason).toMatch(/^METHOD_NOT_ALLOWED/);
  });

  it('logs allowed calls with endpoint, status, sizes and duration', async () => {
    const { gateway } = makeGateway({ status: 200, body: { data: [1, 2, 3] } });
    await gateway.send(valid.testPost());
    const [entry] = gateway.log.all();
    expect(entry).toMatchObject({
      outcome: 'ok',
      endpoint: 'testPost',
      status: 200,
      responseBytes: JSON.stringify({ data: [1, 2, 3] }).length,
      durationMs: 5,
      purpose: 'Test read-only POST',
    });
    expect(entry?.requestBytes).toBeGreaterThan(0);
  });

  it('logs transport failures as errors and rethrows', async () => {
    const { ReadOnlyGateway, endpointConfig } = await import('../../src/api/gateway');
    const gw = new ReadOnlyGateway({
      config: endpointConfig,
      transport: { name: 'failing', send: () => Promise.reject(new Error('not supported offline')) },
    });
    await expect(gw.send(valid.issueSearch())).rejects.toThrow('not supported offline');
    expect(gw.log.all()[0]).toMatchObject({ outcome: 'error', reason: 'Error: not supported offline' });
  });

  it('notifies log subscribers (for the Request inspector)', async () => {
    const { gateway } = makeGateway();
    const seen: number[] = [];
    const off = gateway.log.subscribe((entries) => seen.push(entries.length));
    await gateway.send(valid.issueSearch());
    off();
    await gateway.send(valid.issueSearch());
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.at(-1)).toBe(1);
  });
});

describe('ReadOnlyGateway: R2026x paths and headers', () => {
  it('a literal segment wins over a parameter: ".../issue/search" is the search, not a read of id "search"', () => {
    const { gateway } = makeGateway();
    expect(gateway.check(valid.issueSearch())).toMatchObject({ allowed: true, request: { endpoint: 'issueSearch', params: {} } });
    expect(gateway.check(valid.issueRead())).toMatchObject({ allowed: true, request: { endpoint: 'issueRead' } });
  });

  it('accepts the ":" inside "dseng:EngItem", and the id stays one plain segment', () => {
    const { gateway } = makeGateway();
    expect(gateway.check(valid.engItemRead())).toMatchObject({ allowed: true, request: { endpoint: 'engItemRead' } });
    expect(codeOf(gateway, { ...valid.engItemRead(), path: 'TODO_VERIFY/resources/v1/modeler/dseng/dseng:EngItem/a:b' })).toBe('PATH_NOT_ALLOWLISTED');
  });

  it('adds its own headers (SecurityContext) to every request, checked and logged like any other', async () => {
    const { gateway, transport } = makeGateway(undefined, { SecurityContext: 'ctx%3A%3AReader.Org.Space' });
    await gateway.send(valid.issueSearch());
    expect(transport.received[0]?.headers).toEqual({ SecurityContext: 'ctx%3A%3AReader.Org.Space' });
    expect(gateway.check(valid.issueRead())).toMatchObject({ allowed: true });
  });

  it('its own headers cannot smuggle a token past the rules', async () => {
    const { gateway, transport } = makeGateway(undefined, { ENO_CSRF_TOKEN: 'x' });
    await expect(gateway.send(valid.issueSearch())).rejects.toBeInstanceOf(GatewayRejection);
    expect(transport.received).toHaveLength(0);
  });
});
