// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { buildReadRequest, buildSearchRequest, fillPath } from '../../src/api/builders';

const BASE = 'TODO_VERIFY/resources/v1/modeler';

describe('buildSearchRequest (R2026x search services)', () => {
  it('produces the exact Issue search GET for page 1, without a search text', () => {
    expect(buildSearchRequest('Issue', { page: 1 })).toEqual({
      method: 'GET',
      service: '3dspace',
      path: `${BASE}/dsiss/issue/search`,
      query: { $top: 100, $skip: 0 },
      purpose: 'Search Issue (page 1)',
    });
  });

  it('passes the search text as $searchStr, and pages with $top and $skip', () => {
    expect(buildSearchRequest('ChangeAction', { page: 3, pageSize: 50, searchText: '  bracket  ' })).toEqual({
      method: 'GET',
      service: '3dspace',
      path: `${BASE}/dslc/changeaction/search`,
      query: { $searchStr: 'bracket', $top: 50, $skip: 100 },
      purpose: 'Search Change Action (page 3)',
    });
  });

  it('uses the Engineering search for items', () => {
    expect(buildSearchRequest('Item', { page: 1, pageSize: 10 }).path).toBe(`${BASE}/dseng/dseng:EngItem/search`);
  });

  it.each([[{ page: 0 }], [{ page: 1.5 }], [{ page: 1, pageSize: 0 }], [{ page: 1, pageSize: 1001 }]])('rejects invalid paging %j', (opts) => {
    expect(() => buildSearchRequest('Issue', opts)).toThrow();
  });

  it('requires a known concept', () => {
    expect(() => buildSearchRequest('', { page: 1 })).toThrow(/concept/);
    expect(() => buildSearchRequest('Nope', { page: 1 })).toThrow(/unknown concept/);
  });
});

describe('buildReadRequest', () => {
  it('produces the exact read GET, without $fields when none are asked', () => {
    expect(buildReadRequest('Issue', 'ABC123')).toEqual({
      method: 'GET',
      service: '3dspace',
      path: `${BASE}/dsiss/issue/ABC123`,
      purpose: 'Read Issue ABC123',
    });
  });

  it('asks for relationship blocks with $fields (sorted, each once)', () => {
    expect(buildReadRequest('ChangeAction', 'C1', ['realizedChanges', 'proposedChanges', 'realizedChanges'])).toEqual({
      method: 'GET',
      service: '3dspace',
      path: `${BASE}/dslc/changeaction/C1`,
      query: { $fields: 'proposedChanges,realizedChanges' },
      purpose: 'Read Change Action C1 with proposedChanges, realizedChanges',
    });
  });

  it('reads items from the Engineering service', () => {
    expect(buildReadRequest('Item', 'I1').path).toBe(`${BASE}/dseng/dseng:EngItem/I1`);
  });
});

describe('fillPath', () => {
  it('URL-encodes every value so it stays one path segment', () => {
    expect(fillPath('x/{type}/{id}', { type: 'Change Action', id: 'a/b' })).toBe('x/Change%20Action/a%2Fb');
  });

  it('fails on missing or unknown parameters', () => {
    expect(() => fillPath('x/{id}', {})).toThrow(/missing/);
    expect(() => fillPath('x/{id}', { id: '1', extra: '2' })).toThrow(/unknown/);
  });
});
