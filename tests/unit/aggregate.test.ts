// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { aggregate, bucketOf, rowTable, type FieldInfo, type Row } from '../../src/engine';

const FIELDS: FieldInfo[] = [
  { id: 'state', label: 'State', dataType: 'enum', source: 'attribute', values: ['Draft', 'Active', 'Closed'] },
  { id: 'prio', label: 'Priority', dataType: 'enum', source: 'attribute', values: ['Low', 'High'] },
  { id: 'created', label: 'Created', dataType: 'date', source: 'attribute' },
  { id: 'closed', label: 'Closed', dataType: 'date', source: 'attribute' },
  { id: 'mass', label: 'Mass', dataType: 'number', source: 'attribute' },
  { id: 'owner', label: 'Owner', dataType: 'person', source: 'attribute' },
];
const ROWS: Row[] = [
  { state: 'Active', prio: 'High', created: '2026-01-15', closed: null, mass: 10, owner: 'A' },
  { state: 'Closed', prio: 'Low', created: '2026-01-20', closed: '2026-02-03', mass: 5, owner: 'B' },
  { state: 'Draft', prio: 'Low', created: '2026-02-01', closed: null, mass: null, owner: 'A' },
  { state: 'Active', prio: 'Low', created: '2026-03-31', closed: null, mass: 2.5, owner: 'A' },
  { state: 'Closed', prio: 'High', created: '2026-02-10', closed: '2026-03-01', mass: 1, owner: null },
];

describe('bucketOf', () => {
  it.each([
    ['2026-03-31', 'day', '2026-03-31'],
    ['2026-03-31', 'month', '2026-03'],
    ['2026-03-31', 'quarter', '2026-Q1'],
    ['2026-04-01', 'quarter', '2026-Q2'],
    ['2026-03-31', 'year', '2026'],
    ['2026-01-01', 'week', '2026-W01'], // Thursday
    ['2025-12-29', 'week', '2026-W01'], // Monday of ISO week 1 of 2026
    ['2027-01-01', 'week', '2026-W53'], // Friday, still 2026's last ISO week
    ['2021-01-03', 'week', '2020-W53'],
  ] as const)('%s by %s → %s', (date, bucket, expected) => {
    expect(bucketOf(date, bucket)).toBe(expected);
  });

  it('labels empty values and leaves non-dates alone', () => {
    expect(bucketOf(null, 'month')).toBe('(empty)');
    expect(bucketOf('Active', undefined)).toBe('Active');
  });
});

describe('aggregate', () => {
  it('counts per group, ordered by the enum order of the schema', () => {
    const t = aggregate(ROWS, FIELDS, { groupBy: [{ field: 'state' }], measures: [{ id: 'n', label: 'Count', op: 'count' }] });
    expect(t.columns.map((c) => c.label)).toEqual(['State', 'Count']);
    expect(t.rows).toEqual([['Draft', 1], ['Active', 2], ['Closed', 2]]);
  });

  it('computes sum, avg, min, max and count distinct, ignoring empty values', () => {
    const t = aggregate(ROWS, FIELDS, {
      groupBy: [],
      measures: [
        { id: 's', label: 'Sum', op: 'sum', field: 'mass' },
        { id: 'a', label: 'Avg', op: 'avg', field: 'mass' },
        { id: 'mi', label: 'Min', op: 'min', field: 'created' },
        { id: 'ma', label: 'Max', op: 'max', field: 'mass' },
        { id: 'd', label: 'Owners', op: 'countDistinct', field: 'owner' },
      ],
    });
    expect(t.rows).toEqual([[18.5, 4.63, '2026-01-15', 10, 2]]);
  });

  it('applies a "where" condition per measure', () => {
    const t = aggregate(ROWS, FIELDS, {
      groupBy: [{ field: 'owner' }],
      measures: [
        { id: 'n', label: 'All', op: 'count' },
        { id: 'open', label: 'Open', op: 'count', where: 'x' },
      ],
      where: new Map([['open', (r: Row) => r.state !== 'Closed']]),
    });
    expect(t.rows).toEqual([['A', 3, 3], ['B', 1, 0], [null, 1, 0]]);
  });

  it('buckets dates and lets a measure use its own date field (created vs closed)', () => {
    const t = aggregate(ROWS, FIELDS, {
      groupBy: [{ field: 'created', bucket: 'month' }],
      measures: [
        { id: 'c', label: 'Created', op: 'count' },
        { id: 'x', label: 'Closed', op: 'count', dateField: 'closed' },
      ],
    });
    expect(t.columns.map((c) => c.label)).toEqual(['Created (month)', 'Created', 'Closed']);
    expect(t.rows).toEqual([
      ['2026-01', 2, 0],
      ['2026-02', 2, 1],
      ['2026-03', 1, 1],
    ]);
  });

  it('pivots a field into columns, in enum order, with a total', () => {
    const t = aggregate(ROWS, FIELDS, {
      groupBy: [{ field: 'state' }],
      measures: [{ id: 'n', label: 'Count', op: 'count' }],
      pivot: { field: 'prio' },
    });
    expect(t.columns.map((c) => c.label)).toEqual(['State', 'Low', 'High', 'Total']);
    expect(t.rows).toEqual([
      ['Draft', 1, 0, 1],
      ['Active', 1, 1, 2],
      ['Closed', 1, 1, 2],
    ]);
  });

  it('labels pivot columns with the measure when there are several', () => {
    const t = aggregate(ROWS, FIELDS, {
      groupBy: [],
      measures: [
        { id: 'n', label: 'Count', op: 'count' },
        { id: 'm', label: 'Mass', op: 'sum', field: 'mass' },
      ],
      pivot: { field: 'prio' },
    });
    expect(t.columns.map((c) => c.label)).toEqual(['Low · Count', 'Low · Mass', 'High · Count', 'High · Mass', 'Total · Count', 'Total · Mass']);
    expect(t.rows).toEqual([[3, 7.5, 2, 11, 5, 18.5]]);
  });

  it('gives one total row with zero when nothing matches', () => {
    expect(aggregate([], FIELDS, { groupBy: [], measures: [{ id: 'n', label: 'Count', op: 'count' }] }).rows).toEqual([[0]]);
  });
});

describe('rowTable', () => {
  it('returns the chosen columns of every row', () => {
    const t = rowTable(ROWS.slice(0, 2), FIELDS, ['owner', 'mass']);
    expect(t.columns.map((c) => c.label)).toEqual(['Owner', 'Mass']);
    expect(t.rows).toEqual([['A', 10], ['B', 5]]);
  });
});
