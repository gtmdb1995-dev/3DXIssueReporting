<script setup lang="ts">
import { computed, ref } from 'vue';
import { EMPTY_KEY, type DrillPoint, type FieldInfo, type Row, type VisualData, type VisualDef } from '../../engine';
import { fileSlug, toCsv, toXlsx } from '../../export';
import { dataUrlBytes, downloadFile } from '../download';
import { formatValue } from '../format';
import PreviewTable from '../datasets/PreviewTable.vue';
import ChartView from './ChartView.vue';
import type { OptionContext } from './chart-option';

// ==============================================================================================
// VISUAL CARD: one visual on a board: KPI tile, chart, table or pivot, with its tools.
// This file is organised in modules; each starts with a MODULE banner that says what it does.
//
//    1. INPUTS AND EVENTS
//    2. WHAT THE CARD SHOWS
//    3. ACTIONS
//
// The template is marked with REGION comments that name each part of the screen.
// ==============================================================================================

// ==============================================================================================
// MODULE 1 · INPUTS AND EVENTS
// The visual, its computed data or error, edit mode, and the events the board handles (edit,
// move, remove, select, pin, row clicks).
// ==============================================================================================
const props = defineProps<{
  visual: VisualDef;
  data: VisualData | null;
  error: string;
  /** What to add next, for an unfinished report visual. */
  hint?: string;
  selected?: boolean;
  fields: readonly FieldInfo[];
  context: OptionContext;
  editing: boolean;
  first: boolean;
  last: boolean;
  /** Label of the field the board filters by, for the "filtered by" note. */
  filterLabels: ReadonlyMap<string, string>;
  /** Name of the tab a click opens (drill-through). */
  drillLabel?: string;
  /** Offer "Pin" (show only this visual). */
  pinnable?: boolean;
}>();
const emit = defineEmits<{
  select: [point: DrillPoint];
  openRow: [row: Row];
  edit: [];
  remove: [];
  move: [step: -1 | 1];
  pin: [];
}>();

// ==============================================================================================
// MODULE 2 · WHAT THE CARD SHOWS
// Status words and icons, the note under the visual, and which kind of data is shown.
// ==============================================================================================
const STATUS: Record<'good' | 'warning' | 'critical', { icon: string; word: string }> = {
  good: { icon: '✓', word: 'On target' },
  warning: { icon: '⚠', word: 'Warning' },
  critical: { icon: '⛔', word: 'Critical' },
};
const LEVEL_ICON = { warning: '⚠', critical: '⛔' } as const;

const chartView = ref<InstanceType<typeof ChartView> | null>(null);
const label = (id: string) => props.filterLabels.get(id) ?? props.fields.find((f) => f.id === id)?.label ?? id;
const note = computed(() => {
  const d = props.data;
  if (!d) return '';
  const parts: string[] = [];
  if (d.applied.length) parts.push(`Filtered by ${d.applied.map(label).join(', ')}`);
  if (d.skipped.length) parts.push(`not by ${d.skipped.map(label).join(', ')} (not in this dataset)`);
  return parts.join('; ');
});
const chart = computed(() => (props.data?.kind === 'chart' ? props.data : null));
const tableLines = computed(() => (props.data?.kind === 'table' ? props.data : null));
const pivot = computed(() => (props.data?.kind === 'pivot' ? props.data : null));
const kpi = computed(() => (props.data?.kind === 'kpi' ? props.data : null));
const columnTypes = computed(() => tableLines.value?.table.columns.map((c) => c.dataType) ?? []);

// ==============================================================================================
// MODULE 3 · ACTIONS
// Export as CSV, XLSX or PNG, and a click on a chart series.
// ==============================================================================================
function exportAs(format: 'csv' | 'xlsx' | 'png') {
  const d = props.data;
  if (!d) return;
  const name = fileSlug(props.visual.title, props.visual.id);
  if (format === 'csv') downloadFile(toCsv(d.table), 'text/csv;charset=utf-8', `${name}.csv`);
  else if (format === 'xlsx') {
    downloadFile(toXlsx([{ name: props.visual.title, table: d.table }]), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', `${name}.xlsx`);
  } else {
    const url = chartView.value?.toPng();
    if (url) downloadFile(dataUrlBytes(url), 'image/png', `${name}.png`);
  }
}
function pickSeries(category: string, seriesId: string | undefined) {
  const s = chart.value?.series.find((x) => x.id === seriesId);
  emit('select', {
    category,
    ...(s ? { measureId: s.measureId } : {}),
    ...(s?.pivotKey !== undefined ? { pivotKey: s.pivotKey } : {}),
  });
}
</script>

<template>
  <article
    class="visual"
    :class="[`size-${visual.size}`, { selected }]"
    :data-testid="`visual-${visual.id}`"
    :aria-label="visual.title"
  >
    <!-- ===== REGION · CARD HEADER: title and tools (edit tools, or export and pin) ===== -->
    <header>
      <h3>{{ visual.title || 'New visual' }}</h3>
      <div
        v-if="editing"
        class="tools"
      >
        <button
          type="button"
          class="link"
          data-testid="edit-visual"
          :aria-pressed="selected"
          @click="emit('edit')"
        >
          {{ visual.report ? 'Build' : 'Edit' }}
        </button>
        <button
          type="button"
          class="link"
          :disabled="first"
          aria-label="Move left"
          @click="emit('move', -1)"
        >
          ←
        </button>
        <button
          type="button"
          class="link"
          :disabled="last"
          aria-label="Move right"
          @click="emit('move', 1)"
        >
          →
        </button>
        <button
          type="button"
          class="link"
          @click="emit('remove')"
        >
          Remove
        </button>
      </div>
      <div
        v-else-if="data"
        class="tools"
      >
        <button
          type="button"
          class="link"
          data-testid="export-csv"
          @click="exportAs('csv')"
        >
          CSV
        </button>
        <button
          type="button"
          class="link"
          data-testid="export-xlsx"
          @click="exportAs('xlsx')"
        >
          XLSX
        </button>
        <button
          v-if="chart"
          type="button"
          class="link"
          data-testid="export-png"
          @click="exportAs('png')"
        >
          PNG
        </button>
        <button
          v-if="pinnable"
          type="button"
          class="link"
          data-testid="pin-visual"
          title="Show only this visual in this widget (to build a dashboard from several small widgets)"
          @click="emit('pin')"
        >
          Pin
        </button>
      </div>
    </header>

    <!-- ===== REGION · MESSAGES: error, next-step hint, no data ===== -->
    <p
      v-if="error"
      class="warn small"
      role="alert"
    >
      {{ error }}
    </p>
    <button
      v-else-if="hint"
      type="button"
      class="visual-hint"
      data-testid="visual-hint"
      @click="emit('edit')"
    >
      {{ hint }}
    </button>
    <p
      v-else-if="!data"
      class="muted small"
    >
      Loading…
    </p>

    <template v-else>
      <!-- ===== REGION · KPI TILE ===== -->
      <button
        v-if="kpi"
        type="button"
        class="kpi"
        :class="kpi.status ? `status-${kpi.status}` : ''"
        data-testid="kpi"
        :title="`Show the ${kpi.label.toLowerCase()} rows`"
        @click="emit('select', { measureId: visual.measures[0]?.id })"
      >
        <span
          class="value"
          data-testid="kpi-value"
        >{{ formatValue(kpi.value) || '0' }}</span>
        <span class="label">{{ kpi.label }}</span>
        <span
          v-if="kpi.status"
          class="status"
          data-testid="kpi-status"
        >{{ STATUS[kpi.status].icon }} {{ STATUS[kpi.status].word }}</span>
      </button>

      <!-- ===== REGION · CHART ===== -->
      <template v-else-if="chart">
        <ChartView
          ref="chartView"
          :data="chart"
          :context="context"
          :title="visual.title"
          @select="pickSeries"
        />
        <details class="data-list">
          <summary>Data</summary>
          <div class="scroll">
            <table data-testid="data-list">
              <thead>
                <tr>
                  <th>{{ chart.categoryLabel }}</th>
                  <th
                    v-for="s in chart.series"
                    :key="s.id"
                    class="num"
                  >
                    {{ s.label }}
                  </th>
                </tr>
              </thead>
              <tbody>
                <tr
                  v-for="(c, i) in chart.categories"
                  :key="c"
                >
                  <th scope="row">
                    <button
                      type="button"
                      class="link"
                      data-testid="data-category"
                      @click="emit('select', { category: c })"
                    >
                      {{ c === EMPTY_KEY ? '(empty)' : c }}
                    </button>
                  </th>
                  <td
                    v-for="s in chart.series"
                    :key="s.id"
                    class="num"
                  >
                    <button
                      type="button"
                      class="link"
                      data-testid="data-cell"
                      @click="pickSeries(c, s.id)"
                    >
                      {{ formatValue(s.values[i] ?? null) || '0' }}
                    </button>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </details>
      </template>

      <!-- ===== REGION · TABLE ===== -->
      <div
        v-else-if="tableLines"
        class="scroll lines"
      >
        <table data-testid="visual-table">
          <thead>
            <tr>
              <th
                v-for="c in tableLines.table.columns"
                :key="c.id"
                :class="{ num: c.dataType === 'number' }"
              >
                {{ c.label }}
              </th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="(r, i) in tableLines.table.rows"
              :key="i"
              tabindex="0"
              class="clickable"
              :title="'Show related objects'"
              @click="tableLines.lineRows?.[i] && emit('openRow', tableLines.lineRows[i])"
              @keydown.enter="tableLines.lineRows?.[i] && emit('openRow', tableLines.lineRows[i])"
            >
              <td
                v-for="(v, j) in r"
                :key="j"
                :class="[{ num: columnTypes[j] === 'number' }, tableLines.levels?.[i]?.[j] ? `lvl-${tableLines.levels[i]![j]}` : '']"
              >
                <span
                  v-if="tableLines.levels?.[i]?.[j]"
                  class="lvl-icon"
                  :title="tableLines.levels[i]![j]!"
                  data-testid="cell-level"
                >{{ LEVEL_ICON[tableLines.levels[i]![j]!] }}</span>
                {{ formatValue(v) }}
              </td>
            </tr>
            <tr v-if="tableLines.table.rows.length === 0">
              <td
                :colspan="tableLines.table.columns.length || 1"
                class="empty"
              >
                No rows.
              </td>
            </tr>
          </tbody>
        </table>
        <p
          v-if="tableLines.truncated"
          class="small muted"
        >
          Showing the first {{ tableLines.table.rows.length }} of {{ tableLines.rows.length }} rows.
        </p>
      </div>

      <!-- ===== REGION · PIVOT ===== -->
      <PreviewTable
        v-else-if="pivot"
        :table="pivot.table"
      />

      <!-- ===== REGION · NOTES: limits and drill-through ===== -->
      <p
        v-if="note"
        class="small muted note"
      >
        {{ note }}
      </p>
      <p
        v-if="drillLabel && !editing"
        class="small muted note"
        data-testid="drill-note"
      >
        Click a {{ chart?.chart === 'donut' ? 'slice' : 'bar' }} to open "{{ drillLabel }}" with those objects.
      </p>
    </template>
  </article>
</template>
