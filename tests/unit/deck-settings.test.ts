import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createGateway } from '../../src/api/gateway';
import { DataStore } from '../../src/api/transports/offline/store';
import { generateDataSet } from '../../src/api/transports/offline/synthetic/generate';
import { parseBoard, parseBoardsFile } from '../../src/config-store/boards';
import { DatasetFileError } from '../../src/config-store/datasets';
import { computeVisual, describeBoard, describeDeck, loadSchema, runDataset, type BoardDef, type DatasetResult, type KpiData, type TableData, type VisualDef } from '../../src/engine';
import { boardSlides, type DeckVisual } from '../../src/export';

const TODAY = '2026-06-15';
const read = (name: string) => parseBoardsFile(readFileSync(join(__dirname, '../../config/reports', name), 'utf8'));
const def = (id: string, kind: VisualDef['kind']): VisualDef => ({ id, kind, title: id, dataset: 'd', groupBy: [], measures: [], columns: [], size: 'm' });
const board = (deck: BoardDef['deck']): BoardDef => ({
  schemaVersion: 1,
  id: 'b',
  name: 'B',
  filters: [],
  tabs: [{ id: 't1', name: 'One', visuals: [def('k', 'kpi'), def('list', 'table'), def('chart', 'bar')] }],
  ...(deck ? { deck } : {}),
});
const texts = (s: ReturnType<typeof boardSlides>[number]) =>
  s.shapes.flatMap((x) => (x.kind === 'text' ? x.paras.map((p) => p.text) : x.kind === 'table' ? [...x.header, ...x.rows.flat().map((c) => c.text)] : [])).join(' | ');
const titleOf = (s: ReturnType<typeof boardSlides>[number]) => {
  const first = s.shapes.find((x) => x.kind === 'text' && x.paras.length > 0);
  return first?.kind === 'text' ? (first.paras[0]?.text ?? '') : '';
};

describe('deck settings: file and checks', () => {
  it('reads and keeps the settings', () => {
    const raw = { ...board({ skip: ['chart'], tableRows: 8, maxTableSlides: 3, rowSlides: [{ visual: 'list', title: ['name'], max: 5 }] }) };
    expect(parseBoard(JSON.parse(JSON.stringify(raw))).deck).toEqual(raw.deck);
    expect(parseBoard(JSON.parse(JSON.stringify(board(undefined))))).not.toHaveProperty('deck');
  });

  it('rejects a malformed block', () => {
    expect(() => parseBoard({ ...board(undefined), deck: 'all' })).toThrow(DatasetFileError);
    expect(() => parseBoard({ ...board(undefined), deck: { tableRows: 2.5 } })).toThrow(/whole number/);
    expect(() => parseBoard({ ...board(undefined), deck: { rowSlides: [{ title: ['name'] }] } })).toThrow(DatasetFileError);
  });

  it('says what is wrong with settings that do not fit the board', () => {
    expect(describeDeck(board({ skip: ['k'], rowSlides: [{ visual: 'list' }] }))).toEqual([]);
    const problems = describeDeck(board({ skip: ['gone'], tableRows: 50, maxTableSlides: 0, rowSlides: [{ visual: 'chart' }, { visual: 'nope', max: 500 }, { visual: 'nope' }] }));
    expect(problems).toEqual([
      'PowerPoint: left-out visual "gone" does not exist',
      'PowerPoint: rows per table slide must be 5 to 20',
      'PowerPoint: slides per table must be 1 to 30',
      'PowerPoint: one slide per row works on tables only ("chart")',
      'PowerPoint: one slide per row: visual "nope" does not exist',
      'PowerPoint: row slides must be 1 to 100',
      'PowerPoint: one slide per row: visual "nope" does not exist',
      'PowerPoint: one slide per row is set twice for "nope"',
    ]);
    // describeBoard reports them too, so a board with broken settings cannot be saved.
    expect(describeBoard(board({ skip: ['gone'] }), () => [])).toContain('PowerPoint: left-out visual "gone" does not exist');
  });
});

describe('deck settings: slides', () => {
  const table: TableData = {
    kind: 'table',
    rows: [],
    applied: [],
    skipped: [],
    truncated: false,
    table: {
      columns: [
        { id: 'name', label: 'Name', dataType: 'string', role: 'field' },
        { id: 'title', label: 'Title', dataType: 'string', role: 'field' },
        { id: 'owner', label: 'Owner', dataType: 'person', role: 'field' },
        { id: 'daysOverdue', label: 'Days overdue', dataType: 'number', role: 'field' },
      ],
      rows: Array.from({ length: 12 }, (_, i) => [`ISS-${i + 1}`, `Crack ${i + 1}`, 'Demo User 01', 40 - i]),
    },
    levels: Array.from({ length: 12 }, (_, i) => [null, null, null, i === 0 ? 'critical' : null]),
  };
  const kpi: KpiData = { kind: 'kpi', rows: [], applied: [], skipped: [], table: { columns: [], rows: [] }, value: 12, label: 'Issues', dataType: 'number' };
  const visuals = (b: BoardDef): DeckVisual[] => (b.tabs[0]?.visuals ?? []).map((v) => ({ def: v, data: v.kind === 'kpi' ? kpi : v.kind === 'table' ? table : null, error: 'no data' }));
  const slides = (b: BoardDef) => boardSlides({ name: b.name, asOf: TODAY, filters: [], tabs: [{ name: 'One', visuals: visuals(b) }], ...(b.deck ? { deck: b.deck } : {}) });

  it('without settings: every visual, tables in pages of 14', () => {
    expect(slides(board(undefined)).map(titleOf)).toEqual(['B', 'One', 'list', 'chart']);
  });

  it('leaves visuals out, pages tables as set, and adds one slide per row after the table', () => {
    const s = slides(board({ skip: ['chart'], tableRows: 5, maxTableSlides: 2, rowSlides: [{ visual: 'list', max: 3 }] }));
    expect(s.map(titleOf)).toEqual(['B', 'One', 'list (1/2)', 'list (2/2)', 'ISS-1 – Crack 1', 'ISS-2 – Crack 2', 'ISS-3 – Crack 3']); // "chart" is left out
    expect(texts(s[3] as never)).toContain('2 more rows not shown');
    const first = texts(s[4] as never);
    expect(first).toContain('list · 1 of 3');
    expect(first).toContain('Field | Value | Owner | Demo User 01 | Days overdue | ⛔ 40'); // the highlight keeps its icon
    expect(first).not.toContain('Name |'); // title columns are not repeated
    expect(texts(s[6] as never)).toContain('list · 3 of 3 · 9 more not shown');
  });

  it('takes the slide title from the columns asked for', () => {
    const s = slides(board({ rowSlides: [{ visual: 'list', title: ['title', 'owner'], max: 1 }] }));
    const row = s.at(-2) as never; // before the chart slide
    expect(titleOf(row)).toBe('Crack 1 – Demo User 01');
    expect(texts(row)).toContain('Name | ISS-1');
    expect(titleOf(s.at(-1) as never)).toBe('chart');
  });
});

describe('Escalations team report (config/reports/std-7-escalations.json)', () => {
  it('lists exactly the open Issues with the switch on that are overdue, and makes a slide for each', async () => {
    const file = read('std-7-escalations.json');
    const b = file.boards[0] as BoardDef;
    const gateway = createGateway({ asOf: TODAY, seed: 1, transport: 'offline' });
    const schema = await loadSchema();
    const runs = new Map<string, DatasetResult>();
    for (const d of file.datasets) runs.set(d.id, await runDataset(gateway, schema, d, { today: TODAY, allAttributes: true }));
    const visuals = b.tabs.flatMap((t) => t.visuals).filter((v) => !v.report);
    const data = new Map(visuals.map((v) => [v.id, computeVisual(v, runs.get(v.dataset) as DatasetResult, { today: TODAY })]));

    const issues = new DataStore(generateDataSet({ asOf: TODAY, seed: 1 })).list('Issue');
    const expected = issues.filter((o) => o.attributes.escalated === true && o.attributes.state !== 'Closed' && typeof o.attributes.dueDate === 'string' && o.attributes.dueDate < TODAY);
    expect(expected.length).toBeGreaterThan(5);
    expect(issues.some((o) => o.attributes.escalated === true && o.attributes.state === 'Closed')).toBe(true); // switched on but closed: not listed
    expect((data.get('escalatedLate') as KpiData).value).toBe(expected.length);
    const list = data.get('list') as TableData;
    expect(list.table.rows.map((r) => r[0]).sort()).toEqual(expected.map((o) => o.attributes.name).sort());
    const days = list.table.columns.findIndex((c) => c.id === 'daysOverdue');
    const top = list.table.rows.map((r) => r[days] as number);
    expect(top).toEqual([...top].sort((x, y) => y - x)); // most overdue first
    expect(top.every((n) => n > 0)).toBe(true);

    const deckVisuals = b.tabs.map((t) => ({ name: t.name, visuals: t.visuals.filter((v) => !v.report).map((v): DeckVisual => ({ def: v, data: data.get(v.id) ?? null })) }));
    const slides = boardSlides({ name: b.name, asOf: TODAY, filters: b.filters, tabs: deckVisuals, ...(b.deck ? { deck: b.deck } : {}) });
    const rowSlides = slides.filter((s) => texts(s).includes('Escalated and overdue Issues · '));
    expect(rowSlides).toHaveLength(Math.min(40, expected.length));
    expect(gateway.log.all().filter((e) => e.outcome === 'rejected')).toEqual([]);
  });

  it('the CCB report leaves the long item table out and gives each agenda item a slide', () => {
    const b = read('std-1-change-control-board.json').boards[0] as BoardDef;
    expect(b.deck).toEqual({ skip: ['items'], rowSlides: [{ visual: 'agenda', title: ['name', 'title'], max: 40 }] });
    expect(describeDeck(b)).toEqual([]);
  });
});
