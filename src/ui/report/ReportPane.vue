<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { SchemaResponse } from '../../api/types';
import {
  autoTitle,
  BUCKETS,
  BURNDOWN_BUCKETS,
  compileReport,
  defaultBurndown,
  defaultSize,
  defaultValueFor,
  EMPTY_KEY,
  emptyReport,
  FILTER_OP_LABELS,
  filterOpsFor,
  isQuickFilterOn,
  quickFiltersFor,
  reportHint,
  toggleQuickFilter,
  WELL_NAMES,
  MAX_HIGHLIGHTS,
  MAX_TOP,
  TOP_KINDS,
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
  type Level,
  type MeasureOp,
  type ModelField,
  type QuickFilter,
  type ReportFilterOp,
  type VisualDef,
  type VisualKind,
  type VisualSize,
} from '../../engine';
import { clone, type Editable } from '../datasets/editable';

// ==============================================================================================
// REPORT PANE: builds a report visual Power BI-style: pick a type, drop fields into wells, set
// the format. Left column: the visual; right column: the fields.
// This file is organised in modules; each starts with a MODULE banner that says what it does.
//
//    1. INPUTS AND CONSTANTS
//    2. WELLS PER VISUAL TYPE
//    3. STATE OF THE PANE
//    4. ONE-CLICK FILTERS
//    5. KEEP THE VISUAL IN STEP WITH ITS WELLS
//    6. ROOT, TYPE AND SIZE
//    7. ADDING FIELDS TO WELLS
//    8. EDITING WHAT IS IN A WELL
//    9. BURN DOWN
//   10. FORMAT
//   11. THE FIELD LIST
//
// The template is marked with REGION comments that name each part of the screen.
// ==============================================================================================

// ==============================================================================================
// MODULE 1 · INPUTS AND CONSTANTS
// The visual being built, the data model and datasets; the visual types, sizes and the drag-
// and-drop type.
// ==============================================================================================
const props = defineProps<{
  schema: SchemaResponse;
  datasets: readonly DatasetDef[];
  /** Values a field has in the visual's data, for filter choices. */
  choices: (field: string) => string[];
  /** The board's other tabs, for drill-through. */
  tabs?: readonly { id: string; name: string }[];
}>();
const v = defineModel<Editable<VisualDef>>('visual', { required: true });
const emit = defineEmits<{ close: [] }>();

type WellId = 'axis' | 'values' | 'legend' | 'columns' | 'filters';
interface Well {
  id: WellId;
  label: string;
  max: number;
  /** One line under the box: what it is for, in plain words. */
  hint: string;
}

/** The visual types in plain words; the tooltip says when to use one. */
const KINDS: { kind: VisualKind; label: string; hint: string }[] = [
  { kind: 'kpi', label: 'Number', hint: 'One number, e.g. how many Issues are open' },
  { kind: 'bar', label: 'Bars', hint: 'Compare groups, e.g. Issues per state' },
  { kind: 'stackedBar', label: 'Stacked bars', hint: 'Groups split in parts, e.g. per owner, by state' },
  { kind: 'line', label: 'Line', hint: 'How a number changes over time' },
  { kind: 'donut', label: 'Donut', hint: 'Shares of a whole, e.g. by priority' },
  { kind: 'table', label: 'List', hint: 'The objects themselves, one per row' },
  { kind: 'pivot', label: 'Cross table', hint: 'Counts in rows and columns, with totals' },
  { kind: 'burndown', label: 'Burn down', hint: 'How many are still open, period by period, up to today' },
];
const SIZES: Record<VisualSize, string> = { s: 'Quarter width', m: 'Third width', l: 'Half width', xl: 'Full width' };

const FIELD_TYPE = 'text/x-insight-field';
const byId = (id: string) => props.datasets.find((d) => d.id === id);

// ==============================================================================================
// MODULE 2 · WELLS PER VISUAL TYPE
// Which wells a visual type has (axis, values, legend, columns, filters) and their words.
// ==============================================================================================
function wellsFor(kind: VisualKind): Well[] {
  const filters: Well = { id: 'filters', label: WELL_NAMES.filters, max: MAX_REPORT_FILTERS, hint: 'Optional: which objects to count or list' };
  const show = (max: number): Well => ({ id: 'values', label: WELL_NAMES.values, max, hint: '"Count" counts the objects; a number field is added up' });
  switch (kind) {
    case 'kpi':
      return [show(1), filters];
    case 'donut':
      return [{ id: 'axis', label: WELL_NAMES.slices, max: 1, hint: 'What the slices are, e.g. Priority' }, show(1), filters];
    case 'table':
      return [{ id: 'columns', label: WELL_NAMES.columns, max: 30, hint: 'The columns of the list, in this order' }, filters];
    case 'burndown':
      return [{ id: 'legend', label: WELL_NAMES.linePer, max: 1, hint: 'Optional: one line per value, e.g. Context › Name' }, filters];
    case 'pivot':
      return [
        { id: 'axis', label: WELL_NAMES.rows, max: 3, hint: 'One row per value, e.g. Owner' },
        { id: 'legend', label: WELL_NAMES.pivotColumns, max: 1, hint: 'One column per value, e.g. Maturity State' },
        show(10),
        filters,
      ];
    default:
      return [
        { id: 'axis', label: WELL_NAMES.axis, max: 1, hint: kind === 'line' ? 'Usually a date, e.g. Created (per month)' : 'One bar per value, e.g. Maturity State or Owner' },
        show(10),
        {
          id: 'legend',
          label: kind === 'stackedBar' ? WELL_NAMES.stackBy : kind === 'line' ? WELL_NAMES.linePer : WELL_NAMES.legend,
          max: 1,
          hint: 'Optional: split each one by another field, e.g. Priority',
        },
        filters,
      ];
  }
}

// ==============================================================================================
// MODULE 3 · STATE OF THE PANE
// The compiled report, its fields, the open well, the field search, and the next step to finish
// the visual.
// ==============================================================================================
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
/** The next thing to do while the visual is unfinished, in plain words. */
const nextStep = computed(() => reportHint(clone(v.value) as VisualDef));

// ==============================================================================================
// MODULE 4 · ONE-CLICK FILTERS
// Chips such as "Only open" that add or remove a common filter.
// ==============================================================================================
const chips = computed(() => quickFiltersFor(fields.value));
const chipOn = (q: QuickFilter) => isQuickFilterOn(spec.value, q);
function toggleChip(q: QuickFilter) {
  const s = r();
  s.filters = clone(toggleQuickFilter(spec.value, q, chips.value));
  sync();
}

// ==============================================================================================
// MODULE 5 · KEEP THE VISUAL IN STEP WITH ITS WELLS
// After every change: recompile, copy grouping, values and filter into the visual, and keep an
// automatic title up to date.
// ==============================================================================================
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

// ==============================================================================================
// MODULE 6 · ROOT, TYPE AND SIZE
// What the visual is about (a concept or a saved dataset), its type (keeping what fits), and
// its size.
// ==============================================================================================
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
  if (kind === 'burndown') {
    const b = defaultBurndown(fields.value);
    if (b) v.value.burndown = b;
    const s = r();
    s.axis = [];
    s.values = [];
    s.columns = [];
    delete v.value.top;
    delete v.value.target;
    delete v.value.highlights;
    delete v.value.drillTo;
    delete v.value.sort;
    delete v.value.limit;
    sync();
    return;
  }
  delete v.value.burndown;
  // Format settings that the new type cannot use.
  if (!TOP_KINDS.includes(kind)) delete v.value.top;
  if (kind !== 'kpi') delete v.value.target;
  if (kind !== 'table') delete v.value.highlights;
  if (kind === 'kpi' || kind === 'table' || kind === 'pivot') delete v.value.drillTo;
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

// ==============================================================================================
// MODULE 7 · ADDING FIELDS TO WELLS
// Click or drag a field into a well; the smart well for a click; adding a count.
// ==============================================================================================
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

// ==============================================================================================
// MODULE 8 · EDITING WHAT IS IN A WELL
// Removing a field, the time bucket of a date, the value operation, and filter operations and
// values.
// ==============================================================================================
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
  if (!['before', 'after', 'gt', 'lt', 'lastDays'].includes(op)) delete f.value;
  if (op === 'lastDays') f.value ??= '30';
  sync();
}
function toggleFilterValue(index: number, value: string, on: boolean) {
  const f = r().filters[index];
  if (!f) return;
  const now = f.values ?? [];
  f.values = on ? [...now, value] : now.filter((x) => x !== value);
  sync();
}

// ==============================================================================================
// MODULE 9 · BURN DOWN
// When work starts and when it is done, the period, and the first period shown.
// ==============================================================================================
const dateFields = computed(() => [...fields.value.values()].filter((f) => f.path.length === 0 && f.dataType === 'date'));
function setBurndown(key: 'start' | 'end' | 'bucket' | 'from', value: string) {
  const b = { ...(v.value.burndown ?? defaultBurndown(fields.value) ?? { start: '', end: '' }) };
  if (key === 'bucket') b.bucket = value as Bucket;
  else if (key === 'from') {
    if (value) b.from = value;
    else delete b.from;
  } else b[key] = value;
  v.value.burndown = b;
  sync();
}

// ==============================================================================================
// MODULE 10 · FORMAT
// Top N, drill-through to another tab, KPI target, and table highlights.
// ==============================================================================================
const canTop = computed(() => TOP_KINDS.includes(v.value.kind));

function setTop(text: string) {
  const n = Math.round(Number(text));
  if (!text.trim() || !Number.isFinite(n) || n < 1) delete v.value.top;
  else v.value.top = Math.min(MAX_TOP, n);
}
function setDrillTo(id: string) {
  if (id) v.value.drillTo = id;
  else delete v.value.drillTo;
}
function setTarget(key: 'better' | 'warning' | 'critical', text: string) {
  const t = { ...(v.value.target ?? { better: 'lower' as const }) };
  if (key === 'better') t.better = text === 'higher' ? 'higher' : 'lower';
  else {
    const n = Number(text);
    const set = text.trim() !== '' && Number.isFinite(n);
    if (key === 'warning') {
      if (set) t.warning = n;
      else delete t.warning;
    } else if (set) t.critical = n;
    else delete t.critical;
  }
  if (t.warning === undefined && t.critical === undefined && key !== 'better') delete v.value.target;
  else v.value.target = t;
}
const LEVEL_LABELS: Record<Level, string> = { warning: '⚠ Warning', critical: '⛔ Critical' };
const highlights = computed(() => v.value.highlights ?? []);
function addHighlight() {
  const field = tableColumns.value.find((c) => fields.value.get(c)?.dataType === 'date') ?? tableColumns.value[0];
  if (!field) return;
  const type = fields.value.get(field)?.dataType ?? 'string';
  v.value.highlights = [...highlights.value, { field, op: filterOpsFor(type)[0] as ReportFilterOp, level: 'warning' as Level }].slice(0, MAX_HIGHLIGHTS);
}
function setHighlight(i: number, key: 'field' | 'op' | 'value' | 'level', text: string) {
  const list = [...highlights.value];
  const old = list[i];
  if (!old) return;
  const h = { ...old };
  if (key === 'field') {
    h.field = text;
    h.op = filterOpsFor(fields.value.get(text)?.dataType ?? 'string')[0] as ReportFilterOp;
    delete h.values;
    delete h.value;
  } else if (key === 'op') {
    h.op = text as ReportFilterOp;
    delete h.values;
    delete h.value;
  } else if (key === 'level') h.level = text as Level;
  else if (h.op === 'in' || h.op === 'notIn') h.values = text ? [text] : [];
  else h.value = text;
  list[i] = h;
  v.value.highlights = list;
}
function removeHighlight(i: number) {
  const list = highlights.value.filter((_, j) => j !== i);
  if (list.length) v.value.highlights = list;
  else delete v.value.highlights;
}
/** Fields a highlight can use: the columns, then every other field of the root. */
const highlightFields = computed(() => [...new Set([...tableColumns.value, ...[...fields.value.values()].filter((f) => f.path.length === 0).map((f) => f.id)])]);

function filterChoices(field: string): string[] {
  const f = fields.value.get(field);
  const seen = props.choices(field);
  const known = f?.values ? [...f.values, ...seen.filter((x) => !f.values?.includes(x))] : seen;
  return known.slice(0, 200);
}

// ==============================================================================================
// MODULE 11 · THE FIELD LIST
// The fields of the root and related objects, grouped, searchable; far relationships on
// request.
// ==============================================================================================
const rootOptions = computed(() => [
  ...props.schema.concepts.map((c) => ({ value: `c:${c.name}`, label: c.displayName })),
  ...props.datasets.map((d) => ({ value: `d:${d.id}`, label: `Dataset: ${d.name}` })),
]);
/** Fields of objects two relationships away are rarely needed: shown on request, or when searching. */
const showFar = ref(false);
const searching = computed(() => search.value.trim() !== '');
const matchingGroups = computed(() => {
  // Every word must appear somewhere: "change action name" finds "Change Action › Name".
  const words = search.value.toLowerCase().split(/\s+/).filter(Boolean);
  const hit = (text: string) => words.every((w) => text.toLowerCase().includes(w));
  return compiled.value.groups
    .map((g) => ({ ...g, fields: words.length ? g.fields.filter((f) => hit(`${f.fullLabel} ${g.via} ${g.friendly}`)) : g.fields }))
    .filter((g) => g.fields.length > 0);
});
const farCount = computed(() => matchingGroups.value.filter((g) => g.path.length > 1).length);
const shownGroups = computed(() => matchingGroups.value.filter((g) => g.path.length <= 1 || showFar.value || searching.value));
const TYPE_NAMES = { number: 'Number', date: 'Date', calculated: 'Calculated', text: 'Text' } as const;
const typeOf = (f: ModelField): keyof typeof TYPE_NAMES => (f.dataType === 'number' ? 'number' : f.dataType === 'date' ? 'date' : f.source === 'calculated' ? 'calculated' : 'text');
const TYPE_ICONS = { number: '123', date: 'date', calculated: 'fx', text: 'abc' } as const;
const tableColumns = computed(() => spec.value.columns.filter((c) => fields.value.has(c)));
</script>

<template>
  <aside
    class="report-pane"
    aria-label="Build this visual"
    data-testid="report-pane"
  >
    <!-- ===== REGION · LEFT COLUMN: THE VISUAL ===== -->
    <div class="pane-col">
      <!-- ===== REGION · Header: done ===== -->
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
      <!-- ===== REGION · Title ===== -->
      <label class="pane-label">Title
        <input
          v-model="v.title"
          type="text"
          data-testid="visual-title"
        >
      </label>
      <!-- ===== REGION · Visual type ===== -->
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
          :title="k.hint"
          :data-testid="`kind-${k.kind}`"
          @click="setKind(k.kind)"
        >
          {{ k.label }}
        </button>
      </div>
      <!-- ===== REGION · Next step ===== -->
      <p
        v-if="nextStep"
        class="next-step"
        role="status"
        data-testid="next-step"
      >
        {{ nextStep }}
      </p>

      <!-- ===== REGION · Burn down settings ===== -->
      <section
        v-if="v.kind === 'burndown'"
        class="well"
        data-testid="burndown"
      >
        <div class="well-head">
          Time line
        </div>
        <p class="well-hint">
          An object counts as open from its start date until its done date.
        </p>
        <label class="pane-label">Work starts on
          <select
            :value="v.burndown?.start ?? ''"
            data-testid="burndown-start"
            @change="setBurndown('start', ($event.target as HTMLSelectElement).value)"
          >
            <option
              v-for="f in dateFields"
              :key="f.id"
              :value="f.id"
            >{{ f.label }}</option>
          </select>
        </label>
        <label class="pane-label">Work is done on
          <select
            :value="v.burndown?.end ?? ''"
            data-testid="burndown-end"
            @change="setBurndown('end', ($event.target as HTMLSelectElement).value)"
          >
            <option
              v-for="f in dateFields"
              :key="f.id"
              :value="f.id"
            >{{ f.label }}</option>
          </select>
        </label>
        <label class="pane-label">Per
          <select
            :value="v.burndown?.bucket ?? 'week'"
            data-testid="burndown-bucket"
            @change="setBurndown('bucket', ($event.target as HTMLSelectElement).value)"
          >
            <option
              v-for="b in BURNDOWN_BUCKETS"
              :key="b"
              :value="b"
            >{{ b }}</option>
          </select>
        </label>
        <label class="pane-label">From (optional)
          <input
            :value="v.burndown?.from ?? ''"
            type="date"
            data-testid="burndown-from"
            @change="setBurndown('from', ($event.target as HTMLInputElement).value)"
          >
        </label>
      </section>

      <!-- ===== REGION · Wells: axis, values, legend, columns, filters ===== -->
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
        <p class="well-hint">
          {{ w.hint }}
        </p>
        <div
          v-if="w.id === 'filters' && chips.length"
          class="chips"
          role="group"
          aria-label="One-click filters"
        >
          <button
            v-for="q in chips"
            :key="q.id"
            type="button"
            class="chip"
            :aria-pressed="chipOn(q)"
            :title="q.hint"
            :data-testid="`chip-${q.id}`"
            @click="toggleChip(q)"
          >
            {{ chipOn(q) ? '✓ ' : '' }}{{ q.label }}
          </button>
        </div>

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
              v-else-if="f.op === 'lastDays'"
              :value="f.value ?? '30'"
              type="number"
              min="0"
              step="1"
              aria-label="Number of days"
              :data-testid="`filter-days-${i}`"
              @change="r().filters[i]!.value = String(Math.max(0, Math.round(Number(($event.target as HTMLInputElement).value) || 0))); sync()"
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
          Click a field on the right, or drag it here
        </p>
        <p
          v-else-if="w.id === 'filters' && spec.filters.length === 0"
          class="drop-hint"
        >
          Use a button above, or drag a field here for your own filter
        </p>
      </section>

      <!-- ===== REGION · Format: Top N, drill-through, KPI target, highlights ===== -->
      <details
        class="well format"
        data-testid="format"
      >
        <summary class="well-head">
          More options
        </summary>
        <label
          v-if="canTop"
          class="pane-label"
        >Show top
          <input
            :value="v.top ?? ''"
            type="number"
            min="1"
            :max="MAX_TOP"
            placeholder="all"
            data-testid="format-top"
            @change="setTop(($event.target as HTMLInputElement).value)"
          >
          <span class="small muted">categories, the rest as "Other"</span>
        </label>
        <template v-if="v.kind === 'kpi'">
          <label class="pane-label">Target: better is
            <select
              :value="v.target?.better ?? 'lower'"
              data-testid="target-better"
              @change="setTarget('better', ($event.target as HTMLSelectElement).value)"
            >
              <option value="lower">lower</option>
              <option value="higher">higher</option>
            </select>
          </label>
          <label class="pane-label">⚠ Warning at
            <input
              :value="v.target?.warning ?? ''"
              type="number"
              data-testid="target-warning"
              @change="setTarget('warning', ($event.target as HTMLInputElement).value)"
            >
          </label>
          <label class="pane-label">⛔ Critical at
            <input
              :value="v.target?.critical ?? ''"
              type="number"
              data-testid="target-critical"
              @change="setTarget('critical', ($event.target as HTMLInputElement).value)"
            >
          </label>
        </template>
        <template v-if="v.kind === 'table'">
          <div
            v-for="(h, i) in highlights"
            :key="i"
            class="slot filter-slot"
            :data-testid="`highlight-${i}`"
          >
            <select
              :value="h.field"
              aria-label="Highlight field"
              @change="setHighlight(i, 'field', ($event.target as HTMLSelectElement).value)"
            >
              <option
                v-for="c in highlightFields"
                :key="c"
                :value="c"
              >
                {{ label(c) }}
              </option>
            </select>
            <select
              :value="h.op"
              aria-label="Highlight condition"
              :data-testid="`highlight-op-${i}`"
              @change="setHighlight(i, 'op', ($event.target as HTMLSelectElement).value)"
            >
              <option
                v-for="op in filterOpsFor(fields.get(h.field)?.dataType ?? 'string')"
                :key="op"
                :value="op"
              >
                {{ FILTER_OP_LABELS[op] }}
              </option>
            </select>
            <select
              v-if="h.op === 'in' || h.op === 'notIn'"
              :value="h.values?.[0] ?? ''"
              aria-label="Highlight value"
              :data-testid="`highlight-value-${i}`"
              @change="setHighlight(i, 'value', ($event.target as HTMLSelectElement).value)"
            >
              <option value="">
                (pick)
              </option>
              <option
                v-for="c in filterChoices(h.field)"
                :key="c"
                :value="c"
              >
                {{ c }}
              </option>
            </select>
            <input
              v-else-if="['before', 'after', 'gt', 'lt'].includes(h.op)"
              :value="h.value ?? ''"
              :type="h.op === 'gt' || h.op === 'lt' ? 'number' : 'date'"
              aria-label="Highlight value"
              @change="setHighlight(i, 'value', ($event.target as HTMLInputElement).value)"
            >
            <select
              :value="h.level"
              aria-label="Highlight level"
              :data-testid="`highlight-level-${i}`"
              @change="setHighlight(i, 'level', ($event.target as HTMLSelectElement).value)"
            >
              <option
                v-for="(text, l) in LEVEL_LABELS"
                :key="l"
                :value="l"
              >
                {{ text }}
              </option>
            </select>
            <button
              type="button"
              class="link"
              aria-label="Remove highlight"
              @click="removeHighlight(i)"
            >
              ✕
            </button>
          </div>
          <button
            v-if="highlights.length < MAX_HIGHLIGHTS && tableColumns.length"
            type="button"
            class="link"
            data-testid="add-highlight"
            @click="addHighlight"
          >
            + Highlight cells
          </button>
        </template>
        <label
          v-if="tabs?.length && v.kind !== 'kpi' && v.kind !== 'table' && v.kind !== 'pivot'"
          class="pane-label"
        >Click opens
          <select
            :value="v.drillTo ?? ''"
            data-testid="format-drill"
            @change="setDrillTo(($event.target as HTMLSelectElement).value)"
          >
            <option value="">(filter this tab)</option>
            <option
              v-for="t in tabs"
              :key="t.id"
              :value="t.id"
            >tab "{{ t.name }}" (drill-through)</option>
          </select>
        </label>
      </details>

      <!-- ===== REGION · Size ===== -->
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
      <!-- ===== REGION · Problems ===== -->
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

    <!-- ===== REGION · RIGHT COLUMN: THE FIELDS (root, search, field list) ===== -->
    <div class="pane-col data-col">
      <h2>Data</h2>
      <label class="pane-label">What do you want to report on?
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
        Click a field to use it, or drag it onto a box{{ active ? ` (now goes to: ${wells.find((w) => w.id === active)?.label})` : '' }}.
      </p>
      <details
        v-for="(g, gi) in shownGroups"
        :key="g.key"
        class="fgroup-list"
        :open="gi === 0 || searching"
      >
        <summary :title="g.via || undefined">
          <b>{{ g.friendly }}</b>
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
            :title="TYPE_NAMES[typeOf(f)]"
            aria-hidden="true"
          >{{ TYPE_ICONS[typeOf(f)] }}</span>{{ f.label }}
        </button>
      </details>
      <button
        v-if="farCount && !searching"
        type="button"
        class="link"
        data-testid="show-far-fields"
        @click="showFar = !showFar"
      >
        {{ showFar ? 'Fewer fields' : `More fields (${farCount} groups two steps away)` }}
      </button>
    </div>
  </aside>
</template>
