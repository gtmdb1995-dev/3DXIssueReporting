// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { createGateway } from '../../src/api/gateway';
import { DataStore } from '../../src/api/transports/offline/store';
import { generateDataSet } from '../../src/api/transports/offline/synthetic/generate';
import { parseBoard, parseBoardsFile, serializeBoards, mergeImport } from '../../src/config-store/boards';
import {
  autoTitle,
  compileReport,
  computeVisual,
  defaultValueFor,
  describeBoard,
  drillRows,
  emptyBoard,
  emptyDataset,
  emptyReport,
  filterFormula,
  loadSchema,
  modelFieldId,
  modelFieldMap,
  modelGroups,
  pathsFrom,
  reportHint,
  runDataset,
  smartWell,
  type ChartData,
  type DatasetDef,
  type KpiData,
  type ReportSpec,
  type TableData,
  type VisualDef,
} from '../../src/engine';
import { planned } from './plan-helper';

const TODAY = '2026-12-01';
const gateway = createGateway({ asOf: TODAY, seed: 1, transport: 'offline' });
const schema = await loadSchema(gateway);
const store = new DataStore(generateDataSet({ asOf: TODAY, seed: 1 }));
const none = () => undefined;

const visual = (kind: VisualDef['kind'], report: Partial<ReportSpec>, extra: Partial<VisualDef> = {}): VisualDef => ({
  id: 'v1',
  title: 't',
  kind,
  dataset: '',
  groupBy: [],
  measures: [],
  columns: [],
  size: 'l',
  report: { ...emptyReport('Issue'), ...report },
  ...extra,
});

/** Compiles, runs and computes a report visual, as the board does. */
async function show(v: VisualDef, datasets: (id: string) => DatasetDef | undefined = none) {
  const c = compileReport(v, schema, datasets);
  expect(c.problems).toEqual([]);
  const result = await runDataset(gateway, schema, c.dataset as DatasetDef, { today: TODAY, ...planned(v, c, schema, TODAY) });
  return { compiled: c, result, data: computeVisual(c.visual, result, { today: TODAY }) };
}

describe('field model', () => {
  it('lists the root fields, then each object reached in one or two steps', () => {
    const groups = modelGroups(schema, emptyDataset('Issue'));
    expect(groups[0]?.label).toBe('Issue');
    expect(groups[0]?.fields.map((f) => f.id)).toContain('state');
    const vias = groups.slice(1).map((g) => `${g.label}: ${g.via}`);
    expect(vias).toContain('Change Action: Issue → Resolved By');
    expect(vias).toContain('Item: Issue → Resolved By → Affected Item');
    expect(vias).toContain('Item: Issue → Reported Against');
    // never straight back over the same relationship
    expect(vias.some((v) => v.startsWith('Issue: Issue → Resolved By → Resolved By'))).toBe(false);
  });

  it('gives related fields unique, formula-safe ids and full labels', () => {
    const map = modelFieldMap(modelGroups(schema, emptyDataset('ChangeAction')));
    const f = map.get('affectedItem_itemType');
    expect(f?.fullLabel).toBe('Item › Item Type');
    expect(map.get('resolvedByOf_priority')?.fullLabel).toBe('Issue › Priority');
    for (const id of map.keys()) expect(id).toMatch(/^[A-Za-z_][A-Za-z0-9_]{0,63}$/);
    expect(modelFieldId([{ relationship: 'resolvedBy', direction: 'in' }, { relationship: 'reportedAgainst', direction: 'out' }], 'name')).toBe('resolvedByOf_reportedAgainst_name');
  });

  it('paths stop at two steps', () => {
    expect(pathsFrom(schema, 'Issue').every((p) => p.path.length <= 2)).toBe(true);
  });

  it('a saved dataset as root brings its calculated fields', () => {
    const ds: DatasetDef = { ...emptyDataset('Issue', 'open', 'Open issues'), calculated: [{ id: 'daysOpen', label: 'Days open', formula: 'today() - created' }] };
    const groups = modelGroups(schema, ds);
    expect(groups[0]?.label).toBe('Open issues');
    expect(groups[0]?.fields.find((f) => f.id === 'daysOpen')?.source).toBe('calculated');
  });
});

describe('report visuals give the same numbers as counting the data directly', () => {
  const issues = store.list('Issue');
  const open = issues.filter((o) => o.attributes.state !== 'Closed');

  it('KPI: Count of Issue where Maturity State is not Closed', async () => {
    const { data } = await show(visual('kpi', { values: [{ id: 'm1', op: 'count' }], filters: [{ field: 'state', op: 'notIn', values: ['Closed'] }] }));
    expect((data as KpiData).value).toBe(open.length);
    expect((data as KpiData).label).toBe('Count of Issue');
  });

  it('KPI: overdue = not Closed and Due Date before today', async () => {
    const { data } = await show(
      visual('kpi', {
        values: [{ id: 'm1', op: 'count' }],
        filters: [
          { field: 'state', op: 'notIn', values: ['Closed'] },
          { field: 'dueDate', op: 'beforeToday' },
        ],
      }),
    );
    expect((data as KpiData).value).toBe(open.filter((o) => typeof o.attributes.dueDate === 'string' && o.attributes.dueDate < TODAY).length);
  });

  it('bar by a related field counts each object once per related value (Change Actions per affected item type)', async () => {
    const { data, result } = await show(visual('bar', { concept: 'ChangeAction', axis: [{ field: 'affectedItem_itemType' }], values: [{ id: 'm1', op: 'count' }] }));
    const chart = data as ChartData;
    const expected = new Map<string, number>();
    for (const ca of store.list('ChangeAction')) {
      const types = new Set(store.related(ca.id, 'affectedItem').map((i) => String(i.attributes.itemType)));
      if (types.size === 0) types.add('(empty)');
      for (const t of types) expected.set(t, (expected.get(t) ?? 0) + 1);
    }
    const got = new Map(chart.categories.map((c, i) => [c, chart.series[0]?.values[i]]));
    expect(got).toEqual(expected);
    // rows were split per affected item
    expect(result.rows.length).toBeGreaterThan(store.list('ChangeAction').length);
  });

  it('drill-down from a bar lists each object once', async () => {
    const v = visual('bar', { concept: 'ChangeAction', axis: [{ field: 'affectedItem_itemType' }], values: [{ id: 'm1', op: 'count' }] });
    const { compiled, data, result } = await show(v);
    const chart = data as ChartData;
    const i = 0;
    const rows = drillRows(compiled.visual, data, result.fields, { category: chart.categories[i] as string }, TODAY);
    expect(rows.length).toBe(chart.series[0]?.values[i]);
    expect(new Set(rows.map((r) => r.$id)).size).toBe(rows.length);
  });

  it('stacked bar: open Issues by state, split by priority', async () => {
    const { data } = await show(
      visual('stackedBar', {
        axis: [{ field: 'state' }],
        legend: { field: 'priority' },
        values: [{ id: 'm1', op: 'count' }],
        filters: [{ field: 'state', op: 'notIn', values: ['Closed'] }],
      }),
    );
    const chart = data as ChartData;
    expect(chart.categories).not.toContain('Closed');
    const total = chart.series.reduce((n, s) => n + s.values.reduce<number>((a, b) => a + (b ?? 0), 0), 0);
    expect(total).toBe(open.length);
  });

  it('sum of a number on a related object counts each item once', async () => {
    const { data } = await show(visual('kpi', { concept: 'ChangeAction', values: [{ id: 'm1', op: 'sum', field: 'affectedItem_mass' }] }));
    let expected = 0;
    for (const ca of store.list('ChangeAction')) for (const it of store.related(ca.id, 'affectedItem')) expected += Number(it.attributes.mass ?? 0);
    expect((data as KpiData).value).toBeCloseTo(expected, 4);
  });

  it('sum of a root number is not multiplied by a split', async () => {
    const plain = await show(visual('kpi', { concept: 'Item', values: [{ id: 'm1', op: 'sum', field: 'mass' }] }));
    const split = await show(visual('kpi', { concept: 'Item', values: [{ id: 'm1', op: 'sum', field: 'mass' }], filters: [{ field: 'affectedItemOf_state', op: 'notEmpty' }] }));
    const affected = store.list('Item').filter((i) => store.related(i.id, 'affectedItem', 'in').length > 0);
    expect((split.data as KpiData).value).toBeCloseTo(affected.reduce((n, i) => n + Number(i.attributes.mass ?? 0), 0), 4);
    expect((plain.data as KpiData).value as number).toBeGreaterThan((split.data as KpiData).value as number);
  });

  it('table: the chosen columns, with related fields', async () => {
    const { data } = await show(visual('table', { columns: ['name', 'state', 'resolvedBy_name'] }));
    expect((data as TableData).table.columns.map((c) => c.label)).toEqual(['Name', 'Maturity State', 'Change Action › Name']);
  });

  it('a saved dataset as root: its calculated field can be averaged', async () => {
    const ds: DatasetDef = { ...emptyDataset('Issue', 'ages', 'Issue ages'), calculated: [{ id: 'daysOpen', label: 'Days open', formula: 'today() - created' }] };
    const v = visual('kpi', { values: [{ id: 'm1', op: 'avg', field: 'daysOpen' }] }, { dataset: 'ages', report: { ...emptyReport(), values: [{ id: 'm1', op: 'avg', field: 'daysOpen' }] } });
    const { data } = await show(v, (id) => (id === 'ages' ? ds : undefined));
    expect(typeof (data as KpiData).value).toBe('number');
    expect(autoTitle(v, schema, (id) => (id === 'ages' ? ds : undefined))).toBe('Average of Days open');
  });

  it('no request is rejected by the read-only gateway', () => {
    expect(gateway.log.all().filter((e) => e.outcome === 'rejected')).toEqual([]);
  });
});

describe('wells', () => {
  const fields = modelFieldMap(modelGroups(schema, emptyDataset('Issue')));

  it.each([
    [{ field: 'state', op: 'in', values: ['Draft', 'Active'] }, '(state = "Draft" or state = "Active")'],
    [{ field: 'state', op: 'notIn', values: ['Closed', '(empty)'] }, 'not (state = "Closed" or isEmpty(state))'],
    [{ field: 'state', op: 'in', values: [] }, undefined],
    [{ field: 'title', op: 'in', values: ['say "hi" \\'] }, '(title = "say \\"hi\\" \\\\")'],
    [{ field: 'dueDate', op: 'beforeToday' }, 'dueDate < today()'],
    [{ field: 'dueDate', op: 'after', value: '2026-01-31' }, 'dueDate > date("2026-01-31")'],
    [{ field: 'dueDate', op: 'after', value: '31-01-2026' }, undefined],
    [{ field: 'owner', op: 'empty' }, 'isEmpty(owner)'],
    [{ field: 'resolvedBy_state', op: 'notEmpty' }, 'not isEmpty(resolvedBy_state)'],
  ] as const)('filter %j → %s', (f, expected) => {
    expect(filterFormula(f as never, fields.get(f.field) as never)).toBe(expected);
  });

  it('numbers are summed, other fields counted; a click goes to a sensible well', () => {
    expect(defaultValueFor(fields.get('name'), 'm1')).toEqual({ id: 'm1', op: 'count' });
    expect(defaultValueFor(fields.get('resolvedBy_name'), 'm1')).toEqual({ id: 'm1', op: 'countDistinct', field: 'resolvedBy_name' });
    const mass = modelFieldMap(modelGroups(schema, emptyDataset('Item'))).get('mass');
    expect(defaultValueFor(mass, 'm2').op).toBe('sum');
    expect(smartWell('bar', emptyReport('Issue'), fields.get('state') as never)).toBe('axis');
    expect(smartWell('bar', { ...emptyReport('Issue'), axis: [{ field: 'state' }] }, fields.get('priority') as never)).toBe('legend');
    expect(smartWell('table', emptyReport('Issue'), fields.get('state') as never)).toBe('columns');
  });

  it('compiles to the visual the engine knows: dates by month, one value with a legend', () => {
    const v = visual('stackedBar', { axis: [{ field: 'created' }], legend: { field: 'priority' }, values: [{ id: 'a', op: 'count' }, { id: 'b', op: 'count', label: 'Again' }] });
    const c = compileReport(v, schema, none);
    expect(c.visual.groupBy).toEqual([{ field: 'created', bucket: 'month' }]);
    expect(c.visual.pivot).toEqual({ field: 'priority' });
    expect(c.visual.measures.map((m) => m.label)).toEqual(['Count of Issue']);
    expect(c.dataset?.related).toEqual([]);
  });

  it('only the related fields in use are fetched', () => {
    const c = compileReport(visual('bar', { axis: [{ field: 'resolvedBy_state' }], values: [{ id: 'm1', op: 'count' }] }), schema, none);
    expect(c.dataset?.related.map((r) => [r.id, r.output])).toEqual([['resolvedBy_state', 'each']]);
  });

  it('titles and hints', () => {
    const v = visual('bar', { axis: [{ field: 'resolvedBy_severity' }], legend: { field: 'priority' }, values: [{ id: 'm1', op: 'count' }] });
    expect(autoTitle(v, schema, none)).toBe('Count of Issue by Change Action › Severity and Priority');
    expect(reportHint(visual('bar', {}))).toBe('Drag a field to X-axis and Values.');
    expect(reportHint(visual('kpi', {}))).toMatch(/Values/);
    expect(reportHint(v)).toBeUndefined();
  });

  it('a field that no longer exists is reported, not ignored', () => {
    expect(compileReport(visual('bar', { axis: [{ field: 'gone' }] }), schema, none).problems).toEqual(['The field "gone" is not available any more']);
    expect(compileReport(visual('bar', {}, { report: emptyReport('Nope') }), schema, none).problems[0]).toMatch(/Unknown object type/);
    expect(compileReport(visual('bar', {}, { dataset: 'x', report: emptyReport() }), schema, none).problems[0]).toMatch(/Dataset "x" not found/);
  });
});

describe('saving report visuals', () => {
  const v = visual('stackedBar', {
    axis: [{ field: 'created', bucket: 'quarter' }],
    legend: { field: 'priority' },
    values: [{ id: 'm1', op: 'count', label: 'Issues' }],
    filters: [{ field: 'state', op: 'notIn', values: ['Closed'] }, { field: 'dueDate', op: 'after', value: '2026-01-01' }],
  });
  const board = { ...emptyBoard('b1', 'Report'), tabs: [{ id: 'tab1', name: 'Overview', visuals: [compileReport(v, schema, none).visual] }] };

  it('round-trips through a board file; an unfinished visual does not block saving', () => {
    const back = parseBoardsFile(serializeBoards([board], [])).boards[0];
    expect(back).toEqual(board);
    expect(describeBoard({ ...board, tabs: [{ id: 'tab1', name: 'x', visuals: [visual('bar', {})] }] }, () => undefined)).toEqual([]);
  });

  it.each([
    [{ op: 'eval' }, /op/],
    [{ filters: [{ field: 'state', op: 'drop' }] }, /op/],
    [{ values: [{ id: 'm1', op: 'count', field: 5 }] }, /field/],
    [{ columns: Array.from({ length: 31 }, () => 'x') }, /at most/],
  ])('refuses a bad report %j', (patch, re) => {
    const bad = { ...board, tabs: [{ id: 'tab1', name: 'x', visuals: [{ ...v, report: { ...v.report, ...(patch as object), ...('op' in patch ? { values: [{ id: 'm1', op: 'eval' }] } : {}) } }] }] };
    expect(() => parseBoard(JSON.parse(JSON.stringify(bad)))).toThrow(re);
  });

  it('a report on a saved dataset travels with that dataset, and follows a rename on import', () => {
    const ds = { ...emptyDataset('Issue', 'open', 'Open') };
    const onDs = { ...v, id: 'v2', dataset: 'open', report: { ...emptyReport(), values: [{ id: 'm1', op: 'count' as const }] } };
    const b = { ...board, tabs: [{ id: 'tab1', name: 'x', visuals: [v, onDs] }] };
    const file = parseBoardsFile(serializeBoards([b], [ds]));
    expect(file.datasets.map((d) => d.id)).toEqual(['open']);
    const r = mergeImport({ boards: [], datasets: [{ ...ds, name: 'Mine' }] }, file);
    expect(r.boards[0]?.tabs[0]?.visuals[1]?.dataset).toBe('open_2');
    expect(r.boards[0]?.tabs[0]?.visuals[0]?.dataset).toBe('');
  });
});
