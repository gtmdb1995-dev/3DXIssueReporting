// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { buildExpandRequests, buildObjectRequest, buildSchemaRequests, buildSearchRequests, fillPath } from '../../src/api/builders';

describe('buildSchemaRequests', () => {
  it('produces exactly one GET to the typeInfo template', () => {
    expect(buildSchemaRequests()).toEqual([
      { method: 'GET', service: '3dspace', path: 'TODO_VERIFY/types', purpose: 'Load concepts and attributes' },
    ]);
  });
});

describe('buildSearchRequests', () => {
  it('produces the exact search POST for page 1', () => {
    expect(buildSearchRequests({ concept: 'Issue', select: ['name', 'state'] }, { page: 1 })).toEqual([
      {
        method: 'POST',
        service: '3dsearch',
        path: 'TODO_VERIFY/search',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: { type: 'Issue', select: ['name', 'state'], top: 100, skip: 0 },
        purpose: 'Search Issue (page 1)',
      },
    ]);
  });

  it('includes filter, sort and paging', () => {
    const where = {
      combine: 'and' as const,
      items: [
        { attribute: 'state', op: 'eq' as const, value: 'Active' },
        { attribute: 'dueDate', op: 'lt' as const, value: '2026-12-01' },
      ],
    };
    const [req] = buildSearchRequests(
      { concept: 'ChangeAction', select: ['name'], filter: where, orderBy: { attribute: 'created', direction: 'desc' } },
      { page: 3, pageSize: 50 },
    );
    expect(req?.body).toEqual({
      type: 'ChangeAction',
      select: ['name'],
      where,
      orderBy: { attribute: 'created', direction: 'desc' },
      top: 50,
      skip: 100,
    });
    expect(req?.purpose).toBe('Search ChangeAction (page 3)');
  });

  it.each([
    [{ page: 0 }],
    [{ page: 1.5 }],
    [{ page: 1, pageSize: 0 }],
    [{ page: 1, pageSize: 1001 }],
  ])('rejects invalid paging %j', (opts) => {
    expect(() => buildSearchRequests({ concept: 'Issue', select: [] }, opts)).toThrow();
  });

  it('requires a concept', () => {
    expect(() => buildSearchRequests({ concept: '', select: [] }, { page: 1 })).toThrow(/concept/);
  });
});

describe('buildObjectRequest', () => {
  it('produces the exact object GET', () => {
    expect(buildObjectRequest('Issue', 'ABC123', ['name', 'title'])).toEqual({
      method: 'GET',
      service: '3dspace',
      path: 'TODO_VERIFY/Issue/ABC123',
      query: { select: 'name,title' },
      purpose: 'Read Issue ABC123',
    });
  });

  it('omits the query when no fields are selected', () => {
    expect(buildObjectRequest('Issue', 'ABC', [])).not.toHaveProperty('query');
  });
});

describe('buildExpandRequests', () => {
  it('produces one exact GET per id', () => {
    expect(buildExpandRequests('Issue', ['A1', 'B2'], 'resolvedBy', { select: ['name'] })).toEqual([
      {
        method: 'GET',
        service: '3dspace',
        path: 'TODO_VERIFY/Issue/A1/resolvedBy',
        query: { direction: 'out', top: 1000, select: 'name' },
        purpose: 'Expand Issue A1 via resolvedBy (out)',
      },
      {
        method: 'GET',
        service: '3dspace',
        path: 'TODO_VERIFY/Issue/B2/resolvedBy',
        query: { direction: 'out', top: 1000, select: 'name' },
        purpose: 'Expand Issue B2 via resolvedBy (out)',
      },
    ]);
  });

  it('supports the reverse direction', () => {
    const [req] = buildExpandRequests('ChangeAction', ['C1'], 'resolvedBy', { direction: 'in', top: 20 });
    expect(req).toEqual({
      method: 'GET',
      service: '3dspace',
      path: 'TODO_VERIFY/ChangeAction/C1/resolvedBy',
      query: { direction: 'in', top: 20 },
      purpose: 'Expand ChangeAction C1 via resolvedBy (in)',
    });
  });

  it('rejects an out-of-range top', () => {
    expect(() => buildExpandRequests('Issue', ['A'], 'resolvedBy', { top: 0 })).toThrow();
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
