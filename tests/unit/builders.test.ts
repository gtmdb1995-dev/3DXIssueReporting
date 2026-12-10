// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { buildClassificationRequest, buildSchemaRequests, buildSearchRequests, fillPath } from '../../src/api/builders';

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

describe('buildSearchRequests with linkedTo (relations through the index)', () => {
  it('produces the exact search for objects linked to a batch of ids', () => {
    expect(buildSearchRequests({ concept: 'ChangeAction', select: ['name'] }, { page: 2, pageSize: 50, linkedTo: { relationship: 'resolvedBy', direction: 'out', ids: ['A1', 'B2'] } })).toEqual([
      {
        method: 'POST',
        service: '3dsearch',
        path: 'TODO_VERIFY/search',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: { type: 'ChangeAction', select: ['name'], linkedTo: { relationship: 'resolvedBy', direction: 'out', ids: ['A1', 'B2'] }, top: 50, skip: 50 },
        purpose: 'Search ChangeAction linked to 2 objects via resolvedBy (out) (page 2)',
      },
    ]);
  });

  it.each([
    { relationship: '', direction: 'out' as const, ids: ['A'] },
    { relationship: 'resolvedBy', direction: 'up' as never, ids: ['A'] },
    { relationship: 'resolvedBy', direction: 'in' as const, ids: [] },
    { relationship: 'resolvedBy', direction: 'in' as const, ids: Array.from({ length: 201 }, (_, i) => `id${i}`) },
  ])('rejects an invalid linkedTo %#', (linkedTo) => {
    expect(() => buildSearchRequests({ concept: 'Issue', select: [] }, { page: 1, linkedTo })).toThrow();
  });
});

describe('buildClassificationRequest', () => {
  it('produces the exact classification GET, attributes sorted', () => {
    expect(buildClassificationRequest('Item', 'ABC123', ['yieldStrength', 'coating'])).toEqual({
      method: 'GET',
      service: '3dspace',
      path: 'TODO_VERIFY/Item/ABC123/classification',
      query: { select: 'coating,yieldStrength' },
      purpose: 'Read classification of Item ABC123',
    });
  });

  it('needs at least one attribute', () => {
    expect(() => buildClassificationRequest('Item', 'ABC', [])).toThrow();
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
