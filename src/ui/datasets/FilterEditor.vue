<!--
  DEVELOPER NOTE – nested AND/OR filter builder. Only offers indexed attributes.
-->
<script setup lang="ts">
import type { AttributeDef, FilterOp } from '../../api/types';
import { defaultPredicate, isGroup, type EditableGroup, type EditablePredicate } from './editable';

const props = defineProps<{ attributes: readonly AttributeDef[]; nested?: boolean }>();
const group = defineModel<EditableGroup>('group', { required: true });
defineEmits<{ remove: [] }>();

const LABELS: Record<FilterOp, string> = {
  eq: 'is',
  neq: 'is not',
  in: 'is one of',
  contains: 'contains',
  gt: 'after / more than',
  gte: 'on or after / at least',
  lt: 'before / less than',
  lte: 'on or before / at most',
  isEmpty: 'is empty',
  notEmpty: 'is not empty',
};

const def = (name: string) => props.attributes.find((a) => a.name === name);
function ops(name: string): FilterOp[] {
  const t = def(name)?.dataType;
  if (t === 'number' || t === 'date') return ['eq', 'gt', 'gte', 'lt', 'lte', 'isEmpty', 'notEmpty'];
  if (t === 'enum') return ['eq', 'neq', 'in', 'isEmpty', 'notEmpty'];
  if (t === 'bool') return ['eq', 'isEmpty', 'notEmpty'];
  return ['eq', 'neq', 'contains', 'isEmpty', 'notEmpty'];
}
const needsValue = (op: FilterOp) => op !== 'isEmpty' && op !== 'notEmpty';

function addCondition() {
  const p = defaultPredicate(props.attributes);
  if (p) group.value.items.push(p);
}
function addGroup() {
  const p = defaultPredicate(props.attributes);
  group.value.items.push({ combine: group.value.combine === 'and' ? 'or' : 'and', items: p ? [p] : [] });
}
function onAttribute(p: EditablePredicate) {
  if (!ops(p.attribute).includes(p.op)) p.op = 'eq';
  setValueFor(p);
}
function setValueFor(p: EditablePredicate) {
  const a = def(p.attribute);
  if (!needsValue(p.op)) delete p.value;
  else if (p.op === 'in') p.value = a?.values?.slice(0, 1) ?? [];
  else if (a?.dataType === 'bool') p.value = true;
  else if (a?.dataType === 'number') p.value = typeof p.value === 'number' ? p.value : 0;
  else p.value = a?.values?.[0] ?? '';
}
function inputType(name: string) {
  const t = def(name)?.dataType;
  return t === 'date' ? 'date' : t === 'number' ? 'number' : 'text';
}
function setScalar(p: EditablePredicate, raw: string) {
  p.value = def(p.attribute)?.dataType === 'number' ? (raw === '' ? 0 : Number(raw)) : raw;
}
</script>

<template>
  <div :class="['fgroup', { nested }]">
    <div
      v-if="group.items.length > 1"
      class="combine"
    >
      Keep objects that match
      <select
        v-model="group.combine"
        aria-label="Match all or any condition"
      >
        <option value="and">
          all
        </option>
        <option value="or">
          any
        </option>
      </select>
      of these:
    </div>
    <template
      v-for="(item, i) in group.items"
      :key="i"
    >
      <FilterEditor
        v-if="isGroup(item)"
        v-model:group="group.items[i] as EditableGroup"
        :attributes="attributes"
        nested
        @remove="group.items.splice(i, 1)"
      />
      <div
        v-else
        class="cond"
        data-testid="condition"
      >
        <select
          v-model="item.attribute"
          aria-label="Field"
          @change="onAttribute(item)"
        >
          <option
            v-for="a in attributes"
            :key="a.name"
            :value="a.name"
          >
            {{ a.displayName }}
          </option>
        </select>
        <select
          v-model="item.op"
          aria-label="Operator"
          @change="setValueFor(item)"
        >
          <option
            v-for="op in ops(item.attribute)"
            :key="op"
            :value="op"
          >
            {{ LABELS[op] }}
          </option>
        </select>
        <template v-if="needsValue(item.op)">
          <select
            v-if="item.op === 'in'"
            v-model="item.value"
            multiple
            aria-label="Values"
            :size="Math.min(5, def(item.attribute)?.values?.length ?? 3)"
          >
            <option
              v-for="v in def(item.attribute)?.values"
              :key="v"
              :value="v"
            >
              {{ v }}
            </option>
          </select>
          <select
            v-else-if="def(item.attribute)?.values"
            v-model="item.value"
            aria-label="Value"
          >
            <option
              v-for="v in def(item.attribute)?.values"
              :key="v"
              :value="v"
            >
              {{ v }}
            </option>
          </select>
          <select
            v-else-if="def(item.attribute)?.dataType === 'bool'"
            v-model="item.value"
            aria-label="Value"
          >
            <option :value="true">
              yes
            </option>
            <option :value="false">
              no
            </option>
          </select>
          <input
            v-else
            :value="item.value"
            :type="inputType(item.attribute)"
            aria-label="Value"
            @input="setScalar(item, ($event.target as HTMLInputElement).value)"
          >
        </template>
        <button
          type="button"
          class="link"
          @click="group.items.splice(i, 1)"
        >
          Remove
        </button>
      </div>
    </template>
    <div class="row-actions">
      <button
        type="button"
        class="secondary"
        data-testid="add-condition"
        @click="addCondition"
      >
        Add condition
      </button>
      <button
        v-if="!nested"
        type="button"
        class="secondary"
        @click="addGroup"
      >
        Add group
      </button>
      <button
        v-if="nested"
        type="button"
        class="link"
        @click="$emit('remove')"
      >
        Remove group
      </button>
    </div>
  </div>
</template>
