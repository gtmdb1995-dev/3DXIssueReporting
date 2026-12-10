// @vitest-environment node
import { describe, expect, it } from 'vitest';
import type { ApiRequest } from '../../src/api/types';
import { makeGateway, valid } from './helpers';

/** Tries every forbidden method, path and header trick. None may reach the transport. */
const FORBIDDEN_METHODS = [
  'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS', 'TRACE', 'CONNECT', 'PROPFIND', 'MERGE',
  'get', 'post', 'Get', ' GET', 'GET ', 'GET\n', '', 'DELETE /x',
];

const FORBIDDEN_PATHS = [
  '', '/', '/TODO_VERIFY/types', 'TODO_VERIFY/types/', 'TODO_VERIFY//types', 'TODO_VERIFY/types?x=1',
  'TODO_VERIFY/types#x', 'TODO_VERIFY/../types', 'TODO_VERIFY/issue/..', 'TODO_VERIFY/issue/.',
  'TODO_VERIFY/issue/%2e%2e', 'TODO_VERIFY/issue/%2E%2E', 'TODO_VERIFY/issue/a%2Fb', 'TODO_VERIFY/issue/a%5cb',
  'TODO_VERIFY/issue/a%00', 'TODO_VERIFY/issue/a%252e', 'TODO_VERIFY/issue/a\\b', 'TODO_VERIFY/issue/a b',
  'TODO_VERIFY/issue/a\u0000', 'TODO_VERIFY/issue/%zz', 'https://evil.invalid/TODO_VERIFY/types',
  '//evil.invalid/TODO_VERIFY/types', 'TODO_VERIFY/types/../../admin', 'TODO_VERIFY/csrf/token',
  'resources/v1/application/CSRF', 'TODO_VERIFY/issue/x/y/z/w', 'todo_verify/types',
];

const TOKEN_HEADERS = [
  'ENO_CSRF_TOKEN', 'X-CSRF-Token', 'x-xsrf-token', 'X-Security-Token', 'csrf', 'X-Requested-With-Token',
];

describe('red team: nothing forbidden reaches the transport', () => {
  const attempts: [string, ApiRequest][] = [
    ...FORBIDDEN_METHODS.flatMap((method) =>
      Object.values(valid).map((make): [string, ApiRequest] => [`method ${JSON.stringify(method)}`, { ...make(), method }]),
    ),
    ...FORBIDDEN_PATHS.flatMap((path): [string, ApiRequest][] => [
      [`GET path ${JSON.stringify(path)}`, { ...valid.classification(), path }],
      [`POST path ${JSON.stringify(path)}`, { ...valid.search(), path }],
    ]),
    ...TOKEN_HEADERS.map((h): [string, ApiRequest] => [`header ${h}`, { ...valid.search(), headers: { [h]: 'x' } }]),
    ['token in query', { ...valid.classification(), query: { ENO_CSRF_TOKEN: 'x' } }],
    ['token in body', { ...valid.search(), body: { csrf: { value: 'x' } } }],
    ['token deep in body array', { ...valid.search(), body: { a: [{ b: { xsrfToken: 'x' } }] } }],
    ['unknown service', { ...valid.classification(), service: 'admin' }],
    ['POST to a GET endpoint', { ...valid.classification(), method: 'POST', body: {} }],
    ['GET with body', { ...valid.classification(), body: { delete: true } }],
    ['non-object request', 'GET /x' as unknown as ApiRequest],
    ['null request', null as unknown as ApiRequest],
  ];

  it.each(attempts)('rejects %s', async (_label, request) => {
    const { gateway, transport } = makeGateway();
    await expect(gateway.send(request)).rejects.toThrow();
    expect(transport.received).toHaveLength(0);
    expect(gateway.log.all().at(-1)?.outcome).toBe('rejected');
  });

  it('a getter cannot switch the method after the check', async () => {
    const { gateway, transport } = makeGateway();
    let reads = 0;
    const sneaky = {
      ...valid.classification(),
      get method() {
        reads += 1;
        return reads === 1 ? 'GET' : 'DELETE';
      },
    };
    await gateway.send(sneaky).catch(() => undefined);
    for (const r of transport.received) expect(r.method).toBe('GET');
  });

  it('the approved request cannot be mutated by the transport', async () => {
    const { gateway, transport } = makeGateway();
    await gateway.send(valid.classification());
    const sent = transport.received[0];
    if (!sent) throw new Error('nothing sent');
    expect(() => {
      (sent as { method: string }).method = 'DELETE';
    }).toThrow(TypeError);
  });
});
