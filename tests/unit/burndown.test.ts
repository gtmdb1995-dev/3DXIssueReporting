// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { createGateway } from '../../src/api/gateway';
import { DataStore } from '../../src/api/transports/offline/store';
import { generateDataSet, type DataObject } from '../../src/api/transports/offline/synthetic/generate';
import { parseBoardsFile, serializeBoards } from '../../src/config-store/boards';
import {
  bucketEnd,
  compileReport,
  computeVisual,
  defaultBurndown,
  describeVisual,
  drillRows,
  emptyBoard,
  emptyDataset,
  emptyReport,
  loadSchema,
  modelFieldMap,
  modelGroups,
  reportHint,
  runDataset,
  timeline,
  ROW_ID,
  type ChartData,
  type DatasetDef,
  type ReportSpec,
  type VisualDef,
} from '../../src/engine';

const TODAY = '2026-12-01';
const gateway = createGateway({ asOf: TODAY, seed: 1, transport: 'offline' });
const schema = await loadSchema();
const store = new DataStore(generateDataSet({ asOf: TODAY, seed: 1 }));
const a = (o: DataObject, k: string) => o.attributes[k] ?? null;
const none = () => undefined;
const issues = store.list('Issue');

const burndown = (report: Partial<ReportSpec>, extra: Partial<VisualDef> = {}): VisualDef => ({
  id: 'b1',
  title: 'Burn down',
  kind: 'burndown',
  dataset: '',
  groupBy: [],
  measures: [],
  columns: [],
  size: 'xl',
  report: { ...emptyReport('Issue'), ...report },
  burndown: { start: 'created', end: 'closedDate', bucket: 'week' },
  ...extra,
});

async function show(v: VisualDef) {
  const c = compileReport(v, schema, none);
  expect(c.problems).toEqual([]);
  const result = await runDataset(gateway, schema, c.dataset as DatasetDef, { today: TODAY, allAttributes: true });
  const data = computeVisual(c.visual, result, { today: TODAY }) as ChartData;
  return { visual: c.visual, result, data };
}
const openOn = (o: DataObject, day: string) => (a(o, 'created') as string) <= day && (a(o, 'closedDate') === null || (a(o, 'closedDate') as string) > day);

describe('time line helpers', () => {
  it('give the last day of a period', () => {
    expect(bucketEnd('2026-02', 'month')).toBe('2026-02-28');
    expect(bucketEnd('2024-02', 'month')).toBe('2024-02-29');
    expect(bucketEnd('2026-Q4', 'quarter')).toBe('2026-12-31');
    expect(bucketEnd('2026', 'year')).toBe('2026-12-31');
    expect(bucketEnd('2026-W01', 'week')).toBe('2026-01-04');
    expect(bucketEnd('2026-W49', 'week')).toBe('2026-12-06');
    expect(bucketEnd('2026-11-30', 'day')).toBe('2026-11-30');
  });

  it('list every period, gaps included', () => {
    expect(timeline('2026-01-30', '2026-04-02', 'month')).toEqual(['2026-01', '2026-02', '2026-03', '2026-04']);
    expect(timeline('2025-12-29', '2026-01-12', 'week')).toEqual(['2026-W01', '2026-W02', '2026-W03']);
  });
});

describe('burn down', () => {
  it('counts what was still open at the end of each week, up to today', async () => {
    const { data } = await show(burndown({}));
    expect(data.chart).toBe('line');
    expect(data.categories.at(-1)).toBe('2026-W49');
    expect(data.series).toHaveLength(1);
    const values = data.series[0]?.values ?? [];
    data.categories.forEach((week, i) => {
      const end = bucketEnd(week, 'week') < TODAY ? bucketEnd(week, 'week') : TODAY;
      expect(values[i]).toBe(issues.filter((o) => openOn(o, end)).length);
    });
    // The last point is what is open today.
    expect(values.at(-1)).toBe(issues.filter((o) => a(o, 'state') !== 'Closed').length);
  });

  it('draws one line per context, through the Issue → Context relationship', async () => {
    const { data } = await show(burndown({ legend: { field: 'issueContext_name' } }));
    const contexts = store.list('Context').map((c) => a(c, 'name') as string);
    expect(data.series.map((s) => s.pivotKey).sort()).toEqual([...contexts].sort());
    for (const s of data.series) {
      const mine = issues.filter((o) => store.related(o.id, 'issueContext').some((c) => a(c, 'name') === s.pivotKey));
      expect(s.values.at(-1)).toBe(mine.filter((o) => openOn(o, TODAY)).length);
    }
  });

  it('filters (e.g. state) narrow what it counts', async () => {
    const { data } = await show(burndown({ filters: [{ field: 'state', op: 'in', values: ['Active'] }] }));
    expect(data.series[0]?.values.at(-1)).toBe(issues.filter((o) => a(o, 'state') === 'Active').length);
  });

  it('a click lists the objects still open at the end of that period', async () => {
    const { visual, result, data } = await show(burndown({ legend: { field: 'issueContext_name' } }));
    const s = data.series[0];
    const week = data.categories[data.categories.length - 10] as string;
    const rows = drillRows(visual, data, result.fields, { category: week, measureId: 'open', pivotKey: s?.pivotKey }, TODAY);
    expect(rows).toHaveLength(s?.values[data.categories.indexOf(week)] ?? -1);
    expect(new Set(rows.map((r) => r[ROW_ID])).size).toBe(rows.length);
  });

  it('can start later and go per month', async () => {
    const { data } = await show(burndown({}, { burndown: { start: 'created', end: 'closedDate', bucket: 'month', from: '2026-06-15' } }));
    expect(data.categories).toEqual(['2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12']);
  });

  it('picks start and done dates by itself, and needs them', () => {
    const fields = (c: string) => modelFieldMap(modelGroups(schema, emptyDataset(c, 'r', c)));
    expect(defaultBurndown(fields('Issue'))).toEqual({ start: 'created', end: 'closedDate', bucket: 'week' });
    expect(defaultBurndown(fields('ChangeAction'))).toEqual({ start: 'created', end: 'completedDate', bucket: 'week' });
    expect(defaultBurndown(fields('Item'))).toBeUndefined();
    const { burndown: _b, ...without } = burndown({});
    void _b;
    expect(reportHint(without)).toMatch(/starts/);
    const c = compileReport(burndown({}, { burndown: { start: 'created', end: 'title' } }), schema, none);
    const run = { fields: [{ id: 'created', label: 'Created', dataType: 'date' as const, source: 'attribute' as const }, { id: 'title', label: 'Title', dataType: 'string' as const, source: 'attribute' as const }] };
    expect(describeVisual(c.visual, run.fields).join()).toMatch(/not a date/);
  });

  it('is kept in a board file', () => {
    const board = { ...emptyBoard('b', 'B'), tabs: [{ id: 't', name: 'T', visuals: [burndown({ legend: { field: 'issueContext_name' } })] }] };
    const [back] = parseBoardsFile(serializeBoards([board], [])).boards;
    expect(back?.tabs[0]?.visuals[0]?.burndown).toEqual({ start: 'created', end: 'closedDate', bucket: 'week' });
  });
});

describe('contexts and milestone reviews in the synthetic data', () => {
  it('every Issue and Change Action has one context of a known type; an Issue shares the context of its Change Action', () => {
    const types = new Set(store.list('Context').map((c) => a(c, 'contextType')));
    expect(types).toEqual(new Set(['DSKSystem', 'Design Space Reference', 'Manufacturing Space Reference']));
    for (const o of [...issues, ...store.list('ChangeAction')]) {
      expect(store.related(o.id, o.concept === 'Issue' ? 'issueContext' : 'changeContext')).toHaveLength(1);
    }
    for (const o of issues) {
      for (const ca of store.related(o.id, 'resolvedBy')) {
        expect(store.related(o.id, 'issueContext')[0]?.id).toBe(store.related(ca.id, 'changeContext')[0]?.id);
      }
    }
  });

  it('Issues carry PDR or CDR as Milestone Review, some none yet', () => {
    const values = new Set(issues.map((o) => a(o, 'milestoneReview')));
    expect(values).toEqual(new Set(['PDR', 'CDR', null]));
  });
});
