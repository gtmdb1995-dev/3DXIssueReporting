// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { DataStore } from '../../src/api/transports/offline/store';
import { generateDataSet, type DataObject, type DataSet } from '../../src/api/transports/offline/synthetic/generate';
import { CA_STATES, ISSUE_STATES, PEOPLE, SCHEMA } from '../../src/api/transports/offline/synthetic/schema';

const AS_OF = '2026-12-01';
const SEEDS = [1, 2, 3, 7, 42, 1234, 99991];

const byConcept = (ds: DataSet, concept: string) => ds.objects.filter((o) => o.concept === concept);
const a = (o: DataObject, name: string) => o.attributes[name];
const days = (iso: string) => Date.parse(`${iso}T00:00:00Z`) / 86_400_000;

describe('synthetic data set: determinism', () => {
  it('same seed and date give identical data', () => {
    expect(generateDataSet({ seed: 5, asOf: AS_OF })).toEqual(generateDataSet({ seed: 5, asOf: AS_OF }));
  });

  it('different seeds give different data', () => {
    const one = generateDataSet({ seed: 1, asOf: AS_OF });
    const two = generateDataSet({ seed: 2, asOf: AS_OF });
    expect(one.objects[0]?.id).not.toBe(two.objects[0]?.id);
  });

  it('respects the requested sizes', () => {
    const ds = generateDataSet({ seed: 1, asOf: AS_OF, issues: 50, changeActions: 20, items: 30 });
    expect(byConcept(ds, 'Issue')).toHaveLength(50);
    expect(byConcept(ds, 'ChangeAction')).toHaveLength(20);
    expect(byConcept(ds, 'Item').length).toBeGreaterThanOrEqual(30); // plus realized revisions
  });

  it('rejects an invalid asOf date', () => {
    expect(() => generateDataSet({ asOf: '01-12-2026' })).toThrow(/YYYY-MM-DD/);
  });
});

describe.each(SEEDS)('synthetic data set (seed %i)', (seed) => {
  const ds = generateDataSet({ seed, asOf: AS_OF });
  const store = new DataStore(ds);
  const issues = byConcept(ds, 'Issue');
  const cas = byConcept(ds, 'ChangeAction');

  it('has unique ids shaped like physical ids', () => {
    expect(new Set(ds.objects.map((o) => o.id)).size).toBe(ds.objects.length);
    for (const o of ds.objects) expect(o.id).toMatch(/^[0-9A-F]{32}$/);
  });

  it('has unique names per concept (items: unique name + revision)', () => {
    for (const concept of ['Issue', 'ChangeAction']) {
      const names = byConcept(ds, concept).map((o) => a(o, 'name'));
      expect(new Set(names).size).toBe(names.length);
    }
    const items = byConcept(ds, 'Item').map((o) => `${a(o, 'name')}/${a(o, 'revision')}`);
    expect(new Set(items).size).toBe(items.length);
  });

  it('numbers Issues and CAs in creation order', () => {
    for (const list of [issues, cas]) {
      const created = list.map((o) => a(o, 'created') as string);
      expect(created).toEqual([...created].sort());
    }
  });

  it('every value matches the schema (attributes, data types, enum values)', () => {
    for (const concept of SCHEMA.concepts) {
      const defs = new Map(concept.attributes.map((d) => [d.name, d]));
      for (const o of byConcept(ds, concept.name)) {
        // Every attribute of the type; classification attributes only when the object has that class.
        const required = [...defs.values()].filter((d) => !d.classification).map((d) => d.name);
        expect(Object.keys(o.attributes).filter((k) => !defs.get(k)?.classification).sort()).toEqual(required.sort());
        expect(Object.keys(o.attributes).every((k) => defs.has(k))).toBe(true);
        for (const [name, value] of Object.entries(o.attributes)) {
          if (value === null) continue;
          const def = defs.get(name);
          switch (def?.dataType) {
            case 'string': expect(typeof value).toBe('string'); break;
            case 'number': expect(Number.isFinite(value)).toBe(true); break;
            case 'date': expect(value).toMatch(/^\d{4}-\d{2}-\d{2}$/); break;
            case 'enum': expect(def.values).toContain(value); break;
            case 'person': expect(PEOPLE).toContain(value); break;
            default: throw new Error(`unexpected attribute ${name}`);
          }
        }
      }
    }
  });

  it('every link points at existing objects of the concepts its relationship declares', () => {
    const rels = new Map(SCHEMA.relationships.map((r) => [r.name, r]));
    for (const link of ds.links) {
      const rel = rels.get(link.relationship);
      expect(rel).toBeDefined();
      expect(store.get(link.from)?.concept).toBe(rel?.from);
      expect(store.get(link.to)?.concept).toBe(rel?.to);
    }
    expect(new Set(ds.links.map((l) => l.relationship))).toEqual(new Set(rels.keys()));
  });

  it('Issue lifecycle is consistent', () => {
    for (const o of issues) {
      const created = days(a(o, 'created') as string);
      expect(created).toBeLessThanOrEqual(days(AS_OF));
      expect(days(a(o, 'dueDate') as string)).toBeGreaterThan(created);
      const closed = a(o, 'closedDate');
      expect(closed !== null).toBe(a(o, 'state') === 'Closed');
      if (closed !== null) {
        expect(days(closed as string)).toBeGreaterThanOrEqual(created);
        expect(days(closed as string)).toBeLessThanOrEqual(days(AS_OF));
      }
      expect(store.related(o.id, 'reportedAgainst').length).toBeGreaterThanOrEqual(1);
      if (a(o, 'state') === 'Draft' || a(o, 'state') === 'Assigned') {
        expect(store.related(o.id, 'resolvedBy')).toHaveLength(0);
      }
      for (const ca of store.related(o.id, 'resolvedBy')) {
        expect(days(a(ca, 'created') as string)).toBeGreaterThanOrEqual(created);
      }
    }
  });

  it('an Issue resolved by a CA is reported against an item that CA affects (when it affects any)', () => {
    for (const o of issues) {
      for (const ca of store.related(o.id, 'resolvedBy')) {
        const affected = store.related(ca.id, 'affectedItem').map((i) => a(i, 'name'));
        if (affected.length === 0) continue;
        const reported = store.related(o.id, 'reportedAgainst').map((i) => a(i, 'name'));
        expect(reported.some((n) => affected.includes(n))).toBe(true);
      }
    }
  });

  it('overdue open work is a minority, as in practice', () => {
    const asOf = days(AS_OF);
    const open = issues.filter((o) => a(o, 'state') !== 'Closed');
    const overdue = open.filter((o) => days(a(o, 'dueDate') as string) < asOf);
    expect(overdue.length / open.length).toBeLessThan(0.45);
  });

  it('Change Action lifecycle is consistent', () => {
    for (const o of cas) {
      const created = days(a(o, 'created') as string);
      expect(created).toBeLessThanOrEqual(days(AS_OF));
      expect(days(a(o, 'dueDate') as string)).toBeGreaterThan(created);
      const completed = a(o, 'completedDate');
      expect(completed !== null).toBe(a(o, 'state') === 'Completed');
      if (completed !== null) {
        expect(days(completed as string)).toBeGreaterThanOrEqual(created);
        expect(days(completed as string)).toBeLessThanOrEqual(days(AS_OF));
      }
      const affected = store.related(o.id, 'affectedItem');
      const realized = store.related(o.id, 'realizedItem');
      if (a(o, 'state') === 'In Approval' || a(o, 'state') === 'Completed') {
        expect(realized).toHaveLength(affected.length);
      } else {
        expect(realized).toHaveLength(0);
      }
      // A realized item is the next revision of an affected item.
      for (const r of realized) {
        const prev = affected.find((x) => a(x, 'name') === a(r, 'name'));
        expect(prev).toBeDefined();
        expect((a(r, 'revision') as string).charCodeAt(0)).toBe((a(prev as DataObject, 'revision') as string).charCodeAt(0) + 1);
      }
    }
  });

  it('contains everything the low-code test reports need (PLAN.md §4.3)', () => {
    const asOf = days(AS_OF);
    const isOpen = (o: DataObject) => !['Closed', 'Completed', 'Cancelled'].includes(a(o, 'state') as string);
    const overdue = (o: DataObject) => isOpen(o) && days(a(o, 'dueDate') as string) < asOf;

    expect(issues.some(isOpen) && issues.some((o) => !isOpen(o))).toBe(true);
    expect(cas.some(isOpen) && cas.some((o) => !isOpen(o))).toBe(true);
    expect(issues.filter(overdue).length).toBeGreaterThan(5);
    expect(cas.filter(overdue).length).toBeGreaterThan(2);
    expect(issues.filter((o) => store.related(o.id, 'resolvedBy').length === 0).length).toBeGreaterThan(10);
    expect(issues.filter((o) => store.related(o.id, 'resolvedBy').length > 0).length).toBeGreaterThan(10);
    expect(cas.filter((o) => store.related(o.id, 'affectedItem').length === 0).length).toBeGreaterThanOrEqual(3);
    expect(new Set(issues.map((o) => a(o, 'state')))).toEqual(new Set(ISSUE_STATES));
    expect(new Set(cas.map((o) => a(o, 'state')))).toEqual(new Set(CA_STATES));

    const created = [...issues, ...cas].map((o) => days(a(o, 'created') as string));
    expect(Math.max(...created) - Math.min(...created)).toBeGreaterThanOrEqual(365);
  });
});

describe('DataStore', () => {
  const ds = generateDataSet({ seed: 1, asOf: AS_OF });
  const store = new DataStore(ds);

  it('lists objects per concept', () => {
    expect(store.list('Issue')).toHaveLength(300);
    expect(store.list('Unknown')).toEqual([]);
  });

  it('follows relationships in both directions', () => {
    const link = ds.links.find((l) => l.relationship === 'resolvedBy');
    if (!link) throw new Error('no resolvedBy link');
    expect(store.related(link.from, 'resolvedBy').map((o) => o.id)).toContain(link.to);
    expect(store.related(link.to, 'resolvedBy', 'in').map((o) => o.id)).toContain(link.from);
    expect(store.related(link.to, 'resolvedBy', 'out')).toEqual([]);
  });

  it('refuses inconsistent data', () => {
    const obj = ds.objects[0] as DataObject;
    expect(() => new DataStore({ ...ds, objects: [obj, obj], links: [] })).toThrow(/duplicate/);
    expect(() => new DataStore({ ...ds, links: [{ from: 'X', relationship: 'resolvedBy', to: obj.id }] })).toThrow(/unknown/);
  });
});
