// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { reactive } from 'vue';
import { createGateway } from '../../src/api/gateway';
import { DatasetError, describeDataset, emptyDataset, loadSchema, runDataset, toFieldId, type DatasetDef } from '../../src/engine';

const TODAY = '2026-12-01';
const gateway = createGateway({ asOf: TODAY, seed: 1, transport: 'offline' });
const schema = await loadSchema();
const base = (patch: Partial<DatasetDef>): DatasetDef => ({ ...emptyDataset('Issue'), ...patch });

describe('describeDataset: validation', () => {
  it('lists attribute, related and calculated fields with their types', () => {
    const { fields, errors } = describeDataset(
      base({
        related: [
          { id: 'cas', label: 'CAs', path: [{ relationship: 'resolvedBy', direction: 'out' }], output: 'count' },
          { id: 'hasCa', label: 'Has CA', path: [{ relationship: 'resolvedBy', direction: 'out' }], output: 'exists' },
          { id: 'caState', label: 'CA state', path: [{ relationship: 'resolvedBy', direction: 'out' }], output: 'first', attribute: 'state' },
        ],
        calculated: [{ id: 'late', label: 'Late', formula: 'dueDate < today()' }],
      }),
      schema,
    );
    expect(errors).toEqual([]);
    expect(fields.slice(-4).map((f) => [f.id, f.dataType, f.source])).toEqual([
      ['cas', 'number', 'related'],
      ['hasCa', 'bool', 'related'],
      ['caState', 'enum', 'related'],
      ['late', 'string', 'calculated'],
    ]);
  });

  it.each<[string, Partial<DatasetDef>, RegExp]>([
    ['unknown concept', { concept: 'Nope' }, /Unknown concept/],
    ['bad id', { calculated: [{ id: '1x', label: 'x', formula: '1' }] }, /must start with a letter/],
    ['duplicate id', { calculated: [{ id: 'state', label: 'x', formula: '1' }] }, /already used/],
    ['reserved word', { calculated: [{ id: 'today', label: 'x', formula: '1' }] }, /reserved/],
    ['wrong direction', { related: [{ id: 'r', label: 'r', path: [{ relationship: 'resolvedBy', direction: 'in' }], output: 'count' }] }, /cannot be followed in from Issue/],
    [
      'three steps',
      {
        related: [
          {
            id: 'r',
            label: 'r',
            path: [
              { relationship: 'resolvedBy', direction: 'out' },
              { relationship: 'affectedItem', direction: 'out' },
              { relationship: 'affectedItem', direction: 'in' },
            ],
            output: 'count',
          },
        ],
      },
      /1 or 2 relationships/,
    ],
    ['missing attribute', { related: [{ id: 'r', label: 'r', path: [{ relationship: 'resolvedBy', direction: 'out' }], output: 'first' }] }, /pick an attribute/],
    ['formula error', { calculated: [{ id: 'x', label: 'x', formula: 'nope + 1' }] }, /Unknown field "nope"/],
    ['later field used too early', { calculated: [{ id: 'a', label: 'a', formula: 'b' }, { id: 'b', label: 'b', formula: '1' }] }, /Unknown field "b"/],
    ['row filter error', { rowFilter: 'state = ' }, /Row filter/],
    ['unknown group field', { groupBy: [{ field: 'nope' }] }, /Group by: unknown field/],
    ['sum without field', { measures: [{ id: 'm', label: 'm', op: 'sum' }] }, /pick a field/],
    ['pivot without measure', { pivot: { field: 'state' } }, /Pivot needs/],
  ])('reports %s', (_l, patch, message) => {
    expect(describeDataset(base(patch), schema).errors.join('\n')).toMatch(message);
  });
});

describe('runDataset', () => {
  it('refuses an invalid dataset before making any call', async () => {
    const before = gateway.log.all().length;
    await expect(runDataset(gateway, schema, base({ rowFilter: 'nope' }), { today: TODAY })).rejects.toBeInstanceOf(DatasetError);
    expect(gateway.log.all().length).toBe(before);
  });

  it('without related fields, reads each object once and asks for no relationship blocks', async () => {
    const gw = createGateway({ asOf: TODAY, seed: 1, transport: 'offline' });
    await runDataset(gw, schema, base({ groupBy: [{ field: 'owner' }], measures: [{ id: 'n', label: 'n', op: 'count', where: 'priority = "High"' }] }), { today: TODAY });
    const reads = gw.log.all().filter((e) => e.endpoint === 'issueRead');
    expect(reads).toHaveLength(300);
    expect(reads.every((e) => e.query === undefined)).toBe(true);
  });

  it('learns the type of calculated fields from their values, so dates bucket and chain', async () => {
    const result = await runDataset(
      gateway,
      schema,
      base({
        calculated: [
          { id: 'target', label: 'Target', formula: 'created + 30' },
          { id: 'slack', label: 'Slack', formula: 'target - dueDate' },
        ],
        groupBy: [{ field: 'target', bucket: 'quarter' }],
        measures: [{ id: 'avgSlack', label: 'Avg slack', op: 'avg', field: 'slack' }],
      }),
      { today: TODAY },
    );
    expect(result.fields.find((f) => f.id === 'target')?.dataType).toBe('date');
    expect(result.fields.find((f) => f.id === 'slack')?.dataType).toBe('number');
    expect(result.table.rows.every((r) => /^\d{4}-Q[1-4]$/.test(String(r[0])))).toBe(true);
  });

  it('fetches only the attributes it uses, or all of them when asked (boards)', async () => {
    const def = base({ groupBy: [{ field: 'priority' }] });
    const lean = await runDataset(gateway, schema, def, { today: TODAY });
    expect(lean.rows[0]?.owner).toBeUndefined();
    const full = await runDataset(gateway, schema, def, { today: TODAY, allAttributes: true });
    expect(typeof full.rows[0]?.owner).toBe('string');
    expect(full.table).toEqual(lean.table);
  });

  it('a group without measures counts rows', async () => {
    const result = await runDataset(gateway, schema, base({ groupBy: [{ field: 'priority' }] }), { today: TODAY });
    expect(result.table.columns.map((c) => c.label)).toEqual(['Priority', 'Count']);
    expect(result.table.rows.reduce((s, r) => s + (r[1] as number), 0)).toBe(300);
  });

  it('reports progress and respects the row cap', async () => {
    const steps: string[] = [];
    const result = await runDataset(gateway, schema, base({}), { today: TODAY, maxRows: 50, onProgress: (m) => steps.push(m) });
    expect(result).toMatchObject({ fetched: 50, total: 50, truncated: true });
    expect(steps).toEqual(['Searching Issue…']);
  });
});

describe('toFieldId', () => {
  it.each([
    ['Days open', 'daysOpen'],
    ['Overdue?', 'overdue'],
    ['CA state (first)', 'cAStateFirst'],
    ['2nd value', 'f2ndValue'],
  ])('%s → %s', (label, id) => {
    expect(toFieldId(label)).toBe(id);
  });
});

describe('runDataset input', () => {
  it('accepts a reactive (proxied) dataset definition', async () => {
    const gateway = createGateway({ asOf: '2026-12-01', seed: 1, transport: 'offline' });
    const schema = await loadSchema();
    const def = reactive({ ...emptyDataset('Issue'), filter: { attribute: 'state', op: 'neq' as const, value: 'Closed' }, groupBy: [{ field: 'state' }] });
    const result = await runDataset(gateway, schema, def, { today: '2026-12-01' });
    expect(result.fetched).toBeGreaterThan(0);
    expect(gateway.log.all().filter((e) => e.outcome === 'rejected')).toEqual([]);
  });
});
