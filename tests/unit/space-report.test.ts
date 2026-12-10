// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { createGateway } from '../../src/api/gateway';
import { DataStore } from '../../src/api/transports/offline/store';
import { generateDataSet } from '../../src/api/transports/offline/synthetic/generate';
import type { SchemaResponse } from '../../src/api/types';
import { dragContent, loadSchema, runSpaceReport, spaceMatrix, spaceModelProblems, SPACE_STATUSES, type SpaceStatus } from '../../src/engine';

const TODAY = '2026-12-01';
const store = new DataStore(generateDataSet({ asOf: TODAY, seed: 1 }));
const fresh = () => createGateway({ asOf: TODAY, seed: 1, transport: 'offline' });
const schema = await loadSchema(fresh());

/** The expected status, worked out from the store directly (not through the engine). */
function expected(id: string): SpaceStatus {
  const space = store.related(id, 'spaceAssignment')[0];
  if (!space) return 'noIntendedSpace';
  const impl = store.related(id, 'implementRelation')[0];
  if (impl) {
    const volume = store.related(impl.id, 'inVolume')[0];
    const actual = volume ? store.related(volume.id, 'volumeSpace')[0] : undefined;
    if (!actual) return 'noVolume';
    return actual.id === space.id ? 'placed' : 'wrongSpace';
  }
  const name = store.get(id)?.attributes.name;
  return store.list('PhysicalPart').some((p) => p.attributes.name === name) ? 'implementMissing' : 'notPlaced';
}

describe('space report', () => {
  it('gives every logical part the status the logical and physical structures say', async () => {
    const report = await runSpaceReport(fresh(), schema);
    const logical = store.list('LogicalPart');
    expect(report.rows).toHaveLength(logical.length);
    expect(report.truncated).toBe(false);
    for (const row of report.rows) expect(row.status, row.part.name).toBe(expected(row.part.id));
    // The synthetic data has every status, so each is really tested.
    for (const s of SPACE_STATUSES) expect(report.rows.some((r) => r.status === s), s).toBe(true);
  });

  it('fills in the intended part, the actual space and where to drop', async () => {
    const report = await runSpaceReport(fresh(), schema);
    for (const row of report.rows) {
      const cat = store.related(row.part.id, 'intendedPart')[0];
      expect(row.intendedPart?.id).toBe(cat?.id);
      if (row.status === 'wrongSpace') expect(row.actualSpace?.id).not.toBe(row.intendedSpace?.id);
      if (row.status === 'placed') expect(row.actualSpace?.id).toBe(row.intendedSpace?.id);
      if (row.status === 'notPlaced') {
        // The volume of the part's system in its intended space.
        const vol = row.targetVolume ? store.get(row.targetVolume.id) : undefined;
        expect(vol?.attributes.systemCode).toBe(row.system?.code);
        expect(store.related(vol?.id ?? '', 'volumeSpace')[0]?.id).toBe(row.intendedSpace?.id);
      }
    }
  });

  it('reads only the search index, in a few batched searches', async () => {
    const gw = fresh();
    await runSpaceReport(gw, schema);
    const calls = gw.log.all().filter((e) => e.outcome === 'ok');
    expect(calls.every((e) => e.method === 'POST')).toBe(true);
    expect(calls.length).toBeLessThan(20);
  });

  it('counts parts per intended space and status', async () => {
    const report = await runSpaceReport(fresh(), schema);
    const { spaces, counts } = spaceMatrix(report.rows);
    const total = [...counts.values()].reduce((n, m) => n + [...m.values()].reduce((a, b) => a + b, 0), 0);
    expect(total).toBe(report.rows.length);
    expect(spaces.at(-1)?.key).toBe('');
    expect(counts.get('')?.get('noIntendedSpace')).toBe(report.rows.filter((r) => r.status === 'noIntendedSpace').length);
  });

  it('says clearly when the platform has no space model', () => {
    const bare: SchemaResponse = { concepts: schema.concepts.filter((c) => c.name !== 'PhysicalVolume'), relationships: schema.relationships };
    expect(spaceModelProblems(bare).join()).toMatch(/PhysicalVolume/);
    expect(spaceModelProblems(schema)).toEqual([]);
  });
});

describe('drag content', () => {
  it('is the exact object drag content for the native client', () => {
    expect(dragContent({ id: 'ABC', type: 'CatalogPart', name: 'CAT-0001', title: 'Centrifugal pump DN50' }, { envId: 'ENV', contextId: 'CTX', widgetId: 'w1' })).toEqual({
      protocol: '3DXContent',
      version: '1.1',
      source: 'w1',
      widgetId: 'w1',
      data: {
        items: [
          {
            envId: 'ENV',
            serviceId: '3DSpace',
            contextId: 'CTX',
            objectId: 'ABC',
            objectType: 'CatalogPart',
            displayName: 'CAT-0001 Centrifugal pump DN50',
            displayType: 'CatalogPart',
          },
        ],
      },
    });
  });
});
