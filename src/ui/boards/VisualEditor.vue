<script setup lang="ts">
import { computed } from 'vue';
import { defaultSize, VISUAL_SIZES, type DatasetDef, type FieldInfo, type VisualDef, type VisualKind, type VisualSize } from '../../engine';
import { clone, type Editable } from '../datasets/editable';
import FormulaInput from '../datasets/FormulaInput.vue';
import SummaryEditor from '../datasets/SummaryEditor.vue';

// ==============================================================================================
// VISUAL EDITOR: the classic editor for a visual on a saved dataset.
// This file is organised in modules; each starts with a MODULE banner that says what it does.
//
//    1. INPUTS AND CHOICES
//    2. DERIVED
//    3. EDITS
//
// The template is marked with REGION comments that name each part of the screen.
// ==============================================================================================

// ==============================================================================================
// MODULE 1 · INPUTS AND CHOICES
// The visual being edited, the datasets, and the words for types, sizes and pivots.
// ==============================================================================================
const props = defineProps<{
  datasets: readonly DatasetDef[];
  fieldsOf: (datasetId: string) => readonly FieldInfo[];
  problems: readonly string[];
}>();
const v = defineModel<Editable<VisualDef>>('visual', { required: true });
const emit = defineEmits<{ done: []; cancel: [] }>();

const KINDS: { kind: VisualKind; label: string }[] = [
  { kind: 'kpi', label: 'KPI tile (one number)' },
  { kind: 'bar', label: 'Bar chart' },
  { kind: 'stackedBar', label: 'Stacked bar chart' },
  { kind: 'line', label: 'Line chart' },
  { kind: 'donut', label: 'Donut' },
  { kind: 'table', label: 'Table of rows' },
  { kind: 'pivot', label: 'Pivot table' },
];
const SIZES: Record<VisualSize, string> = { s: 'Quarter width', m: 'Third width', l: 'Half width', xl: 'Full width' };
const PIVOT_LABEL: Partial<Record<VisualKind, string>> = {
  bar: 'Series per (optional)',
  stackedBar: 'Stack by',
  line: 'One line per (optional)',
  pivot: 'Columns per',
};

// ==============================================================================================
// MODULE 2 · DERIVED
// The dataset's fields, whether the visual is a chart, and whether the dataset's summary can be
// copied.
// ==============================================================================================
const fields = computed(() => props.fieldsOf(v.value.dataset));
const isChart = computed(() => ['bar', 'stackedBar', 'line', 'donut'].includes(v.value.kind));
const dataset = computed(() => props.datasets.find((d) => d.id === v.value.dataset));
const canCopy = computed(() => !!dataset.value && (dataset.value.groupBy.length > 0 || dataset.value.measures.length > 0));

// ==============================================================================================
// MODULE 3 · EDITS
// Changing the type (keeping what fits), copying the summary, changing the dataset and the
// sort.
// ==============================================================================================
/** Keeps what fits the new type and fills in what it needs. */
function setKind(kind: VisualKind) {
  if (kind !== v.value.kind) v.value.size = defaultSize(kind);
  v.value.kind = kind;
  const first = fields.value.find((f) => f.dataType === 'enum') ?? fields.value[0];
  const count = { id: 'count', label: 'Count', op: 'count' as const };
  if (kind === 'table') {
    v.value.groupBy = [];
    v.value.measures = [];
    delete v.value.pivot;
    return;
  }
  delete v.value.sort;
  delete v.value.limit;
  if (v.value.measures.length === 0) v.value.measures.push(count);
  if (kind === 'kpi') {
    v.value.groupBy = [];
    v.value.measures = v.value.measures.slice(0, 1);
    delete v.value.pivot;
    return;
  }
  if (v.value.groupBy.length === 0 && first) v.value.groupBy.push({ field: first.id, ...(first.dataType === 'date' ? { bucket: 'month' as const } : {}) });
  if (kind !== 'pivot') v.value.groupBy = v.value.groupBy.slice(0, 1);
  if (kind === 'donut') {
    v.value.measures = v.value.measures.slice(0, 1);
    delete v.value.pivot;
  }
}

/** Copies the grouping and values of the dataset's own summary. */
function copySummary() {
  const d = dataset.value;
  if (!d) return;
  const s = clone({ groupBy: d.groupBy, measures: d.measures.length ? d.measures : [{ id: 'count', label: 'Count', op: 'count' as const }], pivot: d.pivot });
  v.value.groupBy = v.value.kind === 'pivot' ? s.groupBy : s.groupBy.slice(0, v.value.kind === 'kpi' ? 0 : 1);
  v.value.measures = v.value.kind === 'kpi' || v.value.kind === 'donut' ? s.measures.slice(0, 1) : s.measures;
  if (s.pivot && v.value.kind !== 'kpi' && v.value.kind !== 'donut' && v.value.measures.length === 1) v.value.pivot = s.pivot;
  else delete v.value.pivot;
}
function setDataset(id: string) {
  v.value.dataset = id;
  // Fields of another dataset may not exist: start from that dataset's summary, or the defaults.
  v.value.columns = [];
  delete v.value.where;
  delete v.value.sort;
  v.value.groupBy = [];
  v.value.measures = [];
  delete v.value.pivot;
  if (canCopy.value) copySummary();
  setKind(v.value.kind);
}
function setSort(field: string) {
  if (!field) delete v.value.sort;
  else v.value.sort = { field, direction: v.value.sort?.direction ?? 'asc' };
}
</script>

<template>
  <section
    class="visual-editor panel"
    aria-label="Edit visual"
    data-testid="visual-editor"
  >
    <h3>Visual</h3>
    <!-- ===== REGION · TITLE, DATASET AND TYPE ===== -->
    <label class="field"><span>Title</span>
      <input
        v-model="v.title"
        type="text"
        data-testid="visual-title"
      >
    </label>
    <label class="field"><span>Dataset</span>
      <select
        :value="v.dataset"
        data-testid="visual-dataset"
        @change="setDataset(($event.target as HTMLSelectElement).value)"
      >
        <option
          v-for="d in datasets"
          :key="d.id"
          :value="d.id"
        >{{ d.name }}</option>
      </select>
    </label>
    <label class="field"><span>Type</span>
      <select
        :value="v.kind"
        data-testid="visual-kind"
        @change="setKind(($event.target as HTMLSelectElement).value as VisualKind)"
      >
        <option
          v-for="k in KINDS"
          :key="k.kind"
          :value="k.kind"
        >{{ k.label }}</option>
      </select>
    </label>

    <!-- ===== REGION · SUMMARY: copy from the dataset, group by and values ===== -->
    <button
      v-if="v.kind !== 'table' && canCopy"
      type="button"
      class="secondary"
      data-testid="copy-summary"
      @click="copySummary"
    >
      Use the dataset's grouping and values
    </button>

    <SummaryEditor
      v-model:dataset="v"
      :fields="fields"
      :mode="v.kind === 'table' ? 'rows' : 'summary'"
      :show-groups="v.kind !== 'kpi'"
      :show-pivot="!!PIVOT_LABEL[v.kind]"
      :pivot-label="PIVOT_LABEL[v.kind] ?? ''"
      :group-label="isChart ? 'Categories' : 'Rows'"
    />

    <!-- ===== REGION · ONLY ROWS WHERE ===== -->
    <label class="field"><span>Only rows where (optional)</span>
      <FormulaInput
        :model-value="v.where ?? ''"
        :fields="fields"
        label="Visual condition"
        placeholder="e.g. overdue"
        optional
        testid="visual-where"
        @update:model-value="(s: string) => (s.trim() ? (v.where = s) : delete v.where)"
      />
    </label>

    <!-- ===== REGION · TABLE: sort and row limit ===== -->
    <template v-if="v.kind === 'table'">
      <div class="cond">
        <label class="field"><span>Sort by</span>
          <select
            :value="v.sort?.field ?? ''"
            data-testid="visual-sort"
            @change="setSort(($event.target as HTMLSelectElement).value)"
          >
            <option value="">As they come</option>
            <option
              v-for="f in fields"
              :key="f.id"
              :value="f.id"
            >{{ f.label }}</option>
          </select>
        </label>
        <label
          v-if="v.sort"
          class="field"
        ><span>Order</span>
          <select
            v-model="v.sort.direction"
            aria-label="Sort order"
          >
            <option value="asc">Low to high</option>
            <option value="desc">High to low</option>
          </select>
        </label>
        <label class="field"><span>At most</span>
          <input
            type="number"
            min="1"
            max="5000"
            :value="v.limit ?? 200"
            aria-label="Maximum rows"
            @change="(e: Event) => (v.limit = Math.max(1, Math.round(Number((e.target as HTMLInputElement).value)) || 200))"
          >
        </label>
      </div>
    </template>

    <!-- ===== REGION · SIZE ===== -->
    <label class="field"><span>Size</span>
      <select
        v-model="v.size"
        data-testid="visual-size"
      >
        <option
          v-for="s in VISUAL_SIZES"
          :key="s"
          :value="s"
        >{{ SIZES[s] }}</option>
      </select>
    </label>

    <!-- ===== REGION · PROBLEMS AND BUTTONS ===== -->
    <ul
      v-if="problems.length"
      class="problems"
      data-testid="visual-problems"
    >
      <li
        v-for="p in problems"
        :key="p"
      >
        {{ p }}
      </li>
    </ul>
    <div class="row">
      <button
        type="button"
        class="primary"
        data-testid="visual-done"
        :disabled="problems.length > 0"
        @click="emit('done')"
      >
        Done
      </button>
      <button
        type="button"
        class="secondary"
        @click="emit('cancel')"
      >
        Cancel
      </button>
    </div>
  </section>
</template>
