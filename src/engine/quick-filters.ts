/**
 * One-click filters ("Only open", "Only overdue", …) for people who do not want to build a filter
 * themselves. Each chip is just a set of ordinary report filters, so it shows up in "Only include"
 * like any other filter and can be changed there. Pure functions.
 */
import type { ReportFilter } from './filters';
import type { ModelField } from './model';
import type { ReportSpec } from './report';

export interface QuickFilter {
  readonly id: 'open' | 'overdue' | 'highPriority' | 'recent';
  /** Text on the chip. */
  readonly label: string;
  /** Tooltip: what it does, in words. */
  readonly hint: string;
  /** The filters it adds. */
  readonly filters: readonly ReportFilter[];
}

/** Maturity states that mean "done" (Issue: Closed, Change Action: Complete). */
export const DONE_STATES: readonly string[] = ['Closed', 'Complete'];
export const RECENT_DAYS = 30;

/** The chips that make sense for the root object's own fields (the field list's root group). */
export function quickFiltersFor(fields: ReadonlyMap<string, ModelField>): QuickFilter[] {
  const own = (id: string) => {
    const f = fields.get(id);
    return f && f.path.length === 0 ? f : undefined;
  };
  const out: QuickFilter[] = [];
  const state = own('state');
  const done = state?.values?.filter((v) => DONE_STATES.includes(v)) ?? [];
  const open: ReportFilter | undefined = done.length ? { field: 'state', op: 'notIn', values: done } : undefined;
  if (open) out.push({ id: 'open', label: 'Only open', hint: `Leaves out ${done.join(', ')}`, filters: [open] });
  if (open && own('dueDate')?.dataType === 'date') {
    out.push({ id: 'overdue', label: 'Only overdue', hint: 'Open, and the due date has passed', filters: [open, { field: 'dueDate', op: 'beforeToday' }] });
  }
  if (own('priority')?.values?.includes('High')) {
    out.push({ id: 'highPriority', label: 'High priority', hint: 'Priority is High', filters: [{ field: 'priority', op: 'in', values: ['High'] }] });
  }
  if (own('created')?.dataType === 'date') {
    out.push({
      id: 'recent',
      label: `Created in the last ${RECENT_DAYS} days`,
      hint: `Created from ${RECENT_DAYS} days ago up to today`,
      filters: [{ field: 'created', op: 'lastDays', value: String(RECENT_DAYS) }],
    });
  }
  return out;
}

const sameFilter = (a: ReportFilter, b: ReportFilter) =>
  a.field === b.field && a.op === b.op && (a.value ?? '') === (b.value ?? '') && [...(a.values ?? [])].sort().join('\u0000') === [...(b.values ?? [])].sort().join('\u0000');

/** True when every filter of the chip is already on the visual. */
export const isQuickFilterOn = (spec: ReportSpec, q: QuickFilter): boolean => q.filters.every((f) => spec.filters.some((x) => sameFilter(x, f)));

/**
 * Switches a chip on (adds the filters that are missing) or off (removes its filters, but keeps
 * those another lit chip shows: "Only overdue" lights "Only open" too, and switching "Only overdue"
 * off leaves "Only open" on, as the user sees it). Switching "Only open" off also switches off
 * "Only overdue", which cannot be on without it.
 */
export function toggleQuickFilter(spec: ReportSpec, q: QuickFilter, all: readonly QuickFilter[]): ReportFilter[] {
  if (!isQuickFilterOn(spec, q)) return [...spec.filters, ...q.filters.filter((f) => !spec.filters.some((x) => sameFilter(x, f)))];
  // Chips that include all of q ("Only overdue" includes "Only open") go off with it.
  const contains = (o: QuickFilter) => q.filters.every((f) => o.filters.some((x) => sameFilter(x, f)));
  const lit = all.filter((o) => o.id !== q.id && isQuickFilterOn(spec, o));
  const off = [q, ...lit.filter(contains)];
  const stay = lit.filter((o) => !contains(o));
  const keep = (f: ReportFilter) => !off.some((o) => o.filters.some((x) => sameFilter(x, f))) || stay.some((o) => o.filters.some((x) => sameFilter(x, f)));
  return spec.filters.filter(keep);
}
