// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { createGateway, ReadOnlyGateway, endpointConfig } from '../../src/api/gateway';
import { createOfflineTransport } from '../../src/api/transports/offline';
import { DataStore } from '../../src/api/transports/offline/store';
import { generateDataSet } from '../../src/api/transports/offline/synthetic/generate';
import type { ApprovedRequest, FilterNode } from '../../src/api/types';
import { ApiError, expandOne, loadSchema, PlatformReader, QueryError, relationshipsOf, runSearch } from '../../src/engine';

const AS_OF = '2026-12-01';
const store = new DataStore(generateDataSet({ asOf: AS_OF, seed: 1 }));
const issues = store.list('Issue');
const fresh = () => createGateway({ asOf: AS_OF, seed: 1, transport: 'offline' });
const endpoints = (gw: ReturnType<typeof fresh>) => gw.log.all().map((e) => e.endpoint);

describe('runSearch: search, read each object, then filter and sort here', () => {
  it('pages the search, reads every object once, and returns them in search order', async () => {
    const gw = fresh();
    const result = await runSearch(gw, { concept: 'Issue', select: ['state'] }, { pageSize: 100 });
    expect(result.rows.map((r) => r.id)).toEqual(issues.map((o) => o.id));
    expect(result).toMatchObject({ total: 300, loaded: 300, pages: 4, truncated: false });
    expect(endpoints(gw).filter((e) => e === 'issueSearch')).toHaveLength(4);
    expect(endpoints(gw).filter((e) => e === 'issueRead')).toHaveLength(300);
    expect(gw.log.all().every((e) => e.method === 'GET' && e.outcome === 'ok')).toBe(true);
  });

  it.each<[string, FilterNode, (a: Record<string, unknown>) => boolean]>([
    ['eq', { attribute: 'state', op: 'eq', value: 'Active' }, (a) => a.state === 'Active'],
    ['neq', { attribute: 'state', op: 'neq', value: 'Closed' }, (a) => a.state !== 'Closed'],
    ['in', { attribute: 'priority', op: 'in', value: ['High', 'Low'] }, (a) => a.priority === 'High' || a.priority === 'Low'],
    ['contains (case-insensitive)', { attribute: 'title', op: 'contains', value: 'CRACK' }, (a) => String(a.title).toLowerCase().includes('crack')],
    ['gt date', { attribute: 'created', op: 'gt', value: '2026-06-01' }, (a) => String(a.created) > '2026-06-01'],
    ['lte date', { attribute: 'created', op: 'lte', value: '2026-06-01' }, (a) => String(a.created) <= '2026-06-01'],
    ['isEmpty', { attribute: 'closedDate', op: 'isEmpty' }, (a) => a.closedDate === null],
    ['notEmpty', { attribute: 'closedDate', op: 'notEmpty' }, (a) => a.closedDate !== null],
    [
      'and group (overdue)',
      { combine: 'and', items: [{ attribute: 'closedDate', op: 'isEmpty' }, { attribute: 'dueDate', op: 'lt', value: AS_OF }] },
      (a) => a.closedDate === null && String(a.dueDate) < AS_OF,
    ],
    [
      'or group',
      { combine: 'or', items: [{ attribute: 'state', op: 'eq', value: 'Create' }, { attribute: 'priority', op: 'eq', value: 'High' }] },
      (a) => a.state === 'Create' || a.priority === 'High',
    ],
  ])('filter %s keeps exactly the matching rows', async (_l, filter, pred) => {
    const result = await runSearch(fresh(), { concept: 'Issue', select: ['name'], filter }, { pageSize: 1000 });
    const expected = issues.filter((o) => pred(o.attributes));
    expect(expected.length).toBeGreaterThan(0);
    expect(result.rows.map((r) => r.id)).toEqual(expected.map((o) => o.id));
    expect(result.total).toBe(expected.length);
    expect(result.loaded).toBe(300);
  });

  it('returns only the selected attributes', async () => {
    const result = await runSearch(fresh(), { concept: 'Issue', select: ['name'] }, { maxRows: 1 });
    expect(result.rows[0]).toEqual({ id: issues[0]?.id, type: 'Issue', attributes: { name: issues[0]?.attributes.name } });
  });

  it('sorts, with empty values last', async () => {
    const result = await runSearch(fresh(), { concept: 'Issue', select: ['closedDate'], orderBy: { attribute: 'closedDate', direction: 'desc' } }, { pageSize: 1000 });
    const dates = result.rows.map((i) => i.attributes.closedDate);
    const filled = dates.filter((d) => d !== null) as string[];
    expect(filled).toEqual([...filled].sort().reverse());
    expect(dates.slice(filled.length).every((d) => d === null)).toBe(true);
  });

  it('passes the search text to the platform', async () => {
    const gw = fresh();
    await runSearch(gw, { concept: 'Issue', select: [], searchText: 'crack' }, { pageSize: 1000 });
    expect(gw.log.all()[0]?.query).toEqual({ $searchStr: 'crack', $top: 1000, $skip: 0 });
  });

  it('stops at the row cap and says so', async () => {
    const gw = fresh();
    const result = await runSearch(gw, { concept: 'Issue', select: ['name'] }, { pageSize: 40, maxRows: 90 });
    expect(result.rows).toHaveLength(90);
    expect(result.truncated).toBe(true);
    expect(result.pages).toBe(3);
    expect(endpoints(gw).filter((e) => e === 'issueRead')).toHaveLength(90);
  });

  it('Items come with the search: no read per object', async () => {
    const gw = fresh();
    const result = await runSearch(gw, { concept: 'Item', select: ['name', 'revision'] }, { pageSize: 1000 });
    expect(result.rows.length).toBe(store.list('Item').length);
    expect(endpoints(gw).every((e) => e === 'engItemSearch')).toBe(true);
  });

  it.each([
    ['unknown concept', { concept: 'Nope', select: [] }],
    ['unknown attribute', { concept: 'Issue', select: ['nope'] }],
    ['unknown filter attribute', { concept: 'Issue', select: [], filter: { attribute: 'nope', op: 'eq', value: 1 } }],
    ['missing value', { concept: 'Issue', select: [], filter: { attribute: 'state', op: 'eq' } }],
    ['bad "in" value', { concept: 'Issue', select: [], filter: { attribute: 'state', op: 'in', value: 'Active' } }],
  ] as const)('refuses %s before any call', async (_l, spec) => {
    const gw = fresh();
    await expect(runSearch(gw, spec as never)).rejects.toBeInstanceOf(QueryError);
    expect(gw.log.all()).toHaveLength(0);
  });

  it('turns an error response into an ApiError with the 3DSpace message', async () => {
    const failing = new ReadOnlyGateway({
      config: endpointConfig,
      transport: { name: 'failing', send: async () => ({ status: 401, body: { errorCode: 'NoLicense', errorMessage: 'missing licence' } }) },
    });
    const err = await runSearch(failing, { concept: 'Issue', select: [] }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ status: 401, message: 'NoLicense: missing licence' });
  });
});

describe('PlatformReader', () => {
  it('reads each object once, also when asked again with fewer $fields', async () => {
    const gw = fresh();
    const reader = new PlatformReader(gw);
    const id = issues[0]?.id as string;
    await reader.read('Issue', id, ['resolvedBy']);
    await reader.read('Issue', id);
    await reader.read('Issue', id, ['resolvedBy']);
    expect(gw.log.all()).toHaveLength(1);
    // Asking for a new block reads again, with the old block kept.
    await reader.read('Issue', id, ['affectedItems']);
    expect(gw.log.all().at(-1)?.query).toEqual({ $fields: 'affectedItems,resolvedBy' });
  });

  it('never has more calls in flight than its limit', async () => {
    let active = 0;
    let peak = 0;
    const offline = createOfflineTransport({ asOf: AS_OF, seed: 1 });
    const gw = new ReadOnlyGateway({
      config: endpointConfig,
      transport: {
        name: 'slow',
        async send(req: ApprovedRequest) {
          active += 1;
          peak = Math.max(peak, active);
          await new Promise((r) => setTimeout(r, 1));
          active -= 1;
          return offline.send(req);
        },
      },
    });
    const reader = new PlatformReader(gw, { concurrency: 3 });
    await Promise.all([reader.search('Issue', { maxRows: 30 }), reader.search('ChangeAction', { maxRows: 30 })]);
    expect(peak).toBe(3);
  });
});

describe('schema and relationships', () => {
  it('the schema is the platform model, without a call', async () => {
    const schema = await loadSchema();
    expect(schema.concepts.map((c) => c.name)).toEqual(['Issue', 'ChangeAction', 'Item', 'Context']);
    expect(schema.relationships.map((r) => r.name)).toEqual(['reportedAgainst', 'resolvedBy', 'affectedItem', 'realizedItem', 'issueContext', 'changeContext']);
  });

  it('lists relationships of a concept in both directions', async () => {
    const views = relationshipsOf(await loadSchema(), 'ChangeAction').map((v) => `${v.relationship.name}:${v.direction}:${v.target}`);
    expect(views).toEqual(['resolvedBy:in:Issue', 'affectedItem:out:Item', 'realizedItem:out:Item', 'changeContext:out:Context']);
  });

  it('expandOne "out": one read with $fields, then the targets', async () => {
    const ca = store.list('ChangeAction').find((o) => store.related(o.id, 'affectedItem').length > 1);
    if (!ca) throw new Error('fixture');
    const gw = fresh();
    const items = await expandOne(gw, 'ChangeAction', ca.id, 'affectedItem', 'out', ['name']);
    expect(items.map((i) => i.id).sort()).toEqual(store.related(ca.id, 'affectedItem').map((o) => o.id).sort());
    expect(items[0]?.attributes).toEqual({ name: expect.any(String) });
    expect(gw.log.all()[0]).toMatchObject({ endpoint: 'changeActionRead', query: { $fields: 'proposedChanges' } });
  });

  it('expandOne "in": Change Action → the Issues it resolves', async () => {
    const issue = issues.find((o) => store.related(o.id, 'resolvedBy').length > 0);
    const ca = issue && store.related(issue.id, 'resolvedBy')[0];
    if (!issue || !ca) throw new Error('fixture');
    const found = await expandOne(fresh(), 'ChangeAction', ca.id, 'resolvedBy', 'in');
    expect(found.map((o) => o.id)).toEqual(store.related(ca.id, 'resolvedBy', 'in').map((o) => o.id));
    expect(found.map((o) => o.id)).toContain(issue.id);
  });

  it('refuses a relationship that does not start at the concept', async () => {
    await expect(expandOne(fresh(), 'ChangeAction', 'X', 'resolvedBy', 'out')).rejects.toBeInstanceOf(QueryError);
  });
});
