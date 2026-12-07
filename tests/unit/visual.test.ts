// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  applyFilters,
  computeVisual,
  defaultSize,
  describeVisual,
  drillRows,
  newVisual,
  valuesOf,
  type ChartData,
  type FieldInfo,
  type KpiData,
  type Row,
  type TableData,
  type VisualDef,
} from '../../src/engine';

const TODAY = '2026-03-10';
const fields: FieldInfo[] = [
  { id: 'name', label: 'Name', dataType: 'string', source: 'attribute' },
  { id: 'state', label: 'State', dataType: 'enum', source: 'attribute', values: ['Draft', 'Active', 'Closed'] },
  { id: 'priority', label: 'Priority', dataType: 'enum', source: 'attribute', values: ['Low', 'High'] },
  { id: 'owner', label: 'Owner', dataType: 'person', source: 'attribute' },
  { id: 'created', label: 'Created', dataType: 'date', source: 'attribute' },
  { id: 'closedDate', label: 'Closed', dataType: 'date', source: 'attribute' },
  { id: 'dueDate', label: 'Due', dataType: 'date', source: 'attribute' },
  { id: 'overdue', label: 'Overdue', dataType: 'bool', source: 'calculated' },
];
const rows: Row[] = [
  { name: 'I1', state: 'Active', priority: 'High', owner: 'A', created: '2026-01-05', closedDate: null, dueDate: '2026-03-01', overdue: true },
  { name: 'I2', state: 'Active', priority: 'Low', owner: 'B', created: '2026-01-20', closedDate: null, dueDate: '2026-04-01', overdue: false },
  { name: 'I3', state: 'Draft', priority: 'High', owner: 'A', created: '2026-02-02', closedDate: null, dueDate: '2026-02-20', overdue: true },
  { name: 'I4', state: 'Closed', priority: 'Low', owner: 'B', created: '2026-02-10', closedDate: '2026-03-02', dueDate: '2026-03-05', overdue: false },
  { name: 'I5', state: 'Closed', priority: 'High', owner: null, created: '2026-03-01', closedDate: '2026-03-03', dueDate: null, overdue: false },
];
const input = { rows, fields };
const count = { id: 'count', label: 'Count', op: 'count' as const };
const base = (over: Partial<VisualDef>): VisualDef => ({
  id: 'v1',
  title: 'T',
  kind: 'bar',
  dataset: 'ds',
  groupBy: [{ field: 'state' }],
  measures: [count],
  columns: [],
  size: 'm',
  ...over,
});

describe('computeVisual', () => {
  it('KPI: one number, with a value condition', () => {
    const v = base({ kind: 'kpi', groupBy: [], measures: [{ id: 'od', label: 'Overdue', op: 'count', where: 'overdue' }] });
    const d = computeVisual(v, input, { today: TODAY }) as KpiData;
    expect(d.kind).toBe('kpi');
    expect(d.value).toBe(2);
    expect(d.label).toBe('Overdue');
  });

  it('KPI on no rows is 0, not empty', () => {
    const v = base({ kind: 'kpi', groupBy: [], where: 'state = "None"' });
    expect((computeVisual(v, input, { today: TODAY }) as KpiData).value).toBe(0);
  });

  it('bar: categories in enum order, one series per value', () => {
    const d = computeVisual(base({}), input, { today: TODAY }) as ChartData;
    expect(d.categories).toEqual(['Draft', 'Active', 'Closed']);
    expect(d.series).toEqual([{ id: 'count', label: 'Count', measureId: 'count', values: [1, 2, 2] }]);
  });

  it('stacked bar: one series per pivot value, no Total series', () => {
    const d = computeVisual(base({ kind: 'stackedBar', pivot: { field: 'priority' } }), input, { today: TODAY }) as ChartData;
    expect(d.series.map((s) => [s.label, s.pivotKey, s.values])).toEqual([
      ['Low', 'Low', [0, 1, 1]],
      ['High', 'High', [1, 1, 1]],
    ]);
  });

  it('line: created vs closed per month, each by its own date', () => {
    const v = base({
      kind: 'line',
      groupBy: [{ field: 'created', bucket: 'month' }],
      measures: [count, { id: 'closed', label: 'Closed', op: 'count', dateField: 'closedDate' }],
    });
    const d = computeVisual(v, input, { today: TODAY }) as ChartData;
    expect(d.categories).toEqual(['2026-01', '2026-02', '2026-03']);
    expect(d.series.map((s) => s.values)).toEqual([
      [2, 2, 1],
      [0, 0, 2],
    ]);
  });

  it('table: condition, sort (empty last) and limit', () => {
    const v = base({ kind: 'table', groupBy: [], measures: [], columns: ['name', 'dueDate'], where: 'state != "Closed"', sort: { field: 'dueDate', direction: 'desc' }, limit: 2 });
    const d = computeVisual(v, input, { today: TODAY }) as TableData;
    expect(d.table.rows).toEqual([
      ['I2', '2026-04-01'],
      ['I1', '2026-03-01'],
    ]);
    expect(d.truncated).toBe(true);
    expect(d.lineRows?.map((r) => r.name)).toEqual(['I2', 'I1']);
    expect(d.rows).toHaveLength(3);
  });

  it('pivot: rows × columns with a Total', () => {
    const v = base({ kind: 'pivot', pivot: { field: 'priority' } });
    const d = computeVisual(v, input, { today: TODAY }) as TableData;
    expect(d.table.columns.map((c) => c.label)).toEqual(['State', 'Low', 'High', 'Total']);
    expect(d.table.rows[1]).toEqual(['Active', 1, 1, 2]);
  });

  it('board filters apply to visuals whose dataset has the field; others report them as skipped', () => {
    const d = computeVisual(base({}), input, { today: TODAY, filters: [{ field: 'owner', values: ['A'] }, { field: 'severity', values: ['High'] }] }) as ChartData;
    expect(d.categories).toEqual(['Draft', 'Active']);
    expect(d.series[0]?.values).toEqual([1, 1]);
    expect(d.applied).toEqual(['owner']);
    expect(d.skipped).toEqual(['severity']);
  });

  it('a cross-filter does not filter the visual it came from', () => {
    const cross = { field: 'state', values: ['Active'], sourceVisual: 'v1' };
    expect((computeVisual(base({}), input, { today: TODAY, filters: [cross] }) as ChartData).series[0]?.values).toEqual([1, 2, 2]);
    const other = base({ id: 'v2', kind: 'kpi', groupBy: [] });
    expect((computeVisual(other, input, { today: TODAY, filters: [cross] }) as KpiData).value).toBe(2);
  });

  it('filters on an empty value use "(empty)"', () => {
    expect(applyFilters(rows, fields, [{ field: 'owner', values: ['(empty)'] }]).rows.map((r) => r.name)).toEqual(['I5']);
  });

  it('refuses an invalid visual', () => {
    expect(() => computeVisual(base({ groupBy: [] }), input, { today: TODAY })).toThrow(/exactly one grouping/);
  });
});

describe('drillRows', () => {
  it('returns the rows behind a bar', () => {
    const v = base({});
    const d = computeVisual(v, input, { today: TODAY });
    expect(drillRows(v, d, fields, { category: 'Active' }, TODAY).map((r) => r.name)).toEqual(['I1', 'I2']);
  });

  it('uses the series pivot value and the value condition', () => {
    const v = base({ kind: 'stackedBar', pivot: { field: 'priority' } });
    const d = computeVisual(v, input, { today: TODAY });
    expect(drillRows(v, d, fields, { category: 'Closed', pivotKey: 'High' }, TODAY).map((r) => r.name)).toEqual(['I5']);
    const v2 = base({ measures: [{ id: 'od', label: 'Overdue', op: 'count', where: 'overdue' }] });
    const d2 = computeVisual(v2, input, { today: TODAY });
    expect(drillRows(v2, d2, fields, { category: 'Active', measureId: 'od' }, TODAY).map((r) => r.name)).toEqual(['I1']);
  });

  it('places a value by its own date', () => {
    const v = base({
      kind: 'line',
      groupBy: [{ field: 'created', bucket: 'month' }],
      measures: [count, { id: 'closed', label: 'Closed', op: 'count', dateField: 'closedDate' }],
    });
    const d = computeVisual(v, input, { today: TODAY });
    expect(drillRows(v, d, fields, { category: '2026-03', measureId: 'closed' }, TODAY).map((r) => r.name)).toEqual(['I4', 'I5']);
    expect(drillRows(v, d, fields, { category: '2026-03', measureId: 'count' }, TODAY).map((r) => r.name)).toEqual(['I5']);
  });

  it('only from rows that pass the filters', () => {
    const v = base({});
    const d = computeVisual(v, input, { today: TODAY, filters: [{ field: 'owner', values: ['B'] }] });
    expect(drillRows(v, d, fields, { category: 'Active' }, TODAY).map((r) => r.name)).toEqual(['I2']);
  });
});

describe('describeVisual', () => {
  it.each<[string, Partial<VisualDef>, RegExp]>([
    ['KPI with grouping', { kind: 'kpi' }, /one number/],
    ['chart without value', { measures: [] }, /add a value/],
    ['donut with two values', { kind: 'donut', measures: [count, { ...count, id: 'c2' }] }, /one value/],
    ['several values and series', { pivot: { field: 'priority' }, measures: [count, { ...count, id: 'c2' }] }, /not both/],
    ['table with values', { kind: 'table', groupBy: [] }, /shows rows/],
    ['pivot without rows', { kind: 'pivot', groupBy: [] }, /at least one grouping/],
    ['unknown field', { groupBy: [{ field: 'nope' }] }, /unknown field "nope"/],
    ['bad condition', { where: 'overdue and' }, /condition/],
    ['bad limit', { kind: 'table', groupBy: [], measures: [], limit: 0 }, /1 to/],
    ['repeated value id', { measures: [count, count] }, /used twice/],
    ['sum without field', { measures: [{ id: 's', label: 'S', op: 'sum' }] }, /pick a field/],
  ])('reports %s', (_l, over, re) => {
    expect(describeVisual(base(over), fields).join('\n')).toMatch(re);
  });

  it('reports a missing dataset', () => {
    expect(describeVisual(base({}), undefined)).toEqual(['"T": dataset "ds" not found']);
  });

  it('gives each type a default width', () => {
    expect([defaultSize('kpi'), defaultSize('bar'), defaultSize('table'), defaultSize('pivot')]).toEqual(['s', 'l', 'xl', 'xl']);
  });

  it('accepts the defaults of every visual type', () => {
    for (const kind of ['kpi', 'bar', 'stackedBar', 'line', 'donut', 'table', 'pivot'] as const) {
      expect(describeVisual(newVisual('v1', kind, 'ds', fields), fields), kind).toEqual([]);
    }
  });
});

describe('valuesOf', () => {
  it('lists the values over several datasets in enum order, empty last', () => {
    const other = { rows: [{ state: 'Closed' }, { state: null }], fields };
    expect(valuesOf('state', [input, other])).toEqual(['Draft', 'Active', 'Closed', '(empty)']);
    expect(valuesOf('owner', [input])).toEqual(['A', 'B', '(empty)']);
    expect(valuesOf('missing', [input])).toEqual([]);
  });
});
