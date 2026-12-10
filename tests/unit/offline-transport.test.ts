// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { buildClassificationRequest, buildSchemaRequests, buildSearchRequests } from '../../src/api/builders';
import { createGateway } from '../../src/api/gateway';
import { DataStore } from '../../src/api/transports/offline/store';
import { generateDataSet } from '../../src/api/transports/offline/synthetic/generate';
import type { ApiRequest, FilterNode, SearchResponse } from '../../src/api/types';

const AS_OF = '2026-12-01';
const gateway = createGateway({ asOf: AS_OF, seed: 1, transport: 'offline' });
const store = new DataStore(generateDataSet({ asOf: AS_OF, seed: 1 }));
const issues = store.list('Issue');

const one = (reqs: ApiRequest[]) => reqs[0] as ApiRequest;
async function search(filter?: FilterNode, extra: Partial<{ select: string[]; page: number; pageSize: number }> = {}) {
  const res = await gateway.send(
    one(buildSearchRequests({ concept: 'Issue', select: extra.select ?? ['name', 'state'], ...(filter ? { filter } : {}) }, { page: extra.page ?? 1, pageSize: extra.pageSize ?? 1000 })),
  );
  expect(res.status).toBe(200);
  return res.body as SearchResponse;
}
const count = (pred: (a: Record<string, unknown>) => boolean) => issues.filter((o) => pred(o.attributes)).length;

describe('offline transport: schema', () => {
  it('answers the schema request with concepts and relationships', async () => {
    const res = await gateway.send(one(buildSchemaRequests()));
    expect(res.status).toBe(200);
    const body = res.body as { concepts: { name: string }[]; relationships: { name: string }[] };
    expect(body.concepts.map((c) => c.name)).toEqual(['Issue', 'ChangeAction', 'Item', 'LogicalSystem', 'LogicalPart', 'DesignSpace', 'PhysicalVolume', 'PhysicalPart', 'CatalogPart']);
    expect(body.relationships.map((r) => r.name)).toEqual([
      'inSystem',
      'spaceAssignment',
      'intendedPart',
      'implementRelation',
      'inVolume',
      'volumeSpace',
      'reportedAgainst',
      'resolvedBy',
      'affectedItem',
      'realizedItem',
    ]);
  });
});

describe('offline transport: search', () => {
  it('returns all objects of the type, with only the selected attributes', async () => {
    const body = await search(undefined, { select: ['name'] });
    expect(body.total).toBe(300);
    expect(body.items[0]).toEqual({ id: expect.any(String), type: 'Issue', attributes: { name: expect.any(String) } });
  });

  it.each<[string, FilterNode, (a: Record<string, unknown>) => boolean]>([
    ['eq', { attribute: 'state', op: 'eq', value: 'Active' }, (a) => a.state === 'Active'],
    ['neq', { attribute: 'state', op: 'neq', value: 'Closed' }, (a) => a.state !== 'Closed'],
    ['in', { attribute: 'priority', op: 'in', value: ['High', 'Urgent'] }, (a) => a.priority === 'High' || a.priority === 'Urgent'],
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
      { combine: 'or', items: [{ attribute: 'state', op: 'eq', value: 'Draft' }, { attribute: 'priority', op: 'eq', value: 'Urgent' }] },
      (a) => a.state === 'Draft' || a.priority === 'Urgent',
    ],
  ])('filter %s returns exactly the matching rows', async (_l, filter, pred) => {
    const body = await search(filter);
    expect(body.total).toBe(count(pred));
    expect(body.total).toBeGreaterThan(0);
  });

  it('pages with top and skip', async () => {
    const all = await search(undefined, { pageSize: 1000 });
    const p2 = await search(undefined, { page: 2, pageSize: 40 });
    expect(p2).toMatchObject({ total: 300, skip: 40, top: 40 });
    expect(p2.items.map((i) => i.id)).toEqual(all.items.slice(40, 80).map((i) => i.id));
  });

  it('sorts, with empty values last', async () => {
    const res = await gateway.send(
      one(buildSearchRequests({ concept: 'Issue', select: ['closedDate'], orderBy: { attribute: 'closedDate', direction: 'desc' } }, { page: 1, pageSize: 1000 })),
    );
    const dates = (res.body as SearchResponse).items.map((i) => i.attributes.closedDate);
    const filled = dates.filter((d) => d !== null) as string[];
    expect(filled).toEqual([...filled].sort().reverse());
    expect(dates.slice(filled.length).every((d) => d === null)).toBe(true);
  });

  it.each([
    ['unknown type', { concept: 'Nope', select: [] }],
    ['unknown attribute', { concept: 'Issue', select: ['nope'] }],
    ['unknown filter attribute', { concept: 'Issue', select: [], filter: { attribute: 'nope', op: 'eq', value: 1 } }],
    ['missing value', { concept: 'Issue', select: [], filter: { attribute: 'state', op: 'eq' } }],
    ['bad "in" value', { concept: 'Issue', select: [], filter: { attribute: 'state', op: 'in', value: 'Active' } }],
  ] as const)('answers 400 for %s', async (_l, spec) => {
    const res = await gateway.send(one(buildSearchRequests(spec as never, { page: 1 })));
    expect(res.status).toBe(400);
    expect(res.body).toHaveProperty('error');
  });
});

describe('offline transport: the search index, relations and classifications', () => {
  const issue = issues.find((o) => store.related(o.id, 'resolvedBy').length > 0);
  if (!issue) throw new Error('fixture: no Issue with a CA');
  const ca = store.related(issue.id, 'resolvedBy')[0];
  if (!ca) throw new Error('fixture');
  const linked = (concept: string, relationship: string, direction: 'out' | 'in', ids: string[], select = ['name']) =>
    gateway.send(one(buildSearchRequests({ concept, select }, { page: 1, pageSize: 1000, linkedTo: { relationship, direction, ids } })));

  it('refuses to search, filter or sort on an attribute that is not indexed', async () => {
    for (const r of [
      buildSearchRequests({ concept: 'Issue', select: ['description'] }, { page: 1 }),
      buildSearchRequests({ concept: 'Issue', select: ['name'], filter: { attribute: 'defectCode', op: 'eq', value: 'DIM' } }, { page: 1 }),
      buildSearchRequests({ concept: 'Item', select: ['name'], orderBy: { attribute: 'coating', direction: 'asc' } }, { page: 1 }),
    ]) {
      const res = await gateway.send(one(r));
      expect(res.status).toBe(400);
      expect(JSON.stringify(res.body)).toMatch(/not indexed/);
    }
  });

  it('returns only indexed attributes when no attributes are named, an indexed classification attribute included', async () => {
    const res = await gateway.send(one(buildSearchRequests({ concept: 'Item', select: [] }, { page: 1, pageSize: 1000 })));
    const keys = Object.keys((res.body as SearchResponse).items[0]?.attributes ?? {});
    expect(keys).toContain('materialGrade');
    expect(keys).not.toContain('coating');
    expect(keys).not.toContain('yieldStrength');
  });

  it('finds objects linked to a batch of ids (out) and says which id each belongs to', async () => {
    const ids = issues.slice(0, 100).map((o) => o.id);
    const res = await linked('ChangeAction', 'resolvedBy', 'out', ids);
    expect(res.status).toBe(200);
    const body = res.body as SearchResponse;
    const expected = new Map<string, string[]>();
    for (const id of ids) for (const o of store.related(id, 'resolvedBy')) expected.set(o.id, [...(expected.get(o.id) ?? []), id]);
    expect(body.total).toBe(expected.size);
    for (const item of body.items) expect(item.linkedFrom).toEqual(expected.get(item.id));
  });

  it('finds linked objects in the reverse direction (in)', async () => {
    const res = await linked('Issue', 'resolvedBy', 'in', [ca.id]);
    expect((res.body as SearchResponse).items).toContainEqual(expect.objectContaining({ id: issue.id, type: 'Issue', linkedFrom: [ca.id] }));
  });

  it('answers 400 when the relationship does not lead to the searched type', async () => {
    expect((await linked('Item', 'resolvedBy', 'out', [issue.id])).status).toBe(400);
    expect((await linked('ChangeAction', 'nope', 'out', [issue.id])).status).toBe(400);
  });

  it('reads classification attributes of one object, also those that are not indexed', async () => {
    const part = store.list('Item').find((o) => o.attributes.coating !== undefined);
    const doc = store.list('Item').find((o) => o.attributes.itemType === 'Document');
    if (!part || !doc) throw new Error('fixture');
    const res = await gateway.send(buildClassificationRequest('Item', part.id, ['coating', 'yieldStrength']));
    expect(res).toEqual(
      expect.objectContaining({ status: 200, body: { id: part.id, classes: ['Material'], attributes: { coating: part.attributes.coating, yieldStrength: part.attributes.yieldStrength } } }),
    );
    const none = await gateway.send(buildClassificationRequest('Item', doc.id, ['coating']));
    expect(none.body).toEqual({ id: doc.id, classes: [], attributes: { coating: null } });
  });

  it('refuses a classification read of an attribute that is not a classification attribute, or of an unknown object', async () => {
    expect((await gateway.send(buildClassificationRequest('Issue', issue.id, ['description']))).status).toBe(400);
    expect((await gateway.send(buildClassificationRequest('Issue', 'ABCDEF', ['defectCode']))).status).toBe(404);
  });

  it('answers 501 "not supported offline" for an endpoint it does not know', async () => {
    const { ReadOnlyGateway, endpointConfig } = await import('../../src/api/gateway');
    const { createOfflineTransport } = await import('../../src/api/transports/offline');
    const extra = { ...endpointConfig, endpoints: { ...endpointConfig.endpoints, other: { service: '3dspace', method: 'GET' as const, path: 'TODO_VERIFY/other' } } };
    const gw = new ReadOnlyGateway({ config: extra, transport: createOfflineTransport({ asOf: AS_OF }) });
    const res = await gw.send({ method: 'GET', service: '3dspace', path: 'TODO_VERIFY/other', purpose: 'probe' });
    expect(res).toMatchObject({ status: 501, body: { error: expect.stringMatching(/not supported offline/) } });
    expect(gw.log.all()[0]?.outcome).toBe('error');
  });

  it('createGateway never builds the live transport', () => {
    expect(() => createGateway({ asOf: AS_OF, transport: 'wafdata' })).toThrow(/createLiveGateway/);
  });
});
