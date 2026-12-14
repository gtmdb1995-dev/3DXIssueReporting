<script setup lang="ts">
import { computed } from 'vue';
import { BUCKETS, MEASURE_OPS, type FieldInfo, type MeasureOp } from '../../engine';
import type { EditableDataset } from './editable';
import FormulaInput from './FormulaInput.vue';

// ==============================================================================================
// SUMMARY EDITOR: the result of a dataset or visual: rows with chosen columns, or a summary
// (group by, values, pivot).
// This file is organised in modules; each starts with a MODULE banner that says what it does.
//
//    1. MODEL AND INPUTS
//    2. CHOICES
//    3. EDITS
//
// The template is marked with REGION comments that name each part of the screen.
// ==============================================================================================

// ==============================================================================================
// MODULE 1 · MODEL AND INPUTS
// The parts of a dataset or visual this editor changes, and its inputs.
// ==============================================================================================
/** The parts of a dataset (or a visual) this editor changes. */
export type SummaryModel = Pick<EditableDataset, 'groupBy' | 'measures' | 'pivot' | 'columns'>;

const props = withDefaults(
  defineProps<{
    fields: readonly FieldInfo[];
    /** Fixes the mode and hides the choice (used by the visual editor). */
    mode?: 'rows' | 'summary';
    showGroups?: boolean;
    showPivot?: boolean;
    pivotLabel?: string;
    groupLabel?: string;
  }>(),
  { mode: undefined, showGroups: true, showPivot: true, pivotLabel: 'Columns per (pivot, optional)', groupLabel: 'Group by' },
);
const ds = defineModel<SummaryModel>('dataset', { required: true });

// ==============================================================================================
// MODULE 2 · CHOICES
// Words for the value operations, and whether rows or a summary are shown.
// ==============================================================================================
const OP_LABELS: Record<MeasureOp, string> = {
  count: 'Count rows',
  countDistinct: 'Count different values of',
  sum: 'Sum of',
  avg: 'Average of',
  min: 'Lowest',
  max: 'Highest',
};
const summarise = computed(() => (props.mode ? props.mode === 'summary' : ds.value.measures.length > 0 || ds.value.groupBy.length > 0));
const dateFields = computed(() => props.fields.filter((f) => f.dataType === 'date'));
const hasTimeGroup = computed(() => ds.value.groupBy.some((g) => g.bucket));
const isDate = (id: string) => props.fields.find((f) => f.id === id)?.dataType === 'date';
const numericOrDate = (op: MeasureOp) =>
  props.fields.filter((f) => (op === 'sum' || op === 'avg' ? f.dataType === 'number' : true));

// ==============================================================================================
// MODULE 3 · EDITS
// Switching between rows and summary, adding groups and values, the pivot and the columns.
// ==============================================================================================
function setMode(on: boolean) {
  if (on) {
    if (ds.value.measures.length === 0) ds.value.measures.push({ id: 'count', label: 'Count', op: 'count' });
  } else {
    ds.value.groupBy = [];
    ds.value.measures = [];
    delete ds.value.pivot;
  }
}
function addGroup() {
  const f = props.fields.find((x) => x.dataType === 'enum' || x.dataType === 'person') ?? props.fields[0];
  if (f) ds.value.groupBy.push({ field: f.id, ...(f.dataType === 'date' ? { bucket: 'month' as const } : {}) });
}
function fixBucket(g: { field: string; bucket?: string }) {
  if (isDate(g.field)) g.bucket ??= 'month';
  else delete g.bucket;
}
function addMeasure() {
  let n = ds.value.measures.length + 1;
  while (ds.value.measures.some((m) => m.id === `m${n}`)) n++;
  ds.value.measures.push({ id: `m${n}`, label: 'Count', op: 'count' });
}
function setOp(i: number, op: MeasureOp) {
  const m = ds.value.measures[i];
  if (!m) return;
  m.op = op;
  if (op === 'count') delete m.field;
  else if (!m.field || !numericOrDate(op).some((f) => f.id === m.field)) m.field = numericOrDate(op)[0]?.id ?? '';
}
function setPivot(id: string) {
  if (!id) delete ds.value.pivot;
  else ds.value.pivot = { field: id, ...(isDate(id) ? { bucket: 'month' as const } : {}) };
}
function toggleColumn(id: string, on: boolean) {
  const all = ds.value.columns.length ? ds.value.columns : props.fields.map((f) => f.id);
  ds.value.columns = on ? props.fields.map((f) => f.id).filter((x) => x === id || all.includes(x)) : all.filter((x) => x !== id);
}
const shown = (id: string) => ds.value.columns.length === 0 || ds.value.columns.includes(id);
</script>

<template>
  <div class="editor-list">
    <!-- ===== REGION · ROWS OR SUMMARY switch ===== -->
    <div
      v-if="!mode"
      class="seg"
      role="radiogroup"
      aria-label="Result"
    >
      <label><input
        type="radio"
        :checked="!summarise"
        name="mode"
        @change="setMode(false)"
      > Individual rows</label>
      <label><input
        type="radio"
        :checked="summarise"
        name="mode"
        data-testid="mode-summary"
        @change="setMode(true)"
      > Summary (group and count)</label>
    </div>

    <!-- ===== REGION · ROWS: the columns to show ===== -->
    <fieldset
      v-if="!summarise"
      class="cols"
    >
      <legend>Columns</legend>
      <label
        v-for="f in fields"
        :key="f.id"
        class="check"
      >
        <input
          type="checkbox"
          :checked="shown(f.id)"
          @change="toggleColumn(f.id, ($event.target as HTMLInputElement).checked)"
        >
        {{ f.label }}
      </label>
    </fieldset>

    <!-- ===== REGION · SUMMARY: group by, values and pivot ===== -->
    <template v-else>
      <template v-if="showGroups">
        <h4>{{ groupLabel }}</h4>
        <div
          v-for="(g, i) in ds.groupBy"
          :key="'g' + i"
          class="cond"
          data-testid="group-by"
        >
          <select
            v-model="g.field"
            aria-label="Group by field"
            @change="fixBucket(g)"
          >
            <option
              v-for="f in fields"
              :key="f.id"
              :value="f.id"
            >
              {{ f.label }}
            </option>
          </select>
          <select
            v-if="isDate(g.field)"
            v-model="g.bucket"
            aria-label="Date bucket"
          >
            <option
              v-for="b in BUCKETS"
              :key="b"
              :value="b"
            >
              per {{ b }}
            </option>
          </select>
          <button
            type="button"
            class="link"
            @click="ds.groupBy.splice(i, 1)"
          >
            Remove
          </button>
        </div>
        <button
          type="button"
          class="secondary"
          data-testid="add-group"
          @click="addGroup"
        >
          Add grouping
        </button>
      </template>

      <h4>Values</h4>
      <div
        v-for="(m, i) in ds.measures"
        :key="'m' + i"
        class="card"
        data-testid="measure"
      >
        <label>Name
          <input
            v-model="m.label"
            type="text"
            aria-label="Measure name"
          >
        </label>
        <div class="cond">
          <select
            :value="m.op"
            aria-label="Calculation"
            @change="setOp(i, ($event.target as HTMLSelectElement).value as MeasureOp)"
          >
            <option
              v-for="op in MEASURE_OPS"
              :key="op"
              :value="op"
            >
              {{ OP_LABELS[op] }}
            </option>
          </select>
          <select
            v-if="m.op !== 'count'"
            v-model="m.field"
            aria-label="Measure field"
          >
            <option
              v-for="f in numericOrDate(m.op)"
              :key="f.id"
              :value="f.id"
            >
              {{ f.label }}
            </option>
          </select>
        </div>
        <label class="small">Only rows where (optional)
          <FormulaInput
            :model-value="m.where ?? ''"
            :fields="fields"
            label="Condition"
            placeholder="e.g. overdue"
            optional
            testid="measure-where"
            @update:model-value="(v: string) => (v.trim() ? (m.where = v) : delete m.where)"
          />
        </label>
        <label
          v-if="hasTimeGroup"
          class="small"
        >Place in time by
          <select
            :value="m.dateField ?? ''"
            aria-label="Date field for this value"
            @change="(e: Event) => { const v = (e.target as HTMLSelectElement).value; if (v) m.dateField = v; else delete m.dateField; }"
          >
            <option value="">the grouping date</option>
            <option
              v-for="f in dateFields"
              :key="f.id"
              :value="f.id"
            >{{ f.label }}</option>
          </select>
        </label>
        <button
          type="button"
          class="link"
          @click="ds.measures.splice(i, 1)"
        >
          Remove
        </button>
      </div>
      <button
        type="button"
        class="secondary"
        data-testid="add-measure"
        @click="addMeasure"
      >
        Add value
      </button>

      <template v-if="showPivot">
        <h4>{{ pivotLabel }}</h4>
        <div class="cond">
          <select
            :value="ds.pivot?.field ?? ''"
            aria-label="Pivot field"
            @change="setPivot(($event.target as HTMLSelectElement).value)"
          >
            <option value="">
              No pivot
            </option>
            <option
              v-for="f in fields"
              :key="f.id"
              :value="f.id"
            >
              {{ f.label }}
            </option>
          </select>
          <select
            v-if="ds.pivot && isDate(ds.pivot.field)"
            v-model="ds.pivot.bucket"
            aria-label="Pivot date bucket"
          >
            <option
              v-for="b in BUCKETS"
              :key="b"
              :value="b"
            >
              per {{ b }}
            </option>
          </select>
        </div>
      </template>
    </template>
  </div>
</template>
