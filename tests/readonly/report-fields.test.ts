// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { createGateway, endpointConfig } from '../../src/api/gateway';
import { compileReport, emptyDataset, emptyReport, loadSchema, modelGroups, runDataset, type DatasetDef, type VisualDef } from '../../src/engine';

/**
 * The report editor builds requests from whatever fields a user drags in. Every field of every
 * object type, from every root, must lead only to requests the read-only gateway allows.
 */
const TODAY = '2026-12-01';

describe('report editor: every field only reads', async () => {
  const gateway = createGateway({ asOf: TODAY, seed: 3, transport: 'offline' });
  const schema = await loadSchema(gateway);

  it.each(schema.concepts.map((c) => c.name))('all fields reachable from %s', async (concept) => {
    const groups = modelGroups(schema, emptyDataset(concept));
    const columns = groups.flatMap((g) => g.fields.map((f) => f.id));
    expect(columns.length).toBeGreaterThan(5);
    // In batches, like a user would add them (the split per related object multiplies rows).
    for (const g of groups) {
      const v: VisualDef = {
        id: 'v1',
        title: 't',
        kind: 'table',
        dataset: '',
        groupBy: [],
        measures: [],
        columns: [],
        size: 'xl',
        report: { ...emptyReport(concept), columns: g.fields.map((f) => f.id), filters: [{ field: g.fields[0]?.id as string, op: 'notEmpty' }] },
      };
      const c = compileReport(v, schema, () => undefined);
      expect(c.problems).toEqual([]);
      await runDataset(gateway, schema, c.dataset as DatasetDef, { today: TODAY, allAttributes: true, maxRows: 40 });
    }
    const log = gateway.log.all();
    expect(log.filter((e) => e.outcome !== 'ok')).toEqual([]);
    const readOnlyPost = new Set(Object.values(endpointConfig.endpoints).filter((e) => e.readOnly).map((e) => e.path));
    for (const e of log) {
      expect(['GET', 'POST']).toContain(e.method);
      if (e.method === 'POST') expect(readOnlyPost.has(e.path)).toBe(true);
    }
  });
});
