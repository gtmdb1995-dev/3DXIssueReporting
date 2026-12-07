/**
 * Checks of a boards file against the schema, with readable messages: unknown object types and
 * fields (with "did you mean"), filter values that do not exist, missing datasets, broken
 * drill-through. Used on import and for team report files. Pure; nothing is run.
 */
import type { SchemaResponse } from '../api/types';
import { EMPTY_KEY } from './aggregate';
import { describeBoard, type BoardDef } from './board';
import { describeDataset, type DatasetDef, type FieldInfo } from './dataset';
import type { ReportFilter } from './filters';
import { modelFieldMap, modelGroups, type ModelField } from './model';
import { compileReport, reportBase, reportFields, reportHint } from './report';
import { describeVisual, type VisualDef } from './visual';

/** Edit distance (small strings only). */
export function distance(a: string, b: string): number {
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0] as number;
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const up = prev[j] as number;
      prev[j] = Math.min(up + 1, (prev[j - 1] as number) + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = up;
    }
  }
  return prev[b.length] as number;
}

/** The closest of `options` to `wrong` (case ignored), if it is close enough to be a typo. */
export function didYouMean(wrong: string, options: Iterable<string>): string | undefined {
  const w = wrong.toLowerCase();
  let best: string | undefined;
  let bestD = Infinity;
  for (const o of options) {
    const d = distance(w, o.toLowerCase());
    if (d < bestD) [best, bestD] = [o, d];
  }
  return best !== undefined && bestD <= Math.max(2, Math.floor(wrong.length / 3)) ? best : undefined;
}
const hint = (wrong: string, options: Iterable<string>) => {
  const m = didYouMean(wrong, options);
  return m ? ` (did you mean "${m}"?)` : '';
};

function filterValueProblems(filters: readonly ReportFilter[], fields: ReadonlyMap<string, ModelField>, what: string): string[] {
  const out: string[] = [];
  for (const f of filters) {
    const field = fields.get(f.field);
    if (!field) continue;
    if ((f.op === 'in' || f.op === 'notIn') && field.values) {
      for (const v of f.values ?? []) {
        if (v !== EMPTY_KEY && !field.values.includes(v)) out.push(`${what}: filter "${field.fullLabel}": the value "${v}" does not exist${hint(v, field.values)}`);
      }
    }
  }
  return out;
}

/** Every problem of the boards in a file, prefixed with where it is. Empty: the file is fine. */
export function checkBoards(
  file: { readonly boards: readonly BoardDef[]; readonly datasets: readonly DatasetDef[] },
  schema: SchemaResponse,
  /** Datasets already saved, for boards that use them (the file's own come first). */
  savedDataset: (id: string) => DatasetDef | undefined = () => undefined,
): string[] {
  const byId = (id: string) => file.datasets.find((d) => d.id === id) ?? savedDataset(id);
  const problems: string[] = [];
  for (const d of file.datasets) {
    const r = describeDataset(d, schema);
    problems.push(...r.errors.map((e) => `Dataset "${d.name}": ${e}${e.startsWith('Unknown concept') ? hint(d.concept, schema.concepts.map((c) => c.name)) : ''}`));
  }
  const datasetFields = (id: string): readonly FieldInfo[] | undefined => {
    const d = byId(id);
    return d ? describeDataset(d, schema).fields : undefined;
  };
  for (const b of file.boards) {
    const at = `Board "${b.name}"`;
    problems.push(...describeBoard(b, datasetFields).map((e) => `${at}: ${e}`));
    const known = new Set<string>();
    for (const t of b.tabs) {
      for (const v of t.visuals) {
        const what = `${at}, tab "${t.name}", "${v.title || v.id}"`;
        const fields = visualFields(v, schema, byId, what, problems);
        fields?.forEach((f) => known.add(f));
      }
    }
    for (const f of b.filters) {
      if (!known.has(f.field)) problems.push(`${at}: board filter "${f.label}" uses the field "${f.field}", which no visual has${hint(f.field, known)}`);
    }
  }
  return [...new Set(problems)];
}

/** Checks one visual; returns the field ids it can be filtered by (undefined when broken). */
function visualFields(v: VisualDef, schema: SchemaResponse, byId: (id: string) => DatasetDef | undefined, what: string, out: string[]): string[] | undefined {
  if (!v.report) {
    const d = byId(v.dataset);
    if (!d) return undefined; // describeBoard already says the dataset is missing
    return describeDataset(d, schema).fields.map((f) => f.id);
  }
  const spec = v.report;
  if (spec.concept && !schema.concepts.some((c) => c.name === spec.concept)) {
    out.push(`${what}: unknown object type "${spec.concept}"${hint(spec.concept, schema.concepts.map((c) => c.name))}`);
    return undefined;
  }
  const base = reportBase(v, byId);
  if (!base) {
    out.push(`${what}: dataset "${v.dataset}" not found`);
    return undefined;
  }
  const fields = modelFieldMap(modelGroups(schema, base));
  const labels = new Map([...fields.values()].map((f) => [f.fullLabel, f.id]));
  for (const id of new Set([...reportFields(spec), ...(v.highlights ?? []).map((h) => h.field)])) {
    if (fields.has(id)) continue;
    const m = didYouMean(id, fields.keys()) ?? labels.get(didYouMean(id, labels.keys()) ?? '');
    out.push(`${what}: unknown field "${id}"${m ? ` (did you mean "${m}"?)` : ''}`);
  }
  out.push(...filterValueProblems(spec.filters, fields, what));
  out.push(...filterValueProblems(v.highlights ?? [], fields, what));
  const c = compileReport(v, schema, byId);
  if (c.dataset && c.problems.length === 0) {
    const r = describeDataset(c.dataset, schema);
    const todo = reportHint(v);
    if (todo) out.push(`${what}: not finished: ${todo}`);
    else out.push(...describeVisual(c.visual, r.fields).map((e) => `${what}: ${e.replace(/^"[^"]*": /, '')}`));
    return r.fields.map((f) => f.id);
  }
  return undefined;
}
