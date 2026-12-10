/**
 * What a board asks the platform, worked out before anything is sent, so the load stays low:
 *
 * - Only the fields that are used: the fields of the visuals, the board filters and the columns
 *   of the drill-down list. Not every attribute of the type.
 * - One search per kind of object: every report visual that counts Issues shares one Issue search
 *   (with all the fields they need), instead of one search per visual.
 * - The visuals' own filters go into that search: it asks for the rows that at least one visual
 *   keeps (filter of visual 1 OR filter of visual 2 …). Each visual still applies its own filter
 *   afterwards. When one visual has no filter that can go into the search, the search is unfiltered.
 *
 * Pure functions: the board view runs the plan, and the request cache answers repeated questions.
 */
import type { FilterNode, Predicate, SchemaResponse } from '../api/types';
import { EMPTY_KEY } from './aggregate';
import { describeDataset, typeMap, type DatasetDef } from './dataset';
import { compileFormula } from './formula';
import type { ReportFilter } from './filters';
import { datasetSelect, type SharedSearch } from './run-dataset';
import { attributeOf, isIndexed } from './schema';
import type { VisualDef } from './visual';

/** Columns of the drill-down list ("Rows behind …"), when the object has them. */
export const DRILL_COLUMNS: readonly string[] = ['name', 'title', 'state', 'priority', 'severity', 'owner', 'responsible', 'dueDate'];

/** The search filter can hold this many visuals; above it the search is not filtered. */
const MAX_PUSHDOWN_VISUALS = 40;

export interface PlanSource {
  /** The board's key for this dataset (see BoardsView sourceOf). */
  readonly key: string;
  readonly def: DatasetDef;
  /** The visuals that show it, as stored (report wells) … */
  readonly stored: readonly VisualDef[];
  /** … and as shown (with groupBy, measures and where compiled from the wells). */
  readonly views: readonly VisualDef[];
}

export interface BoardPlan {
  /** Run options per source key. */
  readonly runs: ReadonlyMap<string, { readonly extraFields: readonly string[]; readonly search?: SharedSearch }>;
}

/** Field ids a visual reads from its rows. */
function visualFields(v: VisualDef, def: DatasetDef, schema: SchemaResponse): string[] {
  const out = new Set<string>();
  v.groupBy.forEach((g) => out.add(g.field));
  if (v.pivot) out.add(v.pivot.field);
  v.columns.forEach((c) => out.add(c));
  for (const m of v.measures) {
    if (m.field) out.add(m.field);
    if (m.dateField) out.add(m.dateField);
  }
  (v.highlights ?? []).forEach((h) => out.add(h.field));
  if (v.sort) out.add(v.sort.field);
  const formulas = [v.where, ...v.measures.map((m) => m.where)].filter((x): x is string => !!x && !!x.trim());
  if (formulas.length) {
    const known = typeMap(describeDataset(def, schema).fields);
    for (const src of formulas) {
      try {
        compileFormula(src, known).refs.forEach((r) => out.add(r));
      } catch {
        /* shown as the visual's problem */
      }
    }
  }
  out.delete('');
  return [...out];
}

/** A dataset whose search can be shared: a plain search of one type (no own filter or sort). */
const shareable = (def: DatasetDef) => !def.filter && !def.orderBy;

export function planBoard(sources: readonly PlanSource[], schema: SchemaResponse, boardFilterFields: readonly string[], today: string): BoardPlan {
  const extras = new Map<string, string[]>();
  for (const s of sources) {
    const fields = new Set<string>([...DRILL_COLUMNS, ...boardFilterFields]);
    for (const v of s.views) visualFields(v, s.def, schema).forEach((f) => fields.add(f));
    extras.set(s.key, [...fields].sort());
  }

  // One shared search per concept, for the shareable sources.
  const byConcept = new Map<string, PlanSource[]>();
  for (const s of sources) {
    if (!shareable(s.def)) continue;
    const list = byConcept.get(s.def.concept) ?? [];
    list.push(s);
    byConcept.set(s.def.concept, list);
  }
  const shared = new Map<string, SharedSearch>();
  for (const [concept, list] of byConcept) {
    const select = new Set<string>();
    for (const s of list) datasetSelect(s.def, schema, extras.get(s.key)).forEach((a) => select.add(a));
    const parts: FilterNode[] = [];
    let open = false;
    const stored = list.flatMap((s) => s.stored);
    for (const v of stored) {
      const node = v.report?.concept === concept ? pushdownFilter(v.report.filters, schema, concept, today) : null;
      if (!node) {
        open = true;
        break;
      }
      parts.push(node);
    }
    const filter = open || parts.length === 0 || parts.length > MAX_PUSHDOWN_VISUALS ? undefined : orOf(dedupe(parts));
    shared.set(concept, { select: [...select].sort(), ...(filter ? { filter } : {}) });
  }

  const runs = new Map<string, { extraFields: readonly string[]; search?: SharedSearch }>();
  for (const s of sources) {
    const search = shareable(s.def) ? shared.get(s.def.concept) : undefined;
    runs.set(s.key, { extraFields: extras.get(s.key) ?? [], ...(search ? { search } : {}) });
  }
  return { runs };
}

function dedupe(nodes: FilterNode[]): FilterNode[] {
  const seen = new Map<string, FilterNode>();
  for (const n of nodes) seen.set(JSON.stringify(n), n);
  return [...seen.values()];
}
const orOf = (items: FilterNode[]): FilterNode => (items.length === 1 ? (items[0] as FilterNode) : { combine: 'or', items });
const andOf = (items: FilterNode[]): FilterNode => (items.length === 1 ? (items[0] as FilterNode) : { combine: 'and', items });

const ISO = /^\d{4}-\d{2}-\d{2}$/;

/**
 * A visual's report filters as a search filter: only filters on indexed attributes of the object
 * itself, and only those that mean exactly the same in the search as in the widget. Filters that
 * cannot go into the search are left out (the search then returns more, never less: the widget
 * applies every filter afterwards). Null when no filter can go into the search.
 */
export function pushdownFilter(filters: readonly ReportFilter[], schema: SchemaResponse, concept: string, today: string): FilterNode | null {
  const parts: FilterNode[] = [];
  for (const f of filters) {
    const a = attributeOf(schema, concept, f.field);
    if (!a || !isIndexed(a)) continue;
    const textual = a.dataType === 'enum' || a.dataType === 'string' || a.dataType === 'person';
    const attribute = a.name;
    const p = (op: Predicate['op'], value?: Predicate['value']): Predicate => ({ attribute, op, ...(value === undefined ? {} : { value }) });
    switch (f.op) {
      case 'in':
      case 'notIn': {
        const values = f.values ?? [];
        if (!textual || values.length === 0) break;
        const plain = values.filter((x) => x !== EMPTY_KEY);
        const empty = values.includes(EMPTY_KEY);
        if (f.op === 'in') {
          const items: FilterNode[] = [...(plain.length ? [p('in', plain)] : []), ...(empty ? [p('isEmpty')] : [])];
          parts.push(orOf(items));
        } else {
          parts.push(andOf([...plain.map((x) => p('neq', x)), ...(empty ? [p('notEmpty')] : [])]));
        }
        break;
      }
      case 'empty':
        parts.push(p('isEmpty'));
        break;
      case 'notEmpty':
        parts.push(p('notEmpty'));
        break;
      case 'beforeToday':
      case 'afterToday':
        if (a.dataType === 'date' && ISO.test(today)) parts.push(p(f.op === 'beforeToday' ? 'lt' : 'gt', today));
        break;
      case 'before':
      case 'after':
        if (a.dataType === 'date' && f.value && ISO.test(f.value)) parts.push(p(f.op === 'before' ? 'lt' : 'gt', f.value));
        break;
      case 'gt':
      case 'lt':
        if (a.dataType === 'number' && f.value !== undefined && f.value.trim() !== '' && Number.isFinite(Number(f.value))) parts.push(p(f.op, Number(f.value)));
        break;
    }
  }
  return parts.length ? andOf(parts) : null;
}
