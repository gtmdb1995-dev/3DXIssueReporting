// @vitest-environment node
import { describe, expect, it } from 'vitest';
import type { AttributeValue, DataType } from '../../src/api/types';
import { compileFormula, FormulaError } from '../../src/engine';

const FIELDS = new Map<string, DataType>([
  ['created', 'date'],
  ['dueDate', 'date'],
  ['closedDate', 'date'],
  ['state', 'enum'],
  ['mass', 'number'],
  ['title', 'string'],
  ['flag', 'bool'],
]);
const ROW: Record<string, AttributeValue> = {
  created: '2026-11-01',
  dueDate: '2026-11-20',
  closedDate: null,
  state: 'Active',
  mass: 12.5,
  title: 'Crack found on Shaft 435',
  flag: true,
};
const ctx = { today: '2026-12-01' };
const run = (src: string, row = ROW) => compileFormula(src, FIELDS).evaluate((n) => row[n], ctx);

describe('formula: values and operators', () => {
  it.each<[string, AttributeValue]>([
    ['1 + 2 * 3', 7],
    ['(1 + 2) * 3', 9],
    ['-mass + 2', -10.5],
    ['10 / 4', 2.5],
    ['10 / 0', null],
    ['mass * 2', 25],
    ['"a" + "b"', 'ab'],
    ["'single'", 'single'],
    ['title + " (" + state + ")"', 'Crack found on Shaft 435 (Active)'],
    ['state = "Active"', true],
    ['state != "Active"', false],
    ['state <> "Closed"', true],
    ['mass >= 12.5 and mass < 13', true],
    ['mass > 100 or flag', true],
    ['not flag', false],
    ['true and false', false],
  ])('%s → %j', (src, expected) => {
    expect(run(src)).toEqual(expected);
  });
});

describe('formula: dates', () => {
  it.each<[string, AttributeValue]>([
    ['today() - created', 30],
    ['dueDate - created', 19],
    ['created + 7', '2026-11-08'],
    ['created - 1', '2026-10-31'],
    ['dueDate < today()', true],
    ['created = "2026-11-01"', true],
    ['created < "2026-10-01"', false],
    ['days(created, dueDate)', 19],
    ['date("2026-12-24") - today()', 23],
    ['year(created)', 2026],
    ['month(created)', 11],
    ['coalesce(closedDate, today()) - created', 30],
    ['closedDate - created', null],
  ])('%s → %j', (src, expected) => {
    expect(run(src)).toEqual(expected);
  });
});

describe('formula: functions and empty values', () => {
  it.each<[string, AttributeValue]>([
    ['if(mass > 10, "heavy", "light")', 'heavy'],
    ['if(mass > 100, "heavy")', null],
    ['isEmpty(closedDate)', true],
    ['isEmpty(state)', false],
    ['coalesce(closedDate, "open")', 'open'],
    ['round(10 / 3, 2)', 3.33],
    ['round(2.5)', 3],
    ['abs(-4)', 4],
    ['min(3, mass, 7)', 3],
    ['max(3, mass, 7)', 12.5],
    ['lower(state)', 'active'],
    ['UPPER(state)', 'ACTIVE'],
    ['len(state)', 6],
    ['contains(title, "shaft")', true],
    ['closedDate = null', true],
    ['closedDate > today()', false],
    ['closedDate + 1', null],
  ])('%s → %j', (src, expected) => {
    expect(run(src)).toEqual(expected);
  });
});

describe('formula: errors are clear and positioned', () => {
  it.each([
    ['', /empty/],
    ['1 +', /ends too early/],
    ['(1 + 2', /Missing "\)"/],
    ['nope + 1', /Unknown field "nope"/],
    ['constructor', /Unknown field/],
    ['__proto__', /Unknown field/],
    ['toString()', /Unknown function/],
    ['eval("1")', /Unknown function/],
    ['today(1)', /takes 0 values/],
    ['if(1)', /takes 2 to 3 values/],
    ['"open', /closing quote/],
    ['mass # 2', /Unexpected character "#"/],
    ['1 2', /Unexpected/],
  ])('%j', (src, message) => {
    expect(() => compileFormula(src, FIELDS)).toThrow(message);
  });

  it('reports the position of the problem', () => {
    try {
      compileFormula('mass + nope', FIELDS);
      throw new Error('no error');
    } catch (err) {
      expect(err).toBeInstanceOf(FormulaError);
      expect((err as FormulaError).position).toBe(7);
    }
  });

  it('refuses very long or deeply nested formulas', () => {
    expect(() => compileFormula('1+'.repeat(600) + '1', FIELDS)).toThrow(/longer/);
    expect(() => compileFormula('('.repeat(100) + '1' + ')'.repeat(100), FIELDS)).toThrow(/nested/);
  });

  it('lists the fields it uses', () => {
    expect([...compileFormula('dueDate < today() and state != "Closed"', FIELDS).refs].sort()).toEqual(['dueDate', 'state']);
  });
});
