// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { buildExpandRequests, buildObjectRequest, buildSchemaRequests, buildSearchRequests } from '../../src/api/builders';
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
    expect(body.concepts.map((c) => c.name)).toEqual(['Issue', 'ChangeAction', 'Item']);
    expect(body.relationships.map((r) => r.name)).toEqual(['reportedAgainst', 'resolvedBy', 'affectedItem', 'realizedItem']);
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

describe('offline transport: object and expand', () => {
  const issue = issues.find((o) => store.related(o.id, 'resolvedBy').length > 0);
  if (!issue) throw new Error('fixture: no Issue with a CA');
  const ca = store.related(issue.id, 'resolvedBy')[0];
  if (!ca) throw new Error('fixture');

  it('reads one object', async () => {
    const res = await gateway.send(buildObjectRequest('Issue', issue.id, ['name']));
    expect(res).toMatchObject({ status: 200, body: { item: { id: issue.id, type: 'Issue', attributes: { name: issue.attributes.name } } } });
  });

  it('answers 404 for an unknown id or a wrong type', async () => {
    expect((await gateway.send(buildObjectRequest('Issue', 'ABCDEF', []))).status).toBe(404);
    expect((await gateway.send(buildObjectRequest('ChangeAction', issue.id, []))).status).toBe(404);
  });

  it('expands Issue → Change Action (out)', async () => {
    const res = await gateway.send(one(buildExpandRequests('Issue', [issue.id], 'resolvedBy', { select: ['name'] })));
    expect(res.status).toBe(200);
    expect((res.body as { items: { id: string }[] }).items.map((i) => i.id)).toContain(ca.id);
  });

  it('expands Change Action → its Issues (in)', async () => {
    const res = await gateway.send(one(buildExpandRequests('ChangeAction', [ca.id], 'resolvedBy', { direction: 'in' })));
    expect((res.body as { items: { id: string; type: string }[] }).items).toContainEqual(expect.objectContaining({ id: issue.id, type: 'Issue' }));
  });

  it('answers 400 when the relationship cannot be followed that way', async () => {
    const res = await gateway.send(one(buildExpandRequests('ChangeAction', [ca.id], 'resolvedBy', { direction: 'out' })));
    expect(res.status).toBe(400);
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

  it('the live transport is refused until M6', async () => {
    const live = createGateway({ asOf: AS_OF, transport: 'wafdata' });
    await expect(live.send(one(buildSchemaRequests()))).rejects.toThrow(/not enabled/);
  });
});
