// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { BOARD_FILE_KIND, loadSavedBoards, mergeImport, parseBoardsFile, saveBoards, serializeBoards } from '../../src/config-store/boards';
import { emptyDataset, type BoardDef, type DatasetDef } from '../../src/engine';

const ds = (id: string, name = id): DatasetDef => ({ ...emptyDataset('Issue', id, name), groupBy: [{ field: 'state' }] });
const board: BoardDef = {
  schemaVersion: 1,
  id: 'b1',
  name: 'Issues & CAs',
  filters: [{ field: 'owner', label: 'Owner', values: ['Demo User 01'] }],
  tabs: [
    {
      id: 'tab1',
      name: 'Overview',
      visuals: [
        { id: 'v1', title: 'Open', kind: 'kpi', dataset: 'a', groupBy: [], measures: [{ id: 'c', label: 'C', op: 'count', where: 'overdue' }], columns: [], size: 's' },
        { id: 'v2', title: 'List', kind: 'table', dataset: 'b', groupBy: [], measures: [], columns: ['name'], where: 'overdue', sort: { field: 'dueDate', direction: 'asc' }, limit: 50, size: 'xl' },
        { id: 'v3', title: 'Trend', kind: 'line', dataset: 'a', groupBy: [{ field: 'created', bucket: 'month' }], measures: [{ id: 'c', label: 'C', op: 'count', dateField: 'closedDate' }], pivot: { field: 'state' }, columns: [], size: 'l' },
      ],
    },
  ],
};

describe('board files', () => {
  it('round-trips a board and carries only the datasets it uses', () => {
    const text = serializeBoards([board], [ds('a'), ds('b'), ds('unused')]);
    const file = parseBoardsFile(text);
    expect(file.boards).toEqual([board]);
    expect(file.datasets.map((d) => d.id)).toEqual(['a', 'b']);
    expect(JSON.parse(text)).toMatchObject({ schemaVersion: 1, kind: BOARD_FILE_KIND });
  });

  it.each([
    ['not JSON', '{', /valid JSON/],
    ['another file', JSON.stringify({ kind: 'insight-widget/datasets', schemaVersion: 1 }), /not an Insight Widget boards file/],
    ['a newer version', JSON.stringify({ kind: BOARD_FILE_KIND, schemaVersion: 2 }), /version 2/],
    ['an unknown visual type', JSON.stringify({ kind: BOARD_FILE_KIND, schemaVersion: 1, boards: [{ ...board, tabs: [{ id: 't', name: 'T', visuals: [{ ...board.tabs[0]?.visuals[0], kind: 'gauge' }] }] }] }), /kind/],
    ['a script in a limit', JSON.stringify({ kind: BOARD_FILE_KIND, schemaVersion: 1, boards: [{ ...board, tabs: [{ id: 't', name: 'T', visuals: [{ ...board.tabs[0]?.visuals[0], limit: '1;alert(1)' }] }] }] }), /whole number/],
    ['too many tabs', JSON.stringify({ kind: BOARD_FILE_KIND, schemaVersion: 1, boards: [{ ...board, tabs: Array(21).fill({ id: 't', name: 'T', visuals: [] }) }] }), /at most 20 tabs/],
  ])('refuses %s', (_l, text, re) => {
    expect(() => parseBoardsFile(text)).toThrow(re);
  });

  it('import reuses identical datasets and renames clashing ones', () => {
    const incoming = parseBoardsFile(serializeBoards([board], [ds('a'), ds('b', 'Other b')]));
    const saved = { boards: [] as BoardDef[], datasets: [ds('a'), ds('b'), ds('b_2')] };
    const r = mergeImport(saved, incoming);
    expect(r.datasets.map((d) => d.id)).toEqual(['a', 'b', 'b_2', 'b_3']);
    expect(r.datasets.find((d) => d.id === 'b')?.name).toBe('b');
    expect(r.renamedDatasets).toEqual(new Map([['b', 'b_3']]));
    expect(r.addedDatasets).toEqual(['b_3']);
    expect(r.boards[0]?.tabs[0]?.visuals.map((v) => v.dataset)).toEqual(['a', 'b_3', 'a']);
  });

  it('import replaces a saved board with the same id', () => {
    const r = mergeImport({ boards: [{ ...board, name: 'Old' }], datasets: [] }, { boards: [board], datasets: [] });
    expect(r.boards.map((b) => b.name)).toEqual(['Issues & CAs']);
    expect(r.importedBoards).toEqual(['b1']);
  });

  it('autosave is best-effort', () => {
    const mem = new Map<string, string>();
    const storage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v) };
    expect(saveBoards([board], storage)).toBe(true);
    expect(loadSavedBoards(storage)).toEqual([board]);
    expect(saveBoards([board], { setItem: () => { throw new Error('quota'); } })).toBe(false);
    expect(loadSavedBoards({ getItem: () => 'garbage' })).toEqual([]);
    expect(saveBoards([board], undefined)).toBe(false);
  });
});
