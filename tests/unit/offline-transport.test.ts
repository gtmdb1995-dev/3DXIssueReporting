// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { buildReadRequest, buildSearchRequest } from '../../src/api/builders';
import { createGateway } from '../../src/api/gateway';
import { DataStore } from '../../src/api/transports/offline/store';
import { generateDataSet } from '../../src/api/transports/offline/synthetic/generate';
import type { MemberList, PlatformRef } from '../../src/api/types';

const AS_OF = '2026-12-01';
const gateway = createGateway({ asOf: AS_OF, seed: 1, transport: 'offline' });
const store = new DataStore(generateDataSet({ asOf: AS_OF, seed: 1 }));
const issues = store.list('Issue');

describe('offline transport: search, in the R2026x shapes', () => {
  it('Issue search returns references only: { issue: [ref] }', async () => {
    const res = await gateway.send(buildSearchRequest('Issue', { page: 1, pageSize: 5 }));
    expect(res.status).toBe(200);
    const body = res.body as { issue: PlatformRef[] };
    expect(Object.keys(body)).toEqual(['issue']);
    expect(body.issue).toHaveLength(5);
    expect(body.issue[0]).toEqual({ source: 'offline', type: 'Issue', identifier: issues[0]?.id, relativePath: `/issueRead/${issues[0]?.id}` });
  });

  it('Change Action search uses the key "changeAction"', async () => {
    const res = await gateway.send(buildSearchRequest('ChangeAction', { page: 1, pageSize: 1000 }));
    expect((res.body as { changeAction: PlatformRef[] }).changeAction).toHaveLength(120);
  });

  it('Engineering Item search returns the objects themselves: { totalItems, member }', async () => {
    const res = await gateway.send(buildSearchRequest('Item', { page: 1, pageSize: 3 }));
    const body = res.body as MemberList;
    expect(body.totalItems).toBe(3);
    expect(body.member[0]).toMatchObject({ id: expect.any(String), name: expect.any(String), revision: expect.any(String), state: expect.any(String) });
  });

  it('pages with $top and $skip', async () => {
    const all = (await gateway.send(buildSearchRequest('Issue', { page: 1, pageSize: 1000 }))).body as { issue: PlatformRef[] };
    const p2 = (await gateway.send(buildSearchRequest('Issue', { page: 2, pageSize: 40 }))).body as { issue: PlatformRef[] };
    expect(all.issue).toHaveLength(300);
    expect(p2.issue.map((r) => r.identifier)).toEqual(all.issue.slice(40, 80).map((r) => r.identifier));
  });

  it('$searchStr keeps objects whose name or title has every word', async () => {
    const res = await gateway.send(buildSearchRequest('Issue', { page: 1, pageSize: 1000, searchText: 'CRACK found' }));
    const expected = issues.filter((o) => String(o.attributes.title).toLowerCase().includes('crack found'));
    expect(expected.length).toBeGreaterThan(0);
    expect((res.body as { issue: PlatformRef[] }).issue.map((r) => r.identifier)).toEqual(expected.map((o) => o.id));
  });

  it('answers 400 { errorCode, errorMessage } for $top out of range', async () => {
    const res = await gateway.send({ ...buildSearchRequest('Issue', { page: 1 }), query: { $top: 5000 } });
    expect(res).toMatchObject({ status: 400, body: { errorCode: 'InvalidParameter', errorMessage: expect.stringMatching(/\$top/) } });
  });
});

describe('offline transport: read', () => {
  const issue = issues.find((o) => store.related(o.id, 'resolvedBy').length > 0 && o.attributes.closedDate !== null);
  if (!issue) throw new Error('fixture: no closed Issue with a CA');
  const ca = store.related(issue.id, 'resolvedBy')[0];
  if (!ca) throw new Error('fixture');

  it('reads an Issue as a flat object with platform field names and text values', async () => {
    const res = await gateway.send(buildReadRequest('Issue', issue.id));
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      id: issue.id,
      type: 'Issue',
      name: issue.attributes.name,
      state: issue.attributes.state,
      'Creation Date': `${String(issue.attributes.created)}T00:00:00Z`,
      'Actual End Date': `${String(issue.attributes.closedDate)}T00:00:00Z`,
    });
    expect(res.body).not.toHaveProperty('resolvedBy');
  });

  it('adds relationship blocks asked for with $fields', async () => {
    const res = await gateway.send(buildReadRequest('Issue', issue.id, ['resolvedBy', 'affectedItems']));
    const body = res.body as { resolvedBy: PlatformRef[]; affectedItems: { elements: PlatformRef[] }[] };
    expect(body.resolvedBy.map((r) => r.identifier)).toContain(ca.id);
    expect(body.affectedItems[0]?.elements.map((r) => r.identifier)).toEqual(store.related(issue.id, 'reportedAgainst').map((o) => o.id));
  });

  it('writes Change Action items under proposedChanges[].where', async () => {
    const res = await gateway.send(buildReadRequest('ChangeAction', ca.id, ['proposedChanges']));
    const body = res.body as { proposedChanges: { where: PlatformRef }[] };
    expect(body.proposedChanges.map((p) => p.where.identifier)).toEqual(store.related(ca.id, 'affectedItem').map((o) => o.id));
  });

  it('wraps an Engineering Item in { totalItems, member }', async () => {
    const item = store.list('Item')[0];
    if (!item) throw new Error('fixture');
    const res = await gateway.send(buildReadRequest('Item', item.id));
    expect(res.body).toEqual({ totalItems: 1, member: [expect.objectContaining({ id: item.id, name: item.attributes.name })] });
  });

  it('answers 404 for an unknown id or a wrong type', async () => {
    expect(await gateway.send(buildReadRequest('Issue', 'ABCDEF'))).toMatchObject({ status: 404, body: { errorCode: 'NotFound' } });
    expect((await gateway.send(buildReadRequest('ChangeAction', issue.id))).status).toBe(404);
  });

  it('answers 501 "not supported offline" for an endpoint it does not know', async () => {
    const { ReadOnlyGateway, endpointConfig } = await import('../../src/api/gateway');
    const { createOfflineTransport } = await import('../../src/api/transports/offline');
    const extra = { ...endpointConfig, endpoints: { ...endpointConfig.endpoints, other: { service: '3dspace', method: 'GET' as const, path: 'TODO_VERIFY/other' } } };
    const gw = new ReadOnlyGateway({ config: extra, transport: createOfflineTransport({ asOf: AS_OF }) });
    const res = await gw.send({ method: 'GET', service: '3dspace', path: 'TODO_VERIFY/other', purpose: 'probe' });
    expect(res).toMatchObject({ status: 501, body: { errorMessage: expect.stringMatching(/not supported offline/) } });
    expect(gw.log.all()[0]?.outcome).toBe('error');
  });

  it('createGateway never builds the live transport', () => {
    expect(() => createGateway({ asOf: AS_OF, transport: 'wafdata' })).toThrow(/createLiveGateway/);
  });
});
