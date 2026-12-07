<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { SchemaResponse } from '../../api/types';
import {
  autoTitle,
  BUCKETS,
  compileReport,
  defaultSize,
  defaultValueFor,
  EMPTY_KEY,
  emptyReport,
  FILTER_OP_LABELS,
  filterOpsFor,
  MAX_REPORT_FILTERS,
  MAX_TABLE_LIMIT,
  modelFieldMap,
  nextId,
  reportBase,
  reportFields,
  rootLabel,
  smartWell,
  VALUE_OP_LABELS,
  valueLabel,
  valueOpsFor,
  VISUAL_SIZES,
  type Bucket,
  type DatasetDef,
  type MeasureOp,
  type ModelField,
  type ReportFilterOp,
  type VisualDef,
  type VisualKind,
  type VisualSize,
} from '../../engine';
import { clone, type Editable } from '../datasets/editable';

const props = defineProps<{
  schema: SchemaResponse;
  datasets: readonly DatasetDef[];
  /** Values a field has in the visual's data, for filter choices. */
  choices: (field: string) => string[];
}>();
const v = defineModel<Editable<VisualDef>>('visual', { required: true });
const emit = defineEmits<{ close: [] }>();

type WellId = 'axis' | 'values' | 'legend' | 'columns' | 'filters';
interface Well {
  id: WellId;
  label: string;
  max: number;
}

const KINDS: { kind: VisualKind; label: string }[] = [
  { kind: 'kpi', label: 'KPI' },
  { kind: 'bar', label: 'Bar' },
  { kind: 'stackedBar', label: 'Stacked' },
  { kind: 'line', label: 'Line' },
  { kind: 'donut', label: 'Donut' },
  { kind: 'table', label: 'Table' },
  { kind: 'pivot', label: 'Matrix' },
];
const SIZES: Record<VisualSize, string> = { s: 'Quarter width', m: 'Third width', l: 'Half width', xl: 'Full width' };

const FIELD_TYPE = 'text/x-insight-field';
const byId = (id: string) => props.datasets.find((d) => d.id === id);

function wellsFor(kind: VisualKind): Well[] {
  const filters: Well = { id: 'filters', label: 'Filters on this visual', max: MAX_REPORT_FILTERS };
  switch (kind) {
    case 'kpi':
      return [{ id: 'values', label: 'Value', max: 1 }, filters];
    case 'donut':
      return [{ id: 'axis', label: 'Slices', max: 1 }, { id: 'values', label: 'Value', max: 1 }, filters];
    case 'table':
      return [{ id: 'columns', label: 'Columns', max: 30 }, filters];
    case 'pivot':
      return [{ id: 'axis', label: 'Rows', max: 3 }, { id: 'legend', label: 'Columns', max: 1 }, { id: 'values', label: 'Values', max: 10 }, filters];
    default:
      return [
        { id: 'axis', label: 'X-axis', max: 1 },
        { id: 'values', label: 'Values', max: 10 },
        { id: 'legend', label: kind === 'stackedBar' ? 'Stack by' : kind === 'line' ? 'One line per' : 'Legend (split by)', max: 1 },
        filters,
      ];
  }
}

const spec = computed(() => v.value.report ?? emptyReport(props.schema.concepts[0]?.name));
const compiled = computed(() => compileReport(clone(v.value) as VisualDef, props.schema, byId));
const fields = computed(() => modelFieldMap(compiled.value.groups));
const root = computed(() => {
  const base = reportBase(clone(v.value) as VisualDef, byId);
  return base ? rootLabel(props.schema, base, spec.value) : '';
});
const wells = computed(() => wellsFor(v.value.kind));
const used = computed(() => new Set(reportFields(spec.value)));
const active = ref<WellId | null>(null);
const search = ref('');
const label = (id: string) => fields.value.get(id)?.fullLabel ?? id;

// ---- keep the visual in step with its wells ---------------------------------------------------
let lastAuto = autoTitle(clone(v.value) as VisualDef, props.schema, byId);
function sync() {
  const c = compileReport(clone(v.value) as VisualDef, props.schema, byId);
  const out = clone(c.visual);
  v.value.groupBy = out.groupBy;
  v.value.measures = out.measures;
  v.value.columns = out.columns;
  if (out.pivot) v.value.pivot = out.pivot;
  else delete v.value.pivot;
  if (out.where) v.value.where = out.where;
  else delete v.value.where;
  const title = autoTitle(clone(v.value) as VisualDef, props.schema, byId);
  if (v.value.title === lastAuto || !v.value.title.trim()) v.value.title = title;
  lastAuto = title;
}
const r = () => {
  v.value.report ??= clone(spec.value);
  return v.value.report;
};
watch(
  () => v.value.id,
  () => {
    lastAuto = autoTitle(clone(v.value) as VisualDef, props.schema, byId);
    active.value = null;
    search.value = '';
  },
);

// ---- root, type and size ----------------------------------------------------------------------
const rootValue = computed(() => (spec.value.concept ? `c:${spec.value.concept}` : `d:${v.value.dataset}`));
function setRoot(value: string) {
  // Fields belong to the old object type, so the wells start again, with a count.
  const count = { values: [{ id: 'm1', op: 'count' as MeasureOp }] };
  if (value.startsWith('c:')) {
    v.value.dataset = '';
    v.value.report = clone({ ...emptyReport(value.slice(2)), ...(v.value.kind === 'table' ? {} : count) });
  } else {
    v.value.dataset = value.slice(2);
    v.value.report = clone({ ...emptyReport(), ...(v.value.kind === 'table' ? {} : count) });
  }
  sync();
}
function setKind(kind: VisualKind) {
  if (kind === v.value.kind) return;
  v.value.size = defaultSize(kind);
  v.value.kind = kind;
  const s = r();
  if (kind === 'table') {
    if (s.columns.length === 0) s.columns = [...new Set([...s.axis.map((g) => g.field), ...(s.legend ? [s.legend.field] : [])])];
    if (s.columns.length === 0 && fields.value.has('name')) s.columns = ['name'];
  } else {
    if (s.axis.length === 0 && s.columns.length && kind !== 'kpi') {
      const first = s.columns.find((c) => fields.value.get(c)?.dataType !== 'number');
      if (first) s.axis = [{ field: first }];
    }
    if (s.values.length === 0) s.values = [{ id: 'm1', op: 'count' }];
    if (kind !== 'pivot') s.axis = s.axis.slice(0, 1);
    if (kind === 'kpi' || kind === 'donut') s.values = s.values.slice(0, 1);
    delete v.value.sort;
    delete v.value.limit;
  }
  sync();
}

// ---- adding fields to wells -------------------------------------------------------------------
function add(well: WellId, f: ModelField) {
  const s = r();
  const w = wells.value.find((x) => x.id === well);
  if (!w) return;
  if (well === 'axis') {
    if (s.axis.some((g) => g.field === f.id)) return;
    const g = { field: f.id, ...(f.dataType === 'date' ? { bucket: 'month' as Bucket } : {}) };
    s.axis = w.max === 1 ? [g] : [...s.axis, g].slice(0, w.max);
  } else if (well === 'legend') {
    s.legend = { field: f.id, ...(f.dataType === 'date' ? { bucket: 'month' as Bucket } : {}) };
  } else if (well === 'values') {
    const value = defaultValueFor(f, nextId('m', s.values.map((x) => x.id)));
    s.values = w.max === 1 ? [value] : [...s.values, value].slice(0, w.max);
  } else if (well === 'columns') {
    if (!s.columns.includes(f.id)) s.columns.push(f.id);
  } else {
    if (s.filters.length >= MAX_REPORT_FILTERS) return;
    const op = filterOpsFor(f.dataType)[0] as ReportFilterOp;
    s.filters.push({ field: f.id, op, ...(op === 'in' ? { values: [] } : {}) });
  }
  sync();
}
function pick(f: ModelField) {
  const target = active.value && wells.value.some((w) => w.id === active.value) ? active.value : smartWell(v.value.kind, spec.value, f);
  add(target, f);
}
function addCount() {
  const s = r();
  const max = wells.value.find((w) => w.id === 'values')?.max ?? 1;
  const value = { id: nextId('m', s.values.map((x) => x.id)), op: 'count' as MeasureOp };
  s.values = max === 1 ? [value] : [...s.values, value];
  sync();
}
function onDragStart(e: DragEvent, f: ModelField) {
  e.dataTransfer?.setData(FIELD_TYPE, f.id);
  if (e.dataTransfer) e.dataTransfer.effectAllowed = 'copy';
}
function onDrop(well: WellId, e: DragEvent) {
  const id = e.dataTransfer?.getData(FIELD_TYPE);
  const f = id ? fields.value.get(id) : undefined;
  if (f) add(well, f);
}
const dragOver = (e: DragEvent) => {
  if (e.dataTransfer?.types.includes(FIELD_TYPE)) e.preventDefault();
};

// ---- editing what is in a well ----------------------------------------------------------------
function removeFrom(well: WellId, index: number) {
  const s = r();
  if (well === 'axis') s.axis.splice(index, 1);
  else if (well === 'legend') delete s.legend;
  else if (well === 'values') s.values.splice(index, 1);
  else if (well === 'columns') s.columns.splice(index, 1);
  else s.filters.splice(index, 1);
  sync();
}
function setBucket(g: { bucket?: Bucket }, bucket: string) {
  g.bucket = bucket as Bucket;
  sync();
}
function setValueOp(index: number, op: string) {
  const x = r().values[index];
  if (!x) return;
  x.op = op as MeasureOp;
  sync();
}
function setFilterOp(index: number, op: string) {
  const f = r().filters[index];
  if (!f) return;
  f.op = op as ReportFilterOp;
  if (op === 'in' || op === 'notIn') f.values ??= [];
  else delete f.values;
  if (!['before', 'after', 'gt', 'lt'].includes(op)) delete f.value;
  sync();
}
function toggleFilterValue(index: number, value: string, on: boolean) {
  const f = r().filters[index];
  if (!f) return;
  const now = f.values ?? [];
  f.values = on ? [...now, value] : now.filter((x) => x !== value);
  sync();
}
function filterChoices(field: string): string[] {
  const f = fields.value.get(field);
  const seen = props.choices(field);
  const known = f?.values ? [...f.values, ...seen.filter((x) => !f.values?.includes(x))] : seen;
  return known.slice(0, 200);
}

// ---- the field list ---------------------------------------------------------------------------
const rootOptions = computed(() => [
  ...props.schema.concepts.map((c) => ({ value: `c:${c.name}`, label: c.displayName })),
  ...props.datasets.map((d) => ({ value: `d:${d.id}`, label: `Dataset: ${d.name}` })),
]);
const shownGroups = computed(() => {
  // Every word must appear somewhere: "change action name" finds "Change Action › Name".
  const words = search.value.toLowerCase().split(/\s+/).filter(Boolean);
  const hit = (text: string) => words.every((w) => text.toLowerCase().includes(w));
  return compiled.value.groups
    .map((g) => ({ ...g, fields: words.length ? g.fields.filter((f) => hit(`${f.fullLabel} ${g.via}`)) : g.fields }))
    .filter((g) => g.fields.length > 0);
});
const typeIcon = (f: ModelField) => (f.dataType === 'number' ? '#' : f.dataType === 'date' ? 'D' : f.source === 'calculated' ? 'fx' : 'Aa');
const tableColumns = computed(() => spec.value.columns.filter((c) => fields.value.has(c)));
</script>

<template>
  <aside
    class="report-pane"
    aria-label="Build this visual"
    data-testid="report-pane"
  >
    <div class="pane-col">
      <header class="row">
        <h2>Visual</h2>
        <button
          type="button"
          class="link end-link"
          data-testid="pane-done"
          @click="emit('close')"
        >
          Done
        </button>
      </header>
      <label class="pane-label">Title
        <input
          v-model="v.title"
          type="text"
          data-testid="visual-title"
        >
      </label>
      <div
        class="kinds"
        role="group"
        aria-label="Visual type"
      >
        <button
          v-for="k in KINDS"
          :key="k.kind"
          type="button"
          :aria-pressed="v.kind === k.kind"
          :data-testid="`kind-${k.kind}`"
          @click="setKind(k.kind)"
        >
          {{ k.label }}
        </button>
      </div>

      <section
        v-for="w in wells"
        :key="w.id"
        class="well"
        :class="{ on: active === w.id }"
        :data-testid="`well-${w.id}`"
        @dragover="dragOver"
        @drop.prevent="onDrop(w.id, $event)"
      >
        <button
          type="button"
          class="well-head"
          :aria-pressed="active === w.id"
          :title="`Click a field to put it in ${w.label}`"
          @click="active = active === w.id ? null : w.id"
        >
          {{ w.label }}
        </button>

        <template v-if="w.id === 'axis'">
          <div
            v-for="(g, i) in spec.axis"
            :key="g.field"
            class="slot"
          >
            <span>{{ label(g.field) }}</span>
            <select
              v-if="fields.get(g.field)?.dataType === 'date'"
              :value="g.bucket ?? 'month'"
              aria-label="Group dates by"
              @change="setBucket(r().axis[i]!, ($event.target as HTMLSelectElement).value)"
            >
              <option
                v-for="b in BUCKETS"
                :key="b"
                :value="b"
              >
                by {{ b }}
              </option>
            </select>
            <button
              type="button"
              class="link"
              :aria-label="`Remove ${label(g.field)}`"
              @click="removeFrom('axis', i)"
            >
              ✕
            </button>
          </div>
        </template>

        <div
          v-else-if="w.id === 'legend' && spec.legend"
          class="slot"
        >
          <span>{{ label(spec.legend.field) }}</span>
          <select
            v-if="fields.get(spec.legend.field)?.dataType === 'date'"
            :value="spec.legend.bucket ?? 'month'"
            aria-label="Group dates by"
            @change="setBucket(r().legend!, ($event.target as HTMLSelectElement).value)"
          >
            <option
              v-for="b in BUCKETS"
              :key="b"
              :value="b"
            >
              by {{ b }}
            </option>
          </select>
          <button
            type="button"
            class="link"
            :aria-label="`Remove ${label(spec.legend.field)}`"
            @click="removeFrom('legend', 0)"
          >
            ✕
          </button>
        </div>

        <template v-else-if="w.id === 'values'">
          <div
            v-for="(x, i) in spec.values"
            :key="x.id"
            class="slot value"
            :data-testid="`value-${i}`"
          >
            <span>{{ valueLabel({ ...x, label: '' }, fields, root) }}</span>
            <select
              v-if="x.field"
              :value="x.op"
              aria-label="How to combine"
              :data-testid="`value-op-${i}`"
              @change="setValueOp(i, ($event.target as HTMLSelectElement).value)"
            >
              <option
                v-for="op in valueOpsFor(fields.get(x.field)?.dataType)"
                :key="op"
                :value="op"
              >
                {{ VALUE_OP_LABELS[op] }}
              </option>
            </select>
            <button
              type="button"
              class="link"
              aria-label="Remove value"
              @click="removeFrom('values', i)"
            >
              ✕
            </button>
            <input
              :value="x.label ?? ''"
              type="text"
              class="rename"
              placeholder="Own name (optional)"
              aria-label="Name of this value"
              @change="r().values[i]!.label = ($event.target as HTMLInputElement).value; sync()"
            >
          </div>
          <button
            v-if="spec.values.length < w.max"
            type="button"
            class="link add-count"
            data-testid="add-count"
            @click="addCount"
          >
            + Count of {{ root }}
          </button>
        </template>

        <template v-else-if="w.id === 'columns'">
          <div
            v-for="(c, i) in spec.columns"
            :key="c"
            class="slot"
          >
            <span>{{ label(c) }}</span>
            <button
              type="button"
              class="link"
              :aria-label="`Remove ${label(c)}`"
              @click="removeFrom('columns', i)"
            >
              ✕
            </button>
          </div>
          <div
            v-if="tableColumns.length"
            class="slot"
          >
            <label class="pane-label">Sort by
              <select
                :value="v.sort?.field ?? ''"
                data-testid="table-sort"
                @change="(e) => { const f = (e.target as HTMLSelectElement).value; if (f) v.sort = { field: f, direction: v.sort?.direction ?? 'asc' }; else delete v.sort; }"
              >
                <option value="">(as found)</option>
                <option
                  v-for="c in tableColumns"
                  :key="c"
                  :value="c"
                >{{ label(c) }}</option>
              </select>
            </label>
            <select
              v-if="v.sort"
              v-model="v.sort.direction"
              aria-label="Sort direction"
            >
              <option value="asc">
                ascending
              </option>
              <option value="desc">
                descending
              </option>
            </select>
            <label class="pane-label">Rows
              <input
                :value="v.limit ?? 200"
                type="number"
                min="1"
                :max="MAX_TABLE_LIMIT"
                @change="v.limit = Math.min(MAX_TABLE_LIMIT, Math.max(1, Math.round(Number(($event.target as HTMLInputElement).value) || 200)))"
              >
            </label>
          </div>
        </template>

        <template v-else-if="w.id === 'filters'">
          <div
            v-for="(f, i) in spec.filters"
            :key="`${f.field}-${i}`"
            class="slot filter-slot"
            :data-testid="`filter-${i}`"
          >
            <span class="filter-name">{{ label(f.field) }}</span>
            <select
              :value="f.op"
              aria-label="Condition"
              :data-testid="`filter-op-${i}`"
              @change="setFilterOp(i, ($event.target as HTMLSelectElement).value)"
            >
              <option
                v-for="op in filterOpsFor(fields.get(f.field)?.dataType ?? 'string')"
                :key="op"
                :value="op"
              >
                {{ FILTER_OP_LABELS[op] }}
              </option>
            </select>
            <button
              type="button"
              class="link"
              aria-label="Remove filter"
              @click="removeFrom('filters', i)"
            >
              ✕
            </button>
            <div
              v-if="f.op === 'in' || f.op === 'notIn'"
              class="filter-values"
            >
              <label
                v-for="c in filterChoices(f.field)"
                :key="c"
                class="check"
              >
                <input
                  type="checkbox"
                  :checked="f.values?.includes(c)"
                  :data-testid="`filter-value-${i}-${c}`"
                  @change="toggleFilterValue(i, c, ($event.target as HTMLInputElement).checked)"
                >
                {{ c === EMPTY_KEY ? '(empty)' : c }}
              </label>
            </div>
            <input
              v-else-if="f.op === 'before' || f.op === 'after'"
              :value="f.value ?? ''"
              type="date"
              aria-label="Date"
              @change="r().filters[i]!.value = ($event.target as HTMLInputElement).value; sync()"
            >
            <input
              v-else-if="f.op === 'gt' || f.op === 'lt'"
              :value="f.value ?? ''"
              type="number"
              aria-label="Number"
              @change="r().filters[i]!.value = ($event.target as HTMLInputElement).value; sync()"
            >
          </div>
        </template>

        <p
          v-if="w.id !== 'filters' && (w.id === 'axis' ? spec.axis.length === 0 : w.id === 'legend' ? !spec.legend : w.id === 'values' ? spec.values.length === 0 : spec.columns.length === 0)"
          class="drop-hint"
        >
          Drag a field here
        </p>
        <p
          v-else-if="w.id === 'filters' && spec.filters.length === 0"
          class="drop-hint"
        >
          Drag a field here to filter
        </p>
      </section>

      <label class="pane-label">Size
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
      <ul
        v-if="compiled.problems.length"
        class="problems"
      >
        <li
          v-for="p in compiled.problems"
          :key="p"
        >
          {{ p }}
        </li>
      </ul>
    </div>

    <div class="pane-col data-col">
      <h2>Data</h2>
      <label class="pane-label">Count objects of
        <select
          :value="rootValue"
          data-testid="report-root"
          @change="setRoot(($event.target as HTMLSelectElement).value)"
        >
          <option
            v-for="o in rootOptions"
            :key="o.value"
            :value="o.value"
          >{{ o.label }}</option>
        </select>
      </label>
      <input
        v-model="search"
        type="search"
        placeholder="Search fields"
        aria-label="Search fields"
        data-testid="field-search"
      >
      <p class="small muted">
        Click a field, or drag it onto a box{{ active ? ` (now: ${wells.find((w) => w.id === active)?.label})` : '' }}.
      </p>
      <details
        v-for="(g, gi) in shownGroups"
        :key="g.key"
        class="fgroup-list"
        :open="gi === 0 || search.trim() !== ''"
      >
        <summary>
          <b>{{ g.label }}</b>
          <span
            v-if="g.via"
            class="small muted via"
          >{{ g.via }}</span>
        </summary>
        <button
          v-for="f in g.fields"
          :key="f.id"
          type="button"
          class="field-btn"
          :class="{ used: used.has(f.id) }"
          draggable="true"
          :data-testid="`field-${f.id}`"
          :title="f.fullLabel"
          @dragstart="onDragStart($event, f)"
          @click="pick(f)"
        >
          <span
            class="ficon"
            aria-hidden="true"
          >{{ typeIcon(f) }}</span>{{ f.label }}
        </button>
      </details>
    </div>
  </aside>
</template>
