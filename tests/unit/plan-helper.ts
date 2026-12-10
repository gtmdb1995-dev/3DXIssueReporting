import type { SchemaResponse } from '../../src/api/types';
import { planBoard, type CompiledReport, type DatasetDef, type RunOptions, type VisualDef } from '../../src/engine';

/** The run options the board view would use for one report visual alone (its plan). */
export function planned(v: VisualDef, c: CompiledReport, schema: SchemaResponse, today: string): Omit<RunOptions, 'today'> {
  const p = planBoard([{ key: 'k', def: c.dataset as DatasetDef, stored: [v], views: [c.visual] }], schema, [], today).runs.get('k');
  return p ? { extraFields: p.extraFields, ...(p.search ? { search: p.search } : {}) } : {};
}

/** The run options for a saved dataset shown by these visuals. */
export function plannedDataset(def: DatasetDef, visuals: readonly VisualDef[], schema: SchemaResponse, today: string): Omit<RunOptions, 'today'> {
  const p = planBoard([{ key: def.id, def, stored: visuals, views: visuals }], schema, [], today).runs.get(def.id);
  return p ? { extraFields: p.extraFields, ...(p.search ? { search: p.search } : {}) } : {};
}
