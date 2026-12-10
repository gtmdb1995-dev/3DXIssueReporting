// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { createGateway } from '../../src/api/gateway';
import { DataStore } from '../../src/api/transports/offline/store';
import { generateDataSet } from '../../src/api/transports/offline/synthetic/generate';
import { ApiError, followViaIndex, loadSchema, relationshipsOf, runSearch } from '../../src/engine';

const AS_OF = '2026-12-01';
const store = new DataStore(generateDataSet({ asOf: AS_OF, seed: 1 }));
const fresh = () => createGateway({ asOf: AS_OF, seed: 1, transport: 'offline' });

describe('runSearch', () => {
  it('loads every page and returns exactly the matching rows', async () => {
    const gw = fresh();
    const result = await runSearch(gw, { concept: 'Issue', select: ['state'], filter: { attribute: 'state', op: 'neq', value: 'Closed' } }, { pageSize: 25 });
    const expected = store.list('Issue').filter((o) => o.attributes.state !== 'Closed');
    expect(result.total).toBe(expected.length);
    expect(result.rows.map((r) => r.id)).toEqual(expected.map((o) => o.id));
    expect(result.pages).toBe(Math.ceil(expected.length / 25));
    expect(result.truncated).toBe(false);
    expect(gw.log.all()).toHaveLength(result.pages);
    expect(gw.log.all().every((e) => e.method === 'POST' && e.endpoint === 'search' && e.outcome === 'ok')).toBe(true);
  });

  it('stops at the row cap and says so', async () => {
    const gw = fresh();
    const result = await runSearch(gw, { concept: 'Issue', select: ['name'] }, { pageSize: 40, maxRows: 90 });
    expect(result.rows).toHaveLength(90);
    expect(result.total).toBe(300);
    expect(result.truncated).toBe(true);
    expect(result.pages).toBe(3);
  });

  it('makes one call when everything fits on a page', async () => {
    const gw = fresh();
    const result = await runSearch(gw, { concept: 'ChangeAction', select: ['name'] }, { pageSize: 1000 });
    expect(result.rows).toHaveLength(120);
    expect(result.pages).toBe(1);
  });

  it('turns an error response into an ApiError', async () => {
    await expect(runSearch(fresh(), { concept: 'Nope', select: [] })).rejects.toBeInstanceOf(ApiError);
  });
});

describe('schema and relationships', () => {
  it('lists relationships of a concept in both directions', async () => {
    const schema = await loadSchema(fresh());
    const views = relationshipsOf(schema, 'ChangeAction').map((v) => `${v.relationship.name}:${v.direction}:${v.target}`);
    expect(views).toEqual(['resolvedBy:in:Issue', 'affectedItem:out:Item', 'realizedItem:out:Item']);
  });

  it('followViaIndex follows a relationship for many objects with one search per batch', async () => {
    const gw = fresh();
    const schema = await loadSchema(gw);
    const cas = store.list('ChangeAction');
    const found = await followViaIndex(gw, schema, cas.map((o) => o.id), 'affectedItem', 'out', ['name'], { batchSize: 50 });
    for (const ca of cas) {
      expect((found.get(ca.id) ?? []).map((i) => i.id).sort(), ca.id).toEqual(store.related(ca.id, 'affectedItem').map((o) => o.id).sort());
    }
    // One search per batch of 50 (a batch with over 100 linked objects takes a second page).
    const batches = new Set(gw.log.all().filter((e) => e.method === 'POST').map((e) => JSON.stringify((e.body as { linkedTo: unknown }).linkedTo)));
    expect(batches.size).toBe(Math.ceil(cas.length / 50));
    expect(gw.log.all().filter((e) => e.method === 'GET' && !e.path.endsWith('/types'))).toEqual([]);
  });

  it('followViaIndex works in the reverse direction', async () => {
    const gw = fresh();
    const schema = await loadSchema(gw);
    const ca = store.list('ChangeAction').find((o) => store.related(o.id, 'resolvedBy', 'in').length > 0);
    if (!ca) throw new Error('fixture');
    const found = await followViaIndex(gw, schema, [ca.id], 'resolvedBy', 'in', ['name']);
    expect((found.get(ca.id) ?? []).map((i) => i.id).sort()).toEqual(store.related(ca.id, 'resolvedBy', 'in').map((o) => o.id).sort());
  });
});
