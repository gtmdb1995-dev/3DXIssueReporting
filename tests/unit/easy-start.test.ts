// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { createGateway } from '../../src/api/gateway';
import { DataStore } from '../../src/api/transports/offline/store';
import { generateDataSet, type DataObject } from '../../src/api/transports/offline/synthetic/generate';
import {
  compileReport,
  computeVisual,
  emptyDataset,
  emptyReport,
  filterFormula,
  friendlyPath,
  isQuickFilterOn,
  loadSchema,
  modelFieldMap,
  modelGroups,
  QUESTIONS,
  questionsFor,
  quickFiltersFor,
  reportHint,
  runDataset,
  toggleQuickFilter,
  visualFromQuestion,
  type ChartData,
  type DatasetDef,
  type KpiData,
  type Question,
  type QuickFilter,
  type ReportSpec,
  type TableData,
  type VisualDef,
} from '../../src/engine';

/** The parts that make the widget usable without report-building experience. */
const TODAY = '2026-12-01';
const gateway = createGateway({ asOf: TODAY, seed: 1, transport: 'offline' });
const schema = await loadSchema();
const store = new DataStore(generateDataSet({ asOf: TODAY, seed: 1 }));
const a = (o: DataObject, k: string) => o.attributes[k] ?? null;
const none = () => undefined;
const issues = store.list('Issue');
const cas = store.list('ChangeAction');
const day = (s: string) => Date.parse(`${s}T00:00:00Z`) / 86_400_000;

async function show(v: VisualDef) {
  const c = compileReport(v, schema, none);
  expect(c.problems).toEqual([]);
  const result = await runDataset(gateway, schema, c.dataset as DatasetDef, { today: TODAY, allAttributes: true });
  return computeVisual(c.visual, result, { today: TODAY });
}
const fieldsOf = (concept: string) => modelFieldMap(modelGroups(schema, emptyDataset(concept, 'r', concept)));

describe('start from a question', () => {
  it('offers every question on the built-in schema, each a finished visual', () => {
    expect(questionsFor(schema).map((q) => q.id)).toEqual(QUESTIONS.map((q) => q.id));
    for (const q of QUESTIONS) {
      const v = visualFromQuestion(q, 'v1');
      expect(v.title).toBe(q.text);
      expect(reportHint(v)).toBeUndefined();
    }
  });

  it('leaves out questions whose fields this platform does not have', () => {
    const lean = { ...schema, concepts: schema.concepts.map((c) => (c.name === 'Issue' ? { ...c, attributes: c.attributes.filter((x) => x.name !== 'owner') } : c)) };
    const ids = questionsFor(lean).map((q) => q.id);
    expect(ids).not.toContain('overdueIssuesByOwner');
    expect(ids).toContain('openIssues');
  });

  const open = (o: DataObject) => !['Closed', 'Complete'].includes(a(o, 'state') as string);
  const overdue = (o: DataObject) => open(o) && day(a(o, 'dueDate') as string) < day(TODAY);
  const q = (id: string) => QUESTIONS.find((x) => x.id === id) as Question;

  it('gives the same numbers as counting the data directly', async () => {
    expect(((await show(visualFromQuestion(q('openIssues'), 'v'))) as KpiData).value).toBe(issues.filter(open).length);

    const byOwner = (await show(visualFromQuestion(q('overdueIssuesByOwner'), 'v'))) as ChartData;
    const total = (byOwner.series[0]?.values ?? []).reduce<number>((sum, n) => sum + (n ?? 0), 0);
    expect(total).toBe(issues.filter(overdue).length);

    const late = (await show(visualFromQuestion(q('lateCaList'), 'v'))) as TableData;
    expect(late.table.rows).toHaveLength(cas.filter(overdue).length);
  });

  it('"no Change Action yet" lists exactly the open Issues without one', async () => {
    const data = (await show(visualFromQuestion(q('issuesWithoutCa'), 'v'))) as TableData;
    const expected = issues.filter((o) => open(o) && store.related(o.id, 'resolvedBy').length === 0).map((o) => a(o, 'name'));
    expect(data.table.rows.map((r) => r[0]).sort()).toEqual([...expected].sort());
    expect(expected.length).toBeGreaterThan(0);
  });
});

describe('one-click filters', () => {
  const issueChips = quickFiltersFor(fieldsOf('Issue'));
  const chip = (id: string) => issueChips.find((c) => c.id === id) as QuickFilter;

  it('offers the chips that fit the object type', () => {
    expect(issueChips.map((c) => c.id)).toEqual(['open', 'overdue', 'highPriority', 'recent']);
    expect(quickFiltersFor(fieldsOf('ChangeAction')).map((c) => c.id)).toEqual(['open', 'overdue', 'recent']);
    // Items have no "done" state, no due date and no creation date in the model.
    expect(quickFiltersFor(fieldsOf('Item'))).toEqual([]);
  });

  it('switches on and off; "Only overdue" off keeps "Only open" when that is on', () => {
    let spec: ReportSpec = emptyReport('Issue');
    spec = { ...spec, filters: toggleQuickFilter(spec, chip('open'), issueChips) };
    spec = { ...spec, filters: toggleQuickFilter(spec, chip('overdue'), issueChips) };
    expect(spec.filters).toHaveLength(2);
    expect(isQuickFilterOn(spec, chip('open')) && isQuickFilterOn(spec, chip('overdue'))).toBe(true);
    spec = { ...spec, filters: toggleQuickFilter(spec, chip('overdue'), issueChips) };
    expect(spec.filters).toEqual(chip('open').filters);
    spec = { ...spec, filters: toggleQuickFilter(spec, chip('open'), issueChips) };
    expect(spec.filters).toEqual([]);
  });

  it('"Only overdue" also lights "Only open", which stays on when "Only overdue" goes off', () => {
    let spec: ReportSpec = emptyReport('Issue');
    spec = { ...spec, filters: toggleQuickFilter(spec, chip('overdue'), issueChips) };
    expect(isQuickFilterOn(spec, chip('open'))).toBe(true);
    spec = { ...spec, filters: toggleQuickFilter(spec, chip('overdue'), issueChips) };
    expect(spec.filters).toEqual(chip('open').filters);
  });

  it('"Only open" off takes "Only overdue" with it, and leaves other chips alone', () => {
    let spec: ReportSpec = emptyReport('Issue');
    for (const id of ['overdue', 'highPriority']) spec = { ...spec, filters: toggleQuickFilter(spec, chip(id), issueChips) };
    spec = { ...spec, filters: toggleQuickFilter(spec, chip('open'), issueChips) };
    expect(spec.filters).toEqual(chip('highPriority').filters);
  });

  it('"Created in the last 30 days" counts from 30 days ago up to today', async () => {
    const v: VisualDef = { ...visualFromQuestion(QUESTIONS[0] as Question, 'v'), report: { ...emptyReport('Issue'), values: [{ id: 'm1', op: 'count' }], filters: [...chip('recent').filters] } };
    const n = ((await show(v)) as KpiData).value;
    expect(n).toBe(issues.filter((o) => day(TODAY) - day(a(o, 'created') as string) <= 30 && day(a(o, 'created') as string) <= day(TODAY)).length);
    expect(n).toBeGreaterThan(0);
  });

  it('"last N days" needs a whole number', () => {
    const f = { id: 'created', dataType: 'date' as const };
    expect(filterFormula({ field: 'created', op: 'lastDays', value: '7' }, f)).toBe('(created >= today() - 7 and created <= today())');
    expect(filterFormula({ field: 'created', op: 'lastDays', value: '' }, f)).toBeUndefined();
    expect(filterFormula({ field: 'created', op: 'lastDays', value: '1.5' }, f)).toBeUndefined();
    expect(filterFormula({ field: 'created', op: 'lastDays', value: '-3' }, f)).toBeUndefined();
  });
});

describe('related fields in plain words', () => {
  it('says how each related object is reached', () => {
    const groups = modelGroups(schema, emptyDataset('Issue', 'r', 'Issue'));
    const text = Object.fromEntries(groups.map((g) => [g.key || 'root', g.friendly]));
    expect(text.root).toBe('Issue');
    expect(Object.values(text)).toContain('Change Action that resolves the Issue');
    expect(Object.values(text)).toContain('Item the Issue is reported against');
    expect(Object.values(text)).toContain('Item changed by the Change Action that resolves the Issue');
  });

  it('works backwards too, from a Change Action', () => {
    expect(friendlyPath(schema, 'ChangeAction', [{ relationship: 'resolvedBy', direction: 'in' }])).toBe('Issue resolved by the Change Action');
    expect(friendlyPath(schema, 'ChangeAction', [{ relationship: 'affectedItem', direction: 'out' }])).toBe('Item changed by the Change Action');
  });
});

describe('next-step hints', () => {
  it('say what to do next in plain words', () => {
    const v = (kind: VisualDef['kind'], report: Partial<ReportSpec>): VisualDef => ({ ...visualFromQuestion(QUESTIONS[0] as Question, 'v'), kind, report: { ...emptyReport('Issue'), ...report } });
    expect(reportHint(v('bar', {}))).toBe('Next: pick what to group by, e.g. Maturity State and what to show, e.g. "Count".');
    expect(reportHint(v('table', {}))).toBe('Next: pick the columns of the list (click fields on the right).');
    expect(reportHint(v('bar', { axis: [{ field: 'state' }], values: [{ id: 'm1', op: 'count' }] }))).toBeUndefined();
  });
});
