/**
 * DEVELOPER NOTE – helpers for editing settings in forms
 * Settings are read-only types in the engine. To edit them with v-model we make a writable copy
 * (clone) and turn it back into a plain object before saving.
 */
import type { AttributeDef, FilterGroup, FilterNode, Predicate } from '../../api/types';
import type { DatasetDef } from '../../engine';

/** Deeply writable copy of a readonly type, for v-model editing. */
export type Editable<T> = T extends readonly (infer U)[]
  ? Editable<U>[]
  : T extends object
    ? { -readonly [K in keyof T]: Editable<T[K]> }
    : T;

export type EditableDataset = Editable<DatasetDef>;
export type EditableGroup = Editable<FilterGroup>;
export type EditablePredicate = Editable<Predicate>;

export const clone = <T>(v: T): Editable<T> => JSON.parse(JSON.stringify(v)) as Editable<T>;

export const isGroup = (n: Editable<FilterNode>): n is EditableGroup => 'combine' in n;

/** The base filter is edited as one top-level group; empty groups are dropped when saving. */
export function toGroup(filter: FilterNode | undefined): EditableGroup {
  if (!filter) return { combine: 'and', items: [] };
  const f = clone(filter);
  return isGroup(f) ? f : { combine: 'and', items: [f] };
}

/** Returns a plain (non-reactive) copy, safe to hand to the engine and the gateway. */
export function fromGroup(group: EditableGroup): FilterNode | undefined {
  const items = clone(group).items
    .map((n) => (isGroup(n) ? fromGroup(n) : n))
    .filter((n): n is FilterNode => n !== undefined);
  if (items.length === 0) return undefined;
  if (items.length === 1) return items[0];
  return { combine: group.combine, items };
}

export function defaultPredicate(attributes: readonly AttributeDef[]): EditablePredicate | null {
  const a = attributes.find((x) => x.dataType === 'enum') ?? attributes[0];
  if (!a) return null;
  return { attribute: a.name, op: 'eq', value: a.values?.[0] ?? '' };
}
