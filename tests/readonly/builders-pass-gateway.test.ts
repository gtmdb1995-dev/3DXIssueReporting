// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { buildReadRequest, buildSearchRequest } from '../../src/api/builders';
import { CONCEPTS, RELATIONSHIPS } from '../../src/api/platform-model';
import type { ApiRequest } from '../../src/api/types';
import { makeGateway } from './helpers';

/** Every request the builders can produce must pass the gate unchanged (and nothing else is needed). */
describe('builders only produce requests the read-only gateway allows', () => {
  const { gateway } = makeGateway();
  const ID = '0123456789ABCDEF0123456789ABCDEF';
  const requests: [string, ApiRequest][] = CONCEPTS.flatMap((c): [string, ApiRequest][] => [
    [`${c.name} search, page 1`, buildSearchRequest(c.name, { page: 1 })],
    [`${c.name} search, text and last page`, buildSearchRequest(c.name, { page: 5, pageSize: 1000, searchText: 'crack "A" & B' })],
    [`${c.name} read`, buildReadRequest(c.name, ID)],
    ...RELATIONSHIPS.filter((r) => r.from === c.name).map((r): [string, ApiRequest] => [`${c.name} read with ${r.field}`, buildReadRequest(c.name, ID, [r.field])]),
  ]);

  it.each(requests)('%s', (_label, request) => {
    const decision = gateway.check(request);
    expect(decision).toMatchObject({ allowed: true, request: { method: 'GET', service: '3dspace' } });
  });

  it('every request is a GET without a body', () => {
    for (const [, r] of requests) {
      expect(r.method).toBe('GET');
      expect(r).not.toHaveProperty('body');
    }
  });

  it('a value that would change the path structure is rejected, not encoded around', () => {
    // fillPath encodes '/', and the gateway refuses encoded slashes, so ids cannot escape their segment.
    expect(gateway.check(buildReadRequest('Issue', '../admin'))).toMatchObject({ allowed: false });
    // ".../issue/search" is the search service: an id can never be "search".
    expect(() => buildReadRequest('Issue', 'search')).toThrow(/reserved/);
  });
});
