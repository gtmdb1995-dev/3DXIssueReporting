// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  parsePlatformDate,
  parsePlatformValue,
  PlatformShapeError,
  readRecord,
  relationshipField,
  relationshipIds,
  searchPage,
  toPlatformObject,
  toPlatformValue,
} from '../../src/api/platform-mapping';
import { conceptOf, relationshipOf, SCHEMA } from '../../src/api/platform-model';
import type { PlatformRef } from '../../src/api/types';

const ref = (identifier: string): PlatformRef => ({ source: 'x', type: 'T', identifier, relativePath: `/x/${identifier}` });

describe('platform values', () => {
  it.each([
    ['2026-03-05T10:15:00Z', '2026-03-05'],
    ['2026-03-05', '2026-03-05'],
    ['3/5/2026 10:15:00 AM', '2026-03-05'],
    ['12/31/2025', '2025-12-31'],
    ['', null],
    ['2026-02-31T00:00:00Z', null],
    ['next week', null],
  ])('date %j → %j', (text, expected) => {
    expect(parsePlatformDate(text)).toBe(expected);
  });

  it('reads text as the attribute type', () => {
    expect(parsePlatformValue('12.5', 'number')).toBe(12.5);
    expect(parsePlatformValue('abc', 'number')).toBeNull();
    expect(parsePlatformValue('Yes', 'bool')).toBe(true);
    expect(parsePlatformValue('false', 'bool')).toBe(false);
    expect(parsePlatformValue('  Active ', 'enum')).toBe('Active');
    expect(parsePlatformValue('', 'string')).toBeNull();
    expect(parsePlatformValue(undefined, 'string')).toBeNull();
    expect(parsePlatformValue(['a', 'b'], 'person')).toBe('a, b');
  });

  it('writes values back as the platform does (offline transport)', () => {
    expect(toPlatformValue('2026-03-05', 'date')).toBe('2026-03-05T00:00:00Z');
    expect(toPlatformValue(null, 'date')).toBe('');
    expect(toPlatformValue(3, 'number')).toBe('3');
  });
});

describe('platform objects', () => {
  const issue = conceptOf('Issue');

  it('maps platform field names onto the engine attributes', () => {
    const obj = toPlatformObject(issue, {
      id: 'I1',
      type: 'Issue',
      name: 'ISS-1',
      title: 'Crack',
      state: 'Active',
      priority: 'High',
      owner: 'someone',
      'Creation Date': '2026-01-02T08:00:00Z',
      'Due Completion Date': '',
      'Actual End Date': '',
      somethingElse: 'ignored',
    });
    expect(obj).toEqual({
      id: 'I1',
      type: 'Issue',
      attributes: { name: 'ISS-1', title: 'Crack', state: 'Active', priority: 'High', owner: 'someone', created: '2026-01-02', dueDate: null, closedDate: null, milestoneReview: null, escalated: null, changeCategory: null, externalInputId: null, inputMilestone: null, issueNature: null },
    });
  });

  it('an attribute without a platform field is empty', () => {
    expect(toPlatformObject(conceptOf('Item'), { id: 'X', name: 'P' }).attributes.mass).toBeNull();
  });

  it('refuses a response without an id', () => {
    expect(() => toPlatformObject(issue, { name: 'x' })).toThrow(PlatformShapeError);
  });

  it('unwraps Engineering responses ({ member: [object] }) and refuses odd shapes', () => {
    expect(readRecord(conceptOf('Item'), { totalItems: 1, member: [{ id: 'X' }] })).toEqual({ id: 'X' });
    expect(() => readRecord(conceptOf('Item'), { member: [] })).toThrow(PlatformShapeError);
    expect(readRecord(issue, { id: 'I' })).toEqual({ id: 'I' });
    expect(() => readRecord(issue, [])).toThrow(PlatformShapeError);
  });

  it('reads search pages: references, or the objects themselves', () => {
    expect(searchPage(issue, { issue: [ref('A'), ref('B'), { bad: 1 }] })).toEqual({ kind: 'refs', ids: ['A', 'B'] });
    expect(searchPage(issue, {})).toEqual({ kind: 'refs', ids: [] });
    expect(searchPage(conceptOf('ChangeAction'), { changeAction: [ref('C')] })).toEqual({ kind: 'refs', ids: ['C'] });
    expect(searchPage(conceptOf('Item'), { totalItems: 1, member: [{ id: 'X' }] })).toEqual({ kind: 'records', records: [{ id: 'X' }] });
    expect(() => searchPage(issue, { issue: 'x' })).toThrow(PlatformShapeError);
  });
});

describe('relationships', () => {
  it.each([
    ['resolvedBy', { resolvedBy: [ref('C1'), ref('C2')] }, ['C1', 'C2']],
    ['reportedAgainst', { affectedItems: [{ elements: [ref('I1'), ref('I2')] }, { elements: [ref('I3')] }] }, ['I1', 'I2', 'I3']],
    ['affectedItem', { proposedChanges: [{ where: ref('I1'), status: 'Started' }, { where: ref('I1') }, { where: ref('I2') }] }, ['I1', 'I2']],
    ['realizedItem', { realizedChanges: [{ where: ref('R1'), operations: [] }] }, ['R1']],
    ['resolvedBy', {}, []],
  ])('%s: ids from the documented field', (name, record, ids) => {
    expect(relationshipIds(relationshipOf(name), record)).toEqual(ids);
  });

  it('writing and reading a relationship field round-trips', () => {
    for (const name of ['resolvedBy', 'reportedAgainst', 'affectedItem', 'realizedItem']) {
      const rel = relationshipOf(name);
      expect(relationshipIds(rel, { [rel.field]: relationshipField(rel, [ref('A'), ref('B')]) })).toEqual(['A', 'B']);
    }
  });
});

describe('the model', () => {
  it('uses the R2026x state names', () => {
    const states = (c: string) => SCHEMA.concepts.find((x) => x.name === c)?.attributes.find((a) => a.name === 'state')?.values;
    expect(states('Issue')).toEqual(['Create', 'Assign', 'Active', 'Review', 'Closed']);
    expect(states('ChangeAction')).toEqual(['Prepare', 'In Work', 'In Approval', 'Approved', 'Complete']);
  });

  it('every relationship field is a documented $fields value of its "from" concept', () => {
    const documented: Record<string, string[]> = {
      Issue: ['members', 'affectedItems', 'resolvedBy', 'contexts', 'resolution', 'customerAttributes'],
      ChangeAction: ['members', 'proposedChanges', 'realizedChanges', 'realizedActivities', 'referentials', 'contexts', 'flowDown', 'governingChanges', 'customerAttributes', 'dependencies', 'stacking'],
    };
    for (const rel of SCHEMA.relationships) expect(documented[rel.from]).toContain(relationshipOf(rel.name).field);
  });
});
