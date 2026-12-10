// @vitest-environment node
/**
 * Index-only reading, classification attributes, and the load a report puts on the platform.
 * Counts are checked against the synthetic store directly, so the cheaper way of reading must
 * give exactly the same numbers.
 */
import { describe, expect, it } from 'vitest';
import { createGateway } from '../../src/api/gateway';
import { DataStore } from '../../src/api/transports/offline/store';
import { generateDataSet } from '../../src/api/transports/offline/synthetic/generate';
import type { ApiRequest, ApiResponse } from '../../src/api/types';
import {
  CachedReader,
  compileReport,
  computeVisual,
  DatasetError,
  describeDataset,
  emptyDataset,
  emptyReport,
  loadSchema,
  modelFieldId,
  newBudget,
  planBoard,
  pushdownFilter,
  readClassifications,
  runDataset,
  runQuery,
  type DatasetDef,
  type DatasetResult,
  type KpiData,
  type Reader,
  type VisualDef,
} from '../../src/engine';
import { demoBoard } from '../../src/ui/demo-board';
import { planned } from './plan-helper';

const TODAY = '2026-12-01';
const store = new DataStore(generateDataSet({ asOf: TODAY, seed: 1 }));
const fresh = () => createGateway({ asOf: TODAY, seed: 1, transport: 'offline' });
const schema = await loadSchema(fresh());
const sent = (r: Reader) => r.log.all().filter((e) => e.outcome === 'ok');
const perObjectReads = (r: Reader) => sent(r).filter((e) => e.path.endsWith('/classification'));

describe('only indexed data', () => {
  it('the schema the widget uses has no attribute that is neither indexed nor a classification attribute', () => {
    const issue = schema.concepts.find((c) => c.name === 'Issue');
    expect(issue?.attributes.map((a) => a.name)).not.toContain('description');
    expect(issue?.attributes.map((a) => a.name)).toContain('defectCode');
    for (const c of schema.concepts) for (const a of c.attributes) expect(a.indexed === true || !!a.classification, `${c.name}.${a.name}`).toBe(true);
  });

  it('a search filter or sort on an attribute that is not indexed is a dataset problem, not a request', () => {
    const { errors } = describeDataset({ ...emptyDataset('Issue'), filter: { attribute: 'defectCode', op: 'eq', value: 'DIM' } }, schema);
    expect(errors.join()).toMatch(/not indexed/);
    const sorted = describeDataset({ ...emptyDataset('Item'), orderBy: { attribute: 'coating', direction: 'asc' } }, schema);
    expect(sorted.errors.join()).toMatch(/not indexed/);
  });

  it('a row view without chosen columns fetches every indexed attribute, but no classification attribute that needs a database read', async () => {
    const gw = fresh();
    const r = await runDataset(gw, schema, emptyDataset('Item'), { today: TODAY });
    expect(r.fetchedAttributes).toContain('materialGrade');
    expect(r.fetchedAttributes).not.toContain('coating');
    expect(perObjectReads(gw)).toEqual([]);
  });
});

describe('classification attributes', () => {
  const issues = store.list('Issue');

  it('are read per object only when used, and give the stored values (null without the class)', async () => {
    const gw = fresh();
    const def: DatasetDef = { ...emptyDataset('Issue'), groupBy: [{ field: 'defectCode' }], measures: [{ id: 'n', label: 'n', op: 'count' }] };
    const r = await runDataset(gw, schema, def, { today: TODAY });
    const expected = new Map<string, number>();
    for (const o of issues) {
      const k = (o.attributes.defectCode as string | undefined) ?? '(empty)';
      expected.set(k, (expected.get(k) ?? 0) + 1);
    }
    expect(new Map(r.table.rows.map((row) => [row[0] === null ? '(empty)' : String(row[0]), Number(row[1])]))).toEqual(expected);
    expect(perObjectReads(gw)).toHaveLength(issues.length);
  });

  it('an indexed classification attribute comes with the search, without database reads', async () => {
    const gw = fresh();
    const def: DatasetDef = { ...emptyDataset('Item'), groupBy: [{ field: 'materialGrade' }], measures: [{ id: 'n', label: 'n', op: 'count' }] };
    await runDataset(gw, schema, def, { today: TODAY });
    expect(perObjectReads(gw)).toEqual([]);
  });

  it('work on related objects too: Issues by the coating of the item they are reported against', async () => {
    const gw = fresh();
    const field = modelFieldId([{ relationship: 'reportedAgainst', direction: 'out' }], 'coating');
    const v: VisualDef = {
      id: 'v',
      title: 't',
      kind: 'bar',
      dataset: '',
      groupBy: [],
      measures: [],
      columns: [],
      size: 'm',
      report: { ...emptyReport('Issue'), axis: [{ field }], values: [{ id: 'm1', op: 'count' }] },
    };
    const c = compileReport(v, schema, () => undefined);
    expect(c.problems).toEqual([]);
    const result = await runDataset(gw, schema, c.dataset as DatasetDef, { today: TODAY, ...planned(v, c, schema, TODAY) });
    const data = computeVisual(c.visual, result, { today: TODAY });
    expect(data.kind).toBe('chart');
    // Each Issue counts once per coating of its items; check one coating against the store.
    const galvanized = issues.filter((o) => store.related(o.id, 'reportedAgainst').some((i) => i.attributes.coating === 'Galvanized')).length;
    const chart = data as Extract<typeof data, { kind: 'chart' }>;
    const at = chart.categories.indexOf('Galvanized');
    expect(chart.series[0]?.values[at]).toBe(galvanized);
    // Only items were read, each once.
    const readIds = perObjectReads(gw).map((e) => e.path);
    expect(new Set(readIds).size).toBe(readIds.length);
    expect(readIds.every((p) => p.includes('/Item/'))).toBe(true);
  });

  it('stop with a clear message above the read limit, before any read is sent', async () => {
    const gw = fresh();
    const budget = newBudget(10);
    await expect(readClassifications(gw, schema, 'Issue', issues.map((o) => o.id), ['defectCode'], budget)).rejects.toThrow(/Add a filter/);
    expect(perObjectReads(gw)).toEqual([]);
    const def: DatasetDef = { ...emptyDataset('Issue'), columns: ['name', 'defectCode'] };
    await expect(runDataset(fresh(), schema, def, { today: TODAY, budget: newBudget(10) })).rejects.toBeInstanceOf(DatasetError);
  });

  it('Explore: chosen classification attributes are read after the search; filters stay on the index', async () => {
    const gw = fresh();
    const r = await runQuery(gw, schema, { concept: 'Issue', select: ['name', 'defectCode'], filter: { attribute: 'state', op: 'eq', value: 'Active' } });
    const active = issues.filter((o) => o.attributes.state === 'Active');
    expect(r.rows).toHaveLength(active.length);
    for (const row of r.rows) expect(row.attributes.defectCode ?? undefined).toBe(store.get(row.id)?.attributes.defectCode);
    expect(perObjectReads(gw)).toHaveLength(active.length);
  });
});

describe('request cache', () => {
  const request: ApiRequest = { method: 'GET', service: '3dspace', path: 'TODO_VERIFY/types', purpose: 'a' };

  it('answers the same question once within its time, and again after it or after clear()', async () => {
    let t = 0;
    const gw = fresh();
    const cache = new CachedReader(gw, { ttlMs: 1000, now: () => t });
    await cache.send(request);
    await cache.send({ ...request, purpose: 'other text, same question' });
    expect(sent(gw)).toHaveLength(1);
    expect(cache.hits).toBe(1);
    t = 1000;
    await cache.send(request);
    expect(sent(gw)).toHaveLength(2);
    cache.clear();
    await cache.send(request);
    expect(sent(gw)).toHaveLength(3);
  });

  it('does not keep failed answers', async () => {
    let calls = 0;
    const failing: Reader = {
      log: fresh().log,
      send: async (): Promise<ApiResponse> => {
        calls += 1;
        return { status: 500, body: { error: 'x' } };
      },
    };
    const cache = new CachedReader(failing, { ttlMs: 60_000 });
    await cache.send(request);
    await cache.send(request);
    expect(calls).toBe(2);
  });
});

describe('board plan', () => {
  const board = demoBoard(schema);
  const visuals = board.tabs.flatMap((t) => t.visuals);
  const compiled = visuals.map((v) => ({ v, c: compileReport(v, schema, () => undefined) }));
  const sources = new Map<string, { key: string; def: DatasetDef; stored: VisualDef[]; views: VisualDef[] }>();
  for (const { v, c } of compiled) {
    const key = JSON.stringify(c.dataset);
    const e = sources.get(key) ?? { key, def: c.dataset as DatasetDef, stored: [], views: [] };
    e.stored.push(v);
    e.views.push(c.visual);
    sources.set(key, e);
  }
  const plan = planBoard([...sources.values()], schema, ['owner'], TODAY);

  it('shares one search per kind of object, with only the fields that are used', () => {
    const searches = new Set([...plan.runs.values()].map((r) => JSON.stringify(r.search)));
    expect(searches.size).toBe(2); // Issue and Change Action
    for (const r of plan.runs.values()) {
      if (r.search?.select.includes('priority')) expect(r.search.select).toContain('owner'); // board filter (Issues have an owner)
      expect(r.search?.select.length).toBeLessThan(10);
    }
  });

  it('puts the visuals’ filters into the search only when every visual of that kind has one', () => {
    // The Issue visuals include "Issues created per month" without a filter: no Issue filter.
    const issue = [...plan.runs.values()].find((r) => r.search?.select.includes('priority'));
    expect(issue?.search?.filter).toBeUndefined();
    const two = planBoard(
      [...sources.values()].map((s) => ({ ...s, stored: s.stored.filter((v) => (v.report?.filters.length ?? 0) > 0) })).filter((s) => s.stored.length > 0),
      schema,
      [],
      TODAY,
    );
    const withFilter = [...two.runs.values()].filter((r) => r.search?.filter);
    expect(withFilter.length).toBeGreaterThan(0);
  });

  it('pushdownFilter means the same as the visual filter, and leaves out what the index cannot answer', () => {
    expect(pushdownFilter([{ field: 'state', op: 'notIn', values: ['Closed'] }], schema, 'Issue', TODAY)).toEqual({ attribute: 'state', op: 'neq', value: 'Closed' });
    expect(pushdownFilter([{ field: 'dueDate', op: 'beforeToday' }], schema, 'Issue', TODAY)).toEqual({ attribute: 'dueDate', op: 'lt', value: TODAY });
    expect(pushdownFilter([{ field: 'state', op: 'in', values: ['Active', '(empty)'] }], schema, 'Issue', TODAY)).toEqual({
      combine: 'or',
      items: [
        { attribute: 'state', op: 'in', value: ['Active'] },
        { attribute: 'state', op: 'isEmpty' },
      ],
    });
    // Not indexed, or on a related object: not in the search (the widget still applies it).
    expect(pushdownFilter([{ field: 'defectCode', op: 'in', values: ['DIM'] }], schema, 'Issue', TODAY)).toBeNull();
    expect(pushdownFilter([{ field: 'resolvedBy_state', op: 'in', values: ['Draft'] }], schema, 'Issue', TODAY)).toBeNull();
  });

  it('filtered search gives the same numbers as the unfiltered one', async () => {
    for (const { v, c } of compiled) {
      if (!v.report?.filters.length) continue;
      const own = planned(v, c, schema, TODAY);
      expect(own.search?.filter, v.title).toBeDefined();
      const a = computeVisual(c.visual, await runDataset(fresh(), schema, c.dataset as DatasetDef, { today: TODAY, ...own }), { today: TODAY });
      const { search: _s, ...unfiltered } = own;
      void _s;
      const b = computeVisual(c.visual, await runDataset(fresh(), schema, c.dataset as DatasetDef, { today: TODAY, ...unfiltered }), { today: TODAY });
      expect(a, v.title).toEqual(b);
    }
  });
});

describe('load of the demo report', () => {
  it('opening every tab takes a few dozen calls, not over a thousand, and no per-object database reads', async () => {
    const gw = fresh();
    const cache = new CachedReader(gw, { ttlMs: 60_000 });
    const board = demoBoard(schema);
    const compiled = board.tabs.flatMap((t) => t.visuals).map((v) => ({ v, c: compileReport(v, schema, () => undefined) }));
    const sources = new Map<string, { key: string; def: DatasetDef; stored: VisualDef[]; views: VisualDef[] }>();
    for (const { v, c } of compiled) {
      const key = JSON.stringify(c.dataset);
      const e = sources.get(key) ?? { key, def: c.dataset as DatasetDef, stored: [], views: [] };
      e.stored.push(v);
      e.views.push(c.visual);
      sources.set(key, e);
    }
    const plan = planBoard([...sources.values()], schema, board.filters.map((f) => f.field), TODAY);
    const results = new Map<string, DatasetResult>();
    for (const s of sources.values()) {
      const o = plan.runs.get(s.key);
      results.set(s.key, await runDataset(cache, schema, s.def, { today: TODAY, ...(o ? { extraFields: o.extraFields, ...(o.search ? { search: o.search } : {}) } : {}) }));
    }
    const calls = sent(gw).length;
    // Before: 1,254 calls (18 searches and 1,236 per-object reads).
    expect(calls).toBeLessThan(60);
    expect(sent(gw).every((e) => e.method === 'POST')).toBe(true);

    // Same numbers as before.
    const open = store.list('Issue').filter((o) => o.attributes.state !== 'Closed').length;
    const kpi = compiled.find(({ v }) => v.title === 'Open Issues');
    if (!kpi) throw new Error('fixture');
    const data = computeVisual(kpi.c.visual, results.get(JSON.stringify(kpi.c.dataset)) as DatasetResult, { today: TODAY }) as KpiData;
    expect(data.value).toBe(open);

    // Opening it again within the cache time sends nothing.
    for (const s of sources.values()) {
      const o = plan.runs.get(s.key);
      await runDataset(cache, schema, s.def, { today: TODAY, ...(o ? { extraFields: o.extraFields, ...(o.search ? { search: o.search } : {}) } : {}) });
    }
    expect(sent(gw).length).toBe(calls);
  });
});
