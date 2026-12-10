// @vitest-environment node
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createGateway } from '../../src/api/gateway';
import { DataStore } from '../../src/api/transports/offline/store';
import { generateDataSet, type DataObject } from '../../src/api/transports/offline/synthetic/generate';
import { parseDatasetsFile } from '../../src/config-store/datasets';
import { loadSchema, runDataset, type DatasetDef } from '../../src/engine';

/**
 * The example reports of PLAN.md M4, stored as an importable file. Each must give exactly the
 * numbers a direct count over the synthetic data gives.
 */
const TODAY = '2026-12-01';
const examples = parseDatasetsFile(readFileSync(new URL('../../examples/datasets.json', import.meta.url), 'utf8'));
const byId = (id: string) => examples.find((d) => d.id === id) as DatasetDef;
const store = new DataStore(generateDataSet({ asOf: TODAY, seed: 1 }));
const a = (o: DataObject, k: string) => o.attributes[k] ?? null;
const issues = store.list('Issue');
const cas = store.list('ChangeAction');

async function run(id: string) {
  const gateway = createGateway({ asOf: TODAY, seed: 1, transport: 'offline' });
  const schema = await loadSchema(gateway);
  const result = await runDataset(gateway, schema, byId(id), { today: TODAY });
  return { result, gateway, labels: result.table.columns.map((c) => c.label) };
}

describe('example datasets (examples/datasets.json)', () => {
  it('the file holds the example datasets', () => {
    expect(examples.map((d) => d.id)).toEqual([
      'openIssuesByStatePriority',
      'openCasByStateSeverity',
      'issueAgeingPerOwner',
      'issuesCreatedClosedPerMonth',
      'issuesWithoutCa',
      'casWithItemCounts',
      'issuesAndChangedItems',
    ]);
  });

  it('open Issues per maturity state and priority', async () => {
    const { result, labels } = await run('openIssuesByStatePriority');
    expect(labels).toEqual(['Maturity State', 'Low', 'Medium', 'High', 'Urgent', 'Total']);
    const open = issues.filter((o) => a(o, 'state') !== 'Closed');
    for (const row of result.table.rows) {
      const inState = open.filter((o) => a(o, 'state') === row[0]);
      expect(row.slice(1)).toEqual([
        ...['Low', 'Medium', 'High', 'Urgent'].map((p) => inState.filter((o) => a(o, 'priority') === p).length),
        inState.length,
      ]);
    }
    expect(result.table.rows.map((r) => r[0])).toEqual(['Draft', 'Assigned', 'Active', 'Review']);
  });

  it('open Change Actions per maturity state and severity', async () => {
    const { result } = await run('openCasByStateSeverity');
    const open = cas.filter((o) => !['Completed', 'Cancelled'].includes(a(o, 'state') as string));
    const total = result.table.rows.reduce((s, r) => s + (r.at(-1) as number), 0);
    expect(total).toBe(open.length);
  });

  it('days open and overdue count per owner', async () => {
    const { result, labels } = await run('issueAgeingPerOwner');
    expect(labels).toEqual(['Owner', 'Open', 'Avg days open', 'Overdue']);
    const today = Date.parse(`${TODAY}T00:00:00Z`) / 86_400_000;
    const day = (s: string) => Date.parse(`${s}T00:00:00Z`) / 86_400_000;
    for (const [owner, open, avg, overdue] of result.table.rows) {
      const mine = issues.filter((o) => a(o, 'state') !== 'Closed' && a(o, 'owner') === owner);
      expect(open).toBe(mine.length);
      expect(overdue).toBe(mine.filter((o) => (a(o, 'dueDate') as string) < TODAY).length);
      const exp = mine.reduce((s, o) => s + today - day(a(o, 'created') as string), 0) / mine.length;
      expect(avg).toBeCloseTo(exp, 1);
    }
  });

  it('Issues created vs. closed per month', async () => {
    const { result, labels } = await run('issuesCreatedClosedPerMonth');
    expect(labels).toEqual(['Created (month)', 'Created', 'Closed']);
    const months = result.table.rows.map((r) => r[0] as string);
    expect(months).toEqual([...months].sort());
    for (const [month, created, closed] of result.table.rows) {
      expect(created).toBe(issues.filter((o) => String(a(o, 'created')).startsWith(month as string)).length);
      expect(closed).toBe(issues.filter((o) => String(a(o, 'closedDate') ?? '').startsWith(month as string)).length);
    }
    expect(result.table.rows.reduce((s, r) => s + (r[2] as number), 0)).toBe(issues.filter((o) => a(o, 'closedDate')).length);
  });

  it('Issues without a Change Action', async () => {
    const { result, labels } = await run('issuesWithoutCa');
    expect(labels).toEqual(['Name', 'Title', 'Maturity State', 'Owner', 'Created']);
    const expected = issues.filter((o) => store.related(o.id, 'resolvedBy').length === 0).map((o) => a(o, 'name'));
    expect(result.table.rows.map((r) => r[0])).toEqual(expected);
  });

  it('Change Actions with their number of affected and realized items (each lookup made once)', async () => {
    const { result, labels } = await run('casWithItemCounts');
    expect(labels).toEqual(['Name', 'Title', 'Maturity State', 'Affected items', 'Realized items', 'Issues']);
    expect(result.table.rows).toHaveLength(120);
    for (const row of result.table.rows) {
      const ca = cas.find((o) => a(o, 'name') === row[0]) as DataObject;
      expect(row.slice(3)).toEqual([
        store.related(ca.id, 'affectedItem').length,
        store.related(ca.id, 'realizedItem').length,
        store.related(ca.id, 'resolvedBy', 'in').length,
      ]);
    }
    // Relations through the index: 2 search pages for the CAs, then per relationship one search
    // per batch of 100 CAs (2 batches), plus a page more where a batch links to over 100 objects.
    // Before, this took one database read per CA per relationship: 2 + 3 × 120 = 362 calls.
    expect(result.calls).toBeLessThanOrEqual(2 + 3 * 2 * 2);
    expect(result.calls).toBeGreaterThanOrEqual(2 + 3 * 2);
  });

  it('two relationship steps: Issue → its CA → the items it changes', async () => {
    const { result } = await run('issuesAndChangedItems');
    expect(result.table.rows.length).toBeGreaterThan(0);
    for (const row of result.table.rows) {
      const issue = issues.find((o) => a(o, 'name') === row[0]) as DataObject;
      const ca = store.related(issue.id, 'resolvedBy');
      const names = [...new Set(ca.flatMap((c) => store.related(c.id, 'affectedItem').map((i) => String(a(i, 'name')))))];
      // The order of related objects is the order the index gives them in.
      expect(String(row[4] ?? '').split(', ').filter(Boolean).sort()).toEqual([...names].sort());
      expect(row[3]).toBe(a(ca[0] as DataObject, 'state'));
    }
  });
});
