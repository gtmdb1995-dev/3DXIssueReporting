/**
 * DEVELOPER NOTE – an in-memory lookup over the synthetic data
 * (by id, by type, and by relationship in both directions). Read-only.
 */
import type { DataObject, DataSet, Link } from './synthetic/generate';

export type Direction = 'out' | 'in';

/** Read-only, in-memory index over a data set: by id, by concept, by relationship (both directions). */
export class DataStore {
  private readonly byId = new Map<string, DataObject>();
  private readonly byConcept = new Map<string, DataObject[]>();
  private readonly outLinks = new Map<string, Map<string, string[]>>();
  private readonly inLinks = new Map<string, Map<string, string[]>>();

  constructor(readonly dataSet: DataSet) {
    for (const obj of dataSet.objects) {
      if (this.byId.has(obj.id)) throw new Error(`duplicate id ${obj.id}`);
      this.byId.set(obj.id, obj);
      const list = this.byConcept.get(obj.concept) ?? [];
      list.push(obj);
      this.byConcept.set(obj.concept, list);
    }
    for (const link of dataSet.links) {
      if (!this.byId.has(link.from) || !this.byId.has(link.to)) {
        throw new Error(`link ${link.relationship} points to an unknown object`);
      }
      index(this.outLinks, link.from, link.relationship, link.to);
      index(this.inLinks, link.to, link.relationship, link.from);
    }
  }

  get schema() {
    return this.dataSet.schema;
  }

  get(id: string): DataObject | undefined {
    return this.byId.get(id);
  }

  list(concept: string): readonly DataObject[] {
    return this.byConcept.get(concept) ?? [];
  }

  /** Objects linked to `id` by `relationship`: "out" follows from → to, "in" follows to → from. */
  related(id: string, relationship: string, direction: Direction = 'out'): readonly DataObject[] {
    const ids = (direction === 'out' ? this.outLinks : this.inLinks).get(id)?.get(relationship) ?? [];
    return ids.map((i) => this.byId.get(i) as DataObject);
  }

  links(): readonly Link[] {
    return this.dataSet.links;
  }
}

function index(map: Map<string, Map<string, string[]>>, key: string, rel: string, other: string): void {
  let byRel = map.get(key);
  if (!byRel) map.set(key, (byRel = new Map()));
  const list = byRel.get(rel) ?? [];
  list.push(other);
  byRel.set(rel, list);
}
