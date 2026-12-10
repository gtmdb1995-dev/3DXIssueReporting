// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { createGateway } from '../../src/api/gateway';
import { parseBoard } from '../../src/config-store/boards';
import {
  applyFilters,
  compileReport,
  computeVisual,
  describeBoard,
  describeVisual,
  drillRows,
  emptyBoard,
  emptyReport,
  kpiStatus,
  loadSchema,
  OTHER_KEY,
  ROW_ID,
  runDataset,
  topN,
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

async function show(v: VisualDef) {
  const c = compileReport(v, schema, none);
  expect(c.problems).toEqual([]);
  const result = await runDataset(gateway, schema, c.dataset as DatasetDef, { today: TODAY, ...planned(v, c, schema, TODAY) });
  return { visual: c.visual, result, data: computeVisual(c.visual, result, { today: TODAY }) };
}
const count = [{ id: 'n', op: 'count' as const }];

describe('Top N and Other', () => {
  it('keeps the largest categories, largest first, and sums the rest into Other', async () => {
    const all = await show(visual('bar', { axis: [{ field: 'owner' }], values: count }));
    const top = await show(visual('bar', { axis: [{ field: 'owner' }], values: count }, { top: 3 }));
    const a = all.data as ChartData;
    const t = top.data as ChartData;
    expect(a.categories.length).toBeGreaterThan(4);
    expect(t.categories).toHaveLength(4);
    expect(t.categories[3]).toBe(OTHER_KEY);
    const vals = t.series[0]?.values as number[];
    expect(vals[0]).toBeGreaterThanOrEqual(vals[1] as number);
    expect(vals[1]).toBeGreaterThanOrEqual(vals[2] as number);
    const sum = (xs: readonly (number | null)[]) => xs.reduce<number>((s, x) => s + (x ?? 0), 0);
    expect(sum(vals)).toBe(sum(a.series[0]?.values ?? []));
    expect(t.otherKeys).toHaveLength(a.categories.length - 3);
  });

  it('a click on Other drills into exactly the objects of the folded categories', async () => {
    const { visual: v, result, data } = await show(visual('bar', { axis: [{ field: 'owner' }], values: count }, { top: 2 }));
    const chart = data as ChartData;
    const rows = drillRows(v, chart, result.fields, { category: OTHER_KEY }, TODAY);
    expect(rows.length).toBe(chart.series[0]?.values[2]);
    expect(rows.every((r) => chart.otherKeys?.includes(String(r.owner)))).toBe(true);
  });

  it('stacked bars keep every series; Other sums per series', async () => {
    const { data } = await show(visual('stackedBar', { axis: [{ field: 'owner' }], legend: { field: 'priority' }, values: count }, { top: 2 }));
    const chart = data as ChartData;
    expect(chart.categories).toHaveLength(3);
    expect(chart.series.length).toBeGreaterThan(1);
  });

  it('leaves Other empty for values that do not add up (average)', () => {
    const data = {
      kind: 'chart',
      chart: 'bar',
      rows: [],
      table: { columns: [], rows: [] },
      applied: [],
      skipped: [],
      categories: ['a', 'b', 'c'],
      categoryLabel: 'x',
      series: [{ id: 'm', label: 'm', measureId: 'm', values: [1, 3, 2] }],
    } as ChartData;
    const t = topN(data, 1, false);
    expect(t.categories).toEqual(['b', OTHER_KEY]);
    expect(t.series[0]?.values).toEqual([3, null]);
    expect(topN(data, 5)).toBe(data);
  });

  it('is checked: only for bar, stacked bar and donut, 1 to 50', () => {
    const fields = [{ id: 'state', label: 'State', dataType: 'enum' as const, source: 'attribute' as const }];
    const base: VisualDef = { id: 'v', title: 'v', kind: 'line', dataset: 'd', groupBy: [{ field: 'state' }], measures: [{ id: 'n', label: 'n', op: 'count' }], columns: [], size: 'l', top: 3 };
    expect(describeVisual(base, fields).join()).toContain('"Top" works on bar');
    expect(describeVisual({ ...base, kind: 'bar', top: 0 }, fields).join()).toContain('1 to 50');
    expect(describeVisual({ ...base, kind: 'bar', top: 5 }, fields)).toEqual([]);
  });
});

describe('KPI target', () => {
  it('lower is better: warning, then critical', () => {
    const t = { better: 'lower' as const, warning: 10, critical: 20 };
    expect(kpiStatus(5, t)).toBe('good');
    expect(kpiStatus(10, t)).toBe('warning');
    expect(kpiStatus(25, t)).toBe('critical');
    expect(kpiStatus('x', t)).toBeUndefined();
    expect(kpiStatus(5, { better: 'lower' })).toBeUndefined();
  });
  it('higher is better', () => {
    const t = { better: 'higher' as const, warning: 80, critical: 50 };
    expect(kpiStatus(90, t)).toBe('good');
    expect(kpiStatus(70, t)).toBe('warning');
    expect(kpiStatus(50, t)).toBe('critical');
  });
  it('the tile carries its status', async () => {
    const { data } = await show(visual('kpi', { values: count }, { target: { better: 'lower', warning: 1 } }));
    expect((data as KpiData).status).toBe('warning');
  });
  it('is checked: KPI only, levels in the right order', () => {
    const fields = [{ id: 'state', label: 'State', dataType: 'enum' as const, source: 'attribute' as const }];
    const kpi: VisualDef = { id: 'v', title: 'v', kind: 'kpi', dataset: 'd', groupBy: [], measures: [{ id: 'n', label: 'n', op: 'count' }], columns: [], size: 's' };
    expect(describeVisual({ ...kpi, target: { better: 'lower', warning: 20, critical: 10 } }, fields).join()).toContain('must come before');
    expect(describeVisual({ ...kpi, kind: 'table', measures: [], target: { better: 'lower' } }, fields).join()).toContain('KPI tiles only');
  });
});

describe('table highlights', () => {
  it('marks the cell of the rule field; critical wins over warning', async () => {
    const v = visual('table', { columns: ['name', 'state', 'dueDate'] }, {
      limit: 5000,
      highlights: [
        { field: 'dueDate', op: 'beforeToday', level: 'critical' },
        { field: 'dueDate', op: 'notEmpty', level: 'warning' },
        { field: 'priority', op: 'in', values: ['Urgent'], level: 'warning' },
      ],
    });
    const { data } = await show(v);
    const t = data as TableData;
    const due = t.table.columns.findIndex((c) => c.id === 'dueDate');
    const rows = t.lineRows ?? [];
    rows.forEach((r, i) => {
      const cell = t.levels?.[i]?.[due];
      const dueDate = r.dueDate as string | null;
      expect(cell).toBe(dueDate === null ? null : dueDate < TODAY ? 'critical' : 'warning');
      // priority is not a column: its rule marks the first cell
      expect(t.levels?.[i]?.[0]).toBe(r.priority === 'Urgent' ? 'warning' : null);
    });
  });
  it('fetches related fields that only a highlight uses', () => {
    const v = visual('table', { columns: ['name'] }, { highlights: [{ field: 'resolvedBy_state', op: 'empty', level: 'warning' }] });
    const c = compileReport(v, schema, none);
    expect(c.problems).toEqual([]);
    expect(c.dataset?.related.map((r) => r.id)).toContain('resolvedBy_state');
  });
  it('is checked: tables only, known fields', () => {
    const fields = [{ id: 'state', label: 'State', dataType: 'enum' as const, source: 'attribute' as const }];
    const t: VisualDef = { id: 'v', title: 'v', kind: 'table', dataset: 'd', groupBy: [], measures: [], columns: [], size: 'xl' };
    expect(describeVisual({ ...t, highlights: [{ field: 'nope', op: 'empty', level: 'warning' }] }, fields).join()).toContain('unknown field "nope"');
  });
});

describe('drill-through', () => {
  it('a filter on the object id keeps exactly those objects, in any dataset', () => {
    const rows = [{ [ROW_ID]: 'a', x: 1 }, { [ROW_ID]: 'b', x: 2 }, { [ROW_ID]: 'a', x: 3 }];
    const r = applyFilters(rows, [], [{ field: ROW_ID, values: ['a'] }]);
    expect(r.rows.map((x) => x.x)).toEqual([1, 3]);
    expect(r.skipped).toEqual([]);
  });
  it('the target tab must exist and differ from the own tab', () => {
    const b = emptyBoard('b');
    const v: VisualDef = { ...visual('kpi', { values: count }), drillTo: 'tab9' };
    const board = { ...b, tabs: [{ ...b.tabs[0], id: 'tab1', name: 'A', visuals: [v] }] } as typeof b;
    expect(describeBoard(board, () => []).join()).toContain('drills through to a tab that does not exist');
    const ok = { ...board, tabs: [...board.tabs, { id: 'tab9', name: 'B', visuals: [] }] };
    expect(describeBoard(ok, () => [])).toEqual([]);
  });
});

describe('board files keep the new settings', () => {
  it('round-trips drillTo, top, target and highlights, and rejects bad values', () => {
    const v = {
      ...visual('bar', { axis: [{ field: 'owner' }], values: count }),
      drillTo: 'tab2',
      top: 5,
      target: { better: 'lower', warning: 1, critical: 2 },
      highlights: [{ field: 'dueDate', op: 'beforeToday', level: 'critical' }],
    };
    const raw = { ...emptyBoard('b'), tabs: [{ id: 'tab1', name: 'A', visuals: [v] }] };
    const parsed = parseBoard(JSON.parse(JSON.stringify(raw)));
    expect(parsed.tabs[0]?.visuals[0]).toEqual(v);
    const bad = (patch: object) => () => parseBoard({ ...raw, tabs: [{ id: 'tab1', name: 'A', visuals: [{ ...v, ...patch }] }] });
    expect(bad({ top: 2.5 })).toThrow('whole number');
    expect(bad({ target: { better: 'sideways' } })).toThrow();
    expect(bad({ highlights: [{ field: 'x', op: 'empty', level: 'red' }] })).toThrow();
  });
});
