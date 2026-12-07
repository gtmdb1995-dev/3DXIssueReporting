// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createGateway } from '../../src/api/gateway';
import { copyFromLibrary, parseLibrary, parseLibraryFile } from '../../src/config-store/library';
import { checkBoards, didYouMean, emptyReport, loadSchema, type BoardDef, type VisualDef } from '../../src/engine';

const TODAY = '2026-12-01';
const schema = await loadSchema(createGateway({ asOf: TODAY, seed: 1, transport: 'offline' }));
const DIR = join(__dirname, '../../config/reports');
const files = Object.fromEntries(readdirSync(DIR).filter((f) => f.endsWith('.json')).map((f) => [`../../config/reports/${f}`, JSON.parse(readFileSync(join(DIR, f), 'utf8')) as unknown]));

const visual = (id: string, extra: Partial<VisualDef>, report: Partial<VisualDef['report'] & object> = {}): VisualDef => ({
  id,
  title: id,
  kind: 'kpi',
  dataset: '',
  groupBy: [],
  measures: [],
  columns: [],
  size: 's',
  report: { ...emptyReport('Issue'), values: [{ id: 'm1', op: 'count' }], ...report },
  ...extra,
});
const board = (visuals: VisualDef[], extra: Partial<BoardDef> = {}): BoardDef => ({
  schemaVersion: 1,
  id: 'b',
  name: 'B',
  filters: [],
  tabs: [
    { id: 't1', name: 'One', visuals },
    { id: 't2', name: 'Two', visuals: [] },
  ],
  ...extra,
});

describe('team reports in config/reports', () => {
  const entries = parseLibrary(files);
  it('there are some, and every file reads without problems against the synthetic schema', () => {
    expect(entries.length).toBeGreaterThan(0);
    for (const e of entries) {
      expect(e.error, e.file).toBeUndefined();
      expect(checkBoards(e, schema), e.file).toEqual([]);
    }
  });
  it('are sorted by file name, keep only the file name, and carry status, owner and description', () => {
    expect(entries.map((e) => e.file)).toEqual([...entries.map((e) => e.file)].sort());
    expect(entries.every((e) => !e.file.includes('/'))).toBe(true);
    expect(entries.some((e) => e.status === 'active')).toBe(true);
    expect(entries.some((e) => e.status === 'draft')).toBe(true);
    expect(entries.every((e) => e.owner && e.description)).toBe(true);
  });
});

describe('parseLibraryFile', () => {
  const ok = { schemaVersion: 1, kind: 'insight-widget/boards', boards: [board([visual('v1', {})])], datasets: [] };
  it('defaults to active and trims the texts', () => {
    const e = parseLibraryFile('a.json', { ...ok, owner: '  Me ', description: 'x'.repeat(400) });
    expect(e.status).toBe('active');
    expect(e.owner).toBe('Me');
    expect(e.description).toHaveLength(300);
  });
  it('reports a broken file instead of failing', () => {
    expect(parseLibraryFile('a.json', { ...ok, status: 'live' }).error).toContain('"status"');
    expect(parseLibraryFile('a.json', { kind: 'other' }).error).toContain('not an Insight Widget boards file');
    expect(parseLibraryFile('a.json', { ...ok, boards: [] }).error).toContain('no reports');
    expect(parseLibraryFile('a.json', 'text').error).toBeDefined();
  });
  it('copies a report under a new id, never replacing one of the user', () => {
    const e = parseLibraryFile('a.json', ok);
    const saved = { boards: [{ ...board([]), id: 'board1' }], datasets: [] };
    const r = copyFromLibrary(saved, e, 'b');
    expect(r.boards.map((b) => b.id)).toEqual(['board1', 'board2']);
    expect(r.importedBoards).toEqual(['board2']);
    expect(() => copyFromLibrary(saved, e, 'nope')).toThrow('not in a.json');
  });
});

describe('checkBoards gives readable problems', () => {
  const check = (b: BoardDef) => checkBoards({ boards: [b], datasets: [] }, schema);
  it('suggests the field that was meant', () => {
    const p = check(board([visual('v1', { kind: 'bar', size: 'l' }, { axis: [{ field: 'stat' }] })]));
    expect(p.join('\n')).toContain('unknown field "stat" (did you mean "state"?)');
  });
  it('finds filter values that do not exist', () => {
    const p = check(board([visual('v1', {}, { filters: [{ field: 'state', op: 'in', values: ['Actve', '(empty)'] }] })]));
    expect(p).toEqual(['Board "B", tab "One", "v1": filter "Maturity State": the value "Actve" does not exist (did you mean "Active"?)']);
  });
  it('finds unknown object types', () => {
    const p = check(board([visual('v1', {}, { concept: 'Isue' })]));
    expect(p.join()).toContain('unknown object type "Isue" (did you mean "Issue"?)');
  });
  it('finds board filters no visual can use, broken drill-through and unfinished visuals', () => {
    const p = check(board([visual('v1', { drillTo: 'nope' }), visual('v2', { kind: 'bar', size: 'l' }, { axis: [] })], { filters: [{ field: 'ownr', label: 'Owner', values: [] }] }));
    const text = p.join('\n');
    expect(text).toContain('drills through to a tab that does not exist');
    expect(text).toContain('board filter "Owner" uses the field "ownr", which no visual has (did you mean "owner"?)');
    expect(text).toContain('"v2": not finished: Drag a field to X-axis.');
  });
  it('checks M8 settings on the compiled visual', () => {
    const p = check(board([visual('v1', { kind: 'line', size: 'l', top: 3 }, { axis: [{ field: 'created' }] })]));
    expect(p.join()).toContain('"Top" works on bar');
  });
  it('a board on a missing dataset says so', () => {
    const classic: VisualDef = { id: 'v1', title: 'v1', kind: 'kpi', dataset: 'gone', groupBy: [], measures: [{ id: 'n', label: 'n', op: 'count' }], columns: [], size: 's' };
    expect(check(board([classic])).join()).toContain('dataset "gone" not found');
  });
  it('didYouMean ignores far-off words', () => {
    expect(didYouMean('xyz', ['state', 'owner'])).toBeUndefined();
    expect(didYouMean('Ownr', ['state', 'owner'])).toBe('owner');
  });
});

describe('single-visual mode is kept with the boards', () => {
  it('saves and loads the pin in the same setting, and ignores a broken one', async () => {
    const { loadPinnedView, loadSavedBoards, saveBoards, BOARDS_STORAGE_KEY } = await import('../../src/config-store/boards');
    const store = new Map<string, string>();
    const storage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) };
    const b = board([visual('v1', {})]);
    expect(saveBoards([b], storage, { board: 'b', visual: 'v1' })).toBe(true);
    expect([...store.keys()]).toEqual([BOARDS_STORAGE_KEY]);
    expect(loadPinnedView(storage)).toEqual({ board: 'b', visual: 'v1' });
    expect(loadSavedBoards(storage).map((x) => x.id)).toEqual(['b']);
    saveBoards([b], storage);
    expect(loadPinnedView(storage)).toBeNull();
    store.set(BOARDS_STORAGE_KEY, '{"view":{"board":1}}');
    expect(loadPinnedView(storage)).toBeNull();
  });
});
