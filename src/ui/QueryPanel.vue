<!--
  DEVELOPER NOTE – the Explore tab's query form
  Pick an object type, the attributes to show, filters and sort. Filters and sort only offer
  indexed attributes (the index cannot filter on others).
-->
<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { AttributeDef, FilterNode, FilterOp, Predicate, QuerySpec, SchemaResponse } from '../api/types';
import { isIndexed } from '../engine';

const props = defineProps<{ schema: SchemaResponse; busy: boolean }>();
const emit = defineEmits<{ run: [spec: QuerySpec] }>();

interface FilterRow {
  key: number;
  attribute: string;
  op: FilterOp;
  value: string;
}

const OP_LABELS: Record<FilterOp, string> = {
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

const concept = ref(props.schema.concepts[0]?.name ?? '');
const selected = ref<string[]>([]);
const filters = ref<FilterRow[]>([]);
const combine = ref<'and' | 'or'>('and');
const orderAttr = ref('');
const orderDir = ref<'asc' | 'desc'>('asc');
let nextKey = 1;

const def = computed(() => props.schema.concepts.find((c) => c.name === concept.value));
const attributes = computed<readonly AttributeDef[]>(() => def.value?.attributes ?? []);
/** The search runs on the index: filter and sort only on indexed attributes. */
const indexedAttributes = computed(() => attributes.value.filter(isIndexed));

watch(
  concept,
  () => {
    // Classification attributes that are not indexed cost a database read per object: off by default.
    selected.value = indexedAttributes.value.map((a) => a.name);
    filters.value = [];
    orderAttr.value = '';
  },
  { immediate: true },
);

function attrDef(name: string): AttributeDef | undefined {
  return attributes.value.find((a) => a.name === name);
}

function opsFor(name: string): FilterOp[] {
  const t = attrDef(name)?.dataType;
  if (t === 'number' || t === 'date') return ['eq', 'gt', 'gte', 'lt', 'lte', 'isEmpty', 'notEmpty'];
  if (t === 'enum' || t === 'bool') return ['eq', 'neq', 'isEmpty', 'notEmpty'];
  return ['eq', 'neq', 'contains', 'isEmpty', 'notEmpty'];
}

function addFilter() {
  const first = indexedAttributes.value.find((a) => a.dataType === 'enum') ?? indexedAttributes.value[0];
  if (!first) return;
  filters.value.push({ key: nextKey++, attribute: first.name, op: 'eq', value: first.values?.[0] ?? '' });
}

function onAttributeChange(row: FilterRow) {
  const a = attrDef(row.attribute);
  if (!opsFor(row.attribute).includes(row.op)) row.op = 'eq';
  row.value = a?.values?.[0] ?? '';
}

const needsValue = (op: FilterOp) => op !== 'isEmpty' && op !== 'notEmpty';

function toPredicate(row: FilterRow): Predicate {
  if (!needsValue(row.op)) return { attribute: row.attribute, op: row.op };
  const t = attrDef(row.attribute)?.dataType;
  const value = t === 'number' ? Number(row.value) : t === 'bool' ? row.value === 'true' : row.value;
  return { attribute: row.attribute, op: row.op, value };
}

function run() {
  const predicates = filters.value.map(toPredicate);
  const filter: FilterNode | undefined =
    predicates.length === 0 ? undefined : predicates.length === 1 ? predicates[0] : { combine: combine.value, items: predicates };
  emit('run', {
    concept: concept.value,
    select: attributes.value.map((a) => a.name).filter((n) => selected.value.includes(n)),
    ...(filter ? { filter } : {}),
    ...(orderAttr.value ? { orderBy: { attribute: orderAttr.value, direction: orderDir.value } } : {}),
  });
}

defineExpose({ run });
</script>

<template>
  <form
    class="panel"
    aria-label="Query"
    @submit.prevent="run"
  >
    <label class="field">
      <span>Concept</span>
      <select
        id="q-concept"
        v-model="concept"
        data-testid="concept"
      >
        <option
          v-for="c in schema.concepts"
          :key="c.name"
          :value="c.name"
        >
          {{ c.displayName }}
        </option>
      </select>
    </label>

    <fieldset class="field">
      <legend>Fields</legend>
      <label
        v-for="a in attributes"
        :key="a.name"
        class="check"
      >
        <input
          v-model="selected"
          type="checkbox"
          :value="a.name"
        >
        {{ a.displayName }}
        <span
          v-if="!isIndexed(a)"
          class="idx-note"
          title="Classification attribute that is not indexed: read from the database for each object (at most a few hundred per query)"
        >(classification, not indexed)</span>
      </label>
    </fieldset>

    <fieldset class="field">
      <legend>Filters</legend>
      <div
        v-if="filters.length > 1"
        class="combine"
      >
        Match
        <select
          v-model="combine"
          aria-label="Match all or any filter"
        >
          <option value="and">
            all filters
          </option>
          <option value="or">
            any filter
          </option>
        </select>
      </div>
      <div
        v-for="(row, i) in filters"
        :key="row.key"
        class="filter"
        :data-testid="`filter-${i}`"
      >
        <select
          v-model="row.attribute"
          aria-label="Filter field"
          @change="onAttributeChange(row)"
        >
          <option
            v-for="a in indexedAttributes"
            :key="a.name"
            :value="a.name"
          >
            {{ a.displayName }}
          </option>
        </select>
        <select
          v-model="row.op"
          aria-label="Filter operator"
        >
          <option
            v-for="op in opsFor(row.attribute)"
            :key="op"
            :value="op"
          >
            {{ OP_LABELS[op] }}
          </option>
        </select>
        <template v-if="needsValue(row.op)">
          <select
            v-if="attrDef(row.attribute)?.values"
            v-model="row.value"
            aria-label="Filter value"
          >
            <option
              v-for="v in attrDef(row.attribute)?.values"
              :key="v"
              :value="v"
            >
              {{ v }}
            </option>
          </select>
          <input
            v-else
            v-model="row.value"
            aria-label="Filter value"
            :type="attrDef(row.attribute)?.dataType === 'date' ? 'date' : attrDef(row.attribute)?.dataType === 'number' ? 'number' : 'text'"
          >
        </template>
        <button
          type="button"
          class="link"
          :aria-label="`Remove filter ${i + 1}`"
          @click="filters.splice(i, 1)"
        >
          Remove
        </button>
      </div>
      <button
        type="button"
        class="secondary"
        data-testid="add-filter"
        @click="addFilter"
      >
        Add filter
      </button>
    </fieldset>

    <fieldset class="field">
      <legend>Sort</legend>
      <div class="filter">
        <select
          v-model="orderAttr"
          aria-label="Sort by"
        >
          <option value="">
            No sorting
          </option>
          <option
            v-for="a in indexedAttributes"
            :key="a.name"
            :value="a.name"
          >
            {{ a.displayName }}
          </option>
        </select>
        <select
          v-model="orderDir"
          aria-label="Sort direction"
          :disabled="!orderAttr"
        >
          <option value="asc">
            Ascending
          </option>
          <option value="desc">
            Descending
          </option>
        </select>
      </div>
    </fieldset>

    <button
      type="submit"
      class="primary"
      data-testid="run"
      :disabled="busy || selected.length === 0"
    >
      {{ busy ? 'Running…' : 'Run query' }}
    </button>
  </form>
</template>
