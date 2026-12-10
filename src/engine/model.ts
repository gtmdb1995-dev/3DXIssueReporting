/**
 * The field list of the report editor: every field a visual can use, starting from one root (a
 * concept, or a saved dataset with its own calculated fields), plus the fields of objects reached
 * by following one or two relationships. Pure functions over the schema.
 */
import type { DataType, SchemaResponse } from '../api/types';
import { describeDataset, ID_RE, MAX_DEPTH, pathKey, type DatasetDef, type FieldInfo, type RelationStep } from './dataset';
import { relationshipsOf } from './expand';

export interface ModelField {
  /** The field's id in the compiled dataset: the attribute name for the root, else path + attribute. */
  readonly id: string;
  /** Short label, e.g. "Maturity State". */
  readonly label: string;
  /** Label with its object, e.g. "Change Action › Maturity State" (used on charts and filters). */
  readonly fullLabel: string;
  readonly dataType: DataType;
  readonly values?: readonly string[];
  /** Empty for root fields. */
  readonly path: readonly RelationStep[];
  /** Attribute of the object at the end of the path (not set for the root dataset's own fields). */
  readonly attribute?: string;
  readonly source: FieldInfo['source'];
}

export interface ModelGroup {
  /** pathKey of the path; "" for the root. */
  readonly key: string;
  /** e.g. "Change Action". */
  readonly label: string;
  /** How it is reached, e.g. "Issue → Resolved By". Empty for the root. */
  readonly via: string;
  /**
   * The same in plain words, for people who do not know the data model, e.g. "Change Action that
   * resolves the Issue". The root's own label for the root.
   */
  readonly friendly: string;
  readonly concept: string;
  readonly path: readonly RelationStep[];
  readonly fields: readonly ModelField[];
}

const conceptLabel = (schema: SchemaResponse, name: string) => schema.concepts.find((c) => c.name === name)?.displayName ?? name;

/**
 * How to say one relationship step in plain words. `{from}` is the object the step starts at.
 * "out" follows the relationship as it is defined (Issue → its Change Action), "in" goes back.
 * Relationships missing here fall back to their technical name.
 */
const PHRASES: Readonly<Record<string, { out: string; in: string }>> = {
  reportedAgainst: { out: 'the {from} is reported against', in: 'reported against the {from}' },
  resolvedBy: { out: 'that resolves the {from}', in: 'resolved by the {from}' },
  affectedItem: { out: 'changed by the {from}', in: 'that changes the {from}' },
  realizedItem: { out: 'realized by the {from} (new revision)', in: 'that realized the {from}' },
};

/** e.g. "Item changed by the Change Action that resolves the Issue". */
export function friendlyPath(schema: SchemaResponse, root: string, path: readonly RelationStep[]): string {
  let from = root;
  let text = conceptLabel(schema, root);
  for (const step of path) {
    const r = relationshipsOf(schema, from).find((x) => x.relationship.name === step.relationship && x.direction === step.direction);
    if (!r) return path.map((x) => x.relationship).join(' → ');
    const phrase = PHRASES[step.relationship]?.[step.direction] ?? `(${r.relationship.displayName} of the {from})`;
    // Each step describes the one before it: "Item" + "changed by the" + "Change Action that resolves the Issue".
    text = `${conceptLabel(schema, r.target)} ${phrase.replace('{from}', text)}`;
    from = r.target;
  }
  return text;
}

/** The field id of an attribute reached by a path: "resolvedBy_state", "affectedItemOf_resolvedByOf_name". */
export function modelFieldId(path: readonly RelationStep[], attribute: string): string {
  const id = [...path.map((s) => `${s.relationship}${s.direction === 'in' ? 'Of' : ''}`), attribute].join('_');
  return ID_RE.test(id) ? id : `f_${id.replace(/[^A-Za-z0-9_]/g, '_')}`.slice(0, 64);
}

/** Paths of one or two steps from a concept; a step never goes straight back over the relationship it came by. */
export function pathsFrom(schema: SchemaResponse, concept: string): { path: RelationStep[]; target: string; via: string }[] {
  const out: { path: RelationStep[]; target: string; via: string }[] = [];
  const walk = (from: string, path: RelationStep[], via: string) => {
    if (path.length >= MAX_DEPTH) return;
    for (const r of relationshipsOf(schema, from)) {
      const last = path.at(-1);
      if (last && last.relationship === r.relationship.name && last.direction !== r.direction) continue;
      const step: RelationStep = { relationship: r.relationship.name, direction: r.direction };
      const next = [...path, step];
      const label = r.direction === 'out' ? r.relationship.displayName : `${r.relationship.displayName} (from ${conceptLabel(schema, r.target)})`;
      const v = `${via} → ${label}`;
      out.push({ path: next, target: r.target, via: v });
      walk(r.target, next, v);
    }
  };
  walk(concept, [], conceptLabel(schema, concept));
  return out;
}

/**
 * The field list for a root. `base` is the root dataset: an empty dataset of a concept, or a saved
 * dataset (then its related and calculated fields are root fields too).
 */
export function modelGroups(schema: SchemaResponse, base: DatasetDef): ModelGroup[] {
  const rootLabel = conceptLabel(schema, base.concept);
  const own = describeDataset({ ...base, columns: [], groupBy: [], measures: [] }, schema).fields;
  const root: ModelGroup = {
    key: '',
    label: base.related.length || base.calculated.length ? base.name : rootLabel,
    via: '',
    friendly: base.related.length || base.calculated.length ? base.name : rootLabel,
    concept: base.concept,
    path: [],
    fields: own.map((f) => ({
      id: f.id,
      label: f.label,
      fullLabel: f.label,
      dataType: f.dataType,
      ...(f.values ? { values: f.values } : {}),
      path: [],
      ...(f.source === 'attribute' ? { attribute: f.id } : {}),
      source: f.source,
    })),
  };
  const groups: ModelGroup[] = [root];
  for (const { path, target, via } of pathsFrom(schema, base.concept)) {
    const concept = schema.concepts.find((c) => c.name === target);
    if (!concept) continue;
    groups.push({
      key: pathKey(path),
      label: concept.displayName,
      via,
      friendly: friendlyPath(schema, base.concept, path),
      concept: target,
      path,
      fields: concept.attributes.map((a) => ({
        id: modelFieldId(path, a.name),
        label: a.displayName,
        fullLabel: `${concept.displayName} › ${a.displayName}`,
        dataType: a.dataType,
        ...(a.values ? { values: a.values } : {}),
        path,
        attribute: a.name,
        source: 'related' as const,
      })),
    });
  }
  return groups;
}

export function modelFieldMap(groups: readonly ModelGroup[]): Map<string, ModelField> {
  const map = new Map<string, ModelField>();
  for (const g of groups) for (const f of g.fields) if (!map.has(f.id)) map.set(f.id, f);
  return map;
}
