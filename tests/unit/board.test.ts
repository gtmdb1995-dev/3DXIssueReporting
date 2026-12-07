// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { datasetsOf, describeBoard, emptyBoard, nextId, type BoardDef, type FieldInfo, type VisualDef } from '../../src/engine';

const fields: FieldInfo[] = [{ id: 'state', label: 'State', dataType: 'enum', source: 'attribute', values: ['A', 'B'] }];
const v = (id: string, dataset = 'ds1'): VisualDef => ({ id, title: id, kind: 'bar', dataset, groupBy: [{ field: 'state' }], measures: [{ id: 'c', label: 'C', op: 'count' }], columns: [], size: 'm' });
const board = (over: Partial<BoardDef> = {}): BoardDef => ({
  ...emptyBoard('b1', 'Board'),
  tabs: [
    { id: 'tab1', name: 'One', visuals: [v('v1'), v('v2', 'ds2')] },
    { id: 'tab2', name: 'Two', visuals: [v('v3')] },
  ],
  ...over,
});
const fieldsOf = (id: string) => (id === 'ds1' || id === 'ds2' ? fields : undefined);

describe('boards', () => {
  it('a valid board has no problems', () => {
    expect(describeBoard(board(), fieldsOf)).toEqual([]);
  });

  it('lists the datasets it uses once, in first-use order', () => {
    expect(datasetsOf(board())).toEqual(['ds1', 'ds2']);
  });

  it('reports repeated visual ids, missing datasets, empty names and no tabs', () => {
    const b = board({ name: ' ', tabs: [{ id: 'tab1', name: 'One', visuals: [v('v1'), v('v1', 'gone')] }] });
    const p = describeBoard(b, fieldsOf).join('\n');
    expect(p).toMatch(/name/);
    expect(p).toMatch(/"v1" is used twice/);
    expect(p).toMatch(/dataset "gone" not found/);
    expect(describeBoard(board({ tabs: [] }), fieldsOf)).toContain('A board needs at least one tab');
  });

  it('reports a filter that is there twice', () => {
    const f = { field: 'state', label: 'State', values: [] };
    expect(describeBoard(board({ filters: [f, f] }), fieldsOf).join()).toMatch(/twice/);
  });

  it('finds a free id', () => {
    expect(nextId('v', ['v1', 'v2', 'v4'])).toBe('v3');
    expect(nextId('tab', [])).toBe('tab1');
  });
});
