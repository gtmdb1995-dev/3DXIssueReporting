<script setup lang="ts">
import { computed, onMounted, ref, shallowRef } from 'vue';
import type { ReadOnlyGateway } from '../api/gateway';
import type { AttributeDef, PlatformObject, QuerySpec, SchemaResponse } from '../api/types';
import { loadSchema, runSearch, type SearchResult } from '../engine';
import { localToday } from './format';
import QueryPanel from './QueryPanel.vue';
import RelatedPanel from './RelatedPanel.vue';
import RequestInspector from './RequestInspector.vue';
import ResultsTable from './ResultsTable.vue';
import BoardsView from './boards/BoardsView.vue';
import DatasetsView from './datasets/DatasetsView.vue';
import { pinnedView, savedBoards, setTechnical, technical } from './stores';

// ==============================================================================================
// APP: the widget's frame: header, view tabs, and the Boards, Datasets and Explore views.
// This file is organised in modules; each starts with a MODULE banner that says what it does.
//
//    1. STATE
//    2. DERIVED VIEWS
//    3. QUERY
//
// The template is marked with REGION comments that name each part of the screen.
// ==============================================================================================

// ==============================================================================================
// MODULE 1 · STATE
// Inputs (gateway, mode), the data model, the search result, the selected row, the active view
// and errors.
// ==============================================================================================
const props = defineProps<{
  gateway: ReadOnlyGateway;
  /** Offline: synthetic data. Live: the 3DEXPERIENCE platform, read-only. */
  mode: 'offline' | 'live';
  /** Shown above the app, e.g. why a widget runs on synthetic data. */
  banner?: string;
}>();
const gateway = props.gateway;
const asOf = localToday();

const schema = shallowRef<SchemaResponse | null>(null);
const result = shallowRef<SearchResult | null>(null);
const lastSpec = shallowRef<QuerySpec | null>(null);
const selected = shallowRef<PlatformObject | null>(null);
const busy = ref(false);
const tab = ref<'boards' | 'datasets' | 'explore'>('boards');
const error = ref('');

// ==============================================================================================
// MODULE 2 · DERIVED VIEWS
// The pinned single visual (if it still exists) and the columns of the Explore result table.
// ==============================================================================================
/** Single-visual mode: a pinned visual that still exists in a saved report. */
const single = computed(() => {
  const p = pinnedView.value;
  return p && savedBoards.value.some((b) => b.id === p.board && b.tabs.some((t) => t.visuals.some((v) => v.id === p.visual))) ? p : null;
});

const columns = computed<AttributeDef[]>(() => {
  const spec = lastSpec.value;
  const def = schema.value?.concepts.find((c) => c.name === spec?.concept);
  if (!spec || !def) return [];
  return spec.select.map((n) => def.attributes.find((a) => a.name === n)).filter((a): a is AttributeDef => !!a);
});

onMounted(async () => {
  try {
    schema.value = await loadSchema();
  } catch (err) {
    error.value = `Could not load the schema: ${String(err)}`;
  }
});

// ==============================================================================================
// MODULE 3 · QUERY
// Runs a search from the Query panel through the engine and the read-only gateway.
// ==============================================================================================
async function run(spec: QuerySpec) {
  busy.value = true;
  error.value = '';
  selected.value = null;
  try {
    result.value = await runSearch(gateway, spec);
    lastSpec.value = spec;
  } catch (err) {
    error.value = String(err);
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <div class="app">
    <!-- ===== REGION · HEADER: title, technical switch, data status ===== -->
    <header class="top">
      <h1 data-testid="title">
        Insight Widget
      </h1>
      <label
        class="tech-switch"
        title="Shows every platform call the widget makes, and the advanced Datasets and Explore tabs"
      >
        <input
          type="checkbox"
          :checked="technical"
          data-testid="show-technical"
          @change="setTechnical(($event.target as HTMLInputElement).checked); if (!technical) tab = 'boards'"
        >
        Show technical details
      </label>
      <p class="status">
        <span
          class="pill"
          data-testid="mode"
        >{{ mode === 'live' ? 'Live' : 'Offline' }}</span>
        <template v-if="mode === 'live'">
          3DEXPERIENCE · read-only
        </template>
        <template v-else>
          Synthetic data as of {{ asOf }} · read-only
        </template>
      </p>
    </header>

    <!-- ===== REGION · BANNER AND ERRORS ===== -->
    <p
      v-if="banner"
      class="banner"
      role="status"
      data-testid="banner"
    >
      {{ banner }}
    </p>

    <p
      v-if="error"
      class="error"
      role="alert"
    >
      {{ error }}
    </p>

    <!-- ===== REGION · VIEW TABS (technical mode) ===== -->
    <nav
      v-if="schema && !single && technical"
      class="tabs"
      role="tablist"
      aria-label="Views"
    >
      <button
        type="button"
        role="tab"
        :aria-selected="tab === 'boards'"
        data-testid="tab-boards"
        @click="tab = 'boards'"
      >
        Reports
      </button>
      <button
        type="button"
        role="tab"
        :aria-selected="tab === 'datasets'"
        data-testid="tab-datasets"
        @click="tab = 'datasets'"
      >
        Datasets (advanced)
      </button>
      <button
        type="button"
        role="tab"
        :aria-selected="tab === 'explore'"
        data-testid="tab-explore"
        @click="tab = 'explore'"
      >
        Explore
      </button>
    </nav>

    <!-- ===== REGION · BOARDS VIEW ===== -->
    <BoardsView
      v-if="schema && (tab === 'boards' || single)"
      :single="single"
      :gateway="gateway"
      :schema="schema"
      :today="asOf"
    />

    <!-- ===== REGION · DATASETS VIEW ===== -->
    <DatasetsView
      v-if="schema && !single && tab === 'datasets'"
      :gateway="gateway"
      :schema="schema"
      :today="asOf"
    />

    <!-- ===== REGION · EXPLORE: query panel, results and the row panel ===== -->
    <main
      v-if="schema && !single && tab === 'explore'"
      class="layout"
    >
      <QueryPanel
        :schema="schema"
        :busy="busy"
        @run="run"
      />
      <div class="main">
        <ResultsTable
          v-if="result"
          :columns="columns"
          :result="result"
          :selected-id="selected?.id"
          @select="selected = $event"
        />
        <p
          v-else
          class="hint"
        >
          Pick a concept, fields and filters, then run the query. Every call it makes appears in the inspector below.
          Click a result row to follow its relationships.
        </p>
        <RelatedPanel
          v-if="selected"
          :gateway="gateway"
          :schema="schema"
          :object="selected"
          @close="selected = null"
        />
      </div>
    </main>
    <!-- ===== REGION · LOADING HINT ===== -->
    <p
      v-if="!schema && !error"
      class="hint"
    >
      Loading…
    </p>

    <!-- ===== REGION · REQUEST INSPECTOR (technical mode) ===== -->
    <RequestInspector
      v-if="technical"
      :log="gateway.log"
    />
  </div>
</template>

<style>
:root {
  --ink: #1d2329;
  --mute: #5f6b76;
  --rule: #dde2e7;
  --panel: #f5f7f9;
  --accent: #005686;
  --accent-soft: #e3eef5;
  --bad: #c62828;
  --ok: #2e7d32;
  font-family: system-ui, -apple-system, 'Segoe UI', Roboto, Arial, sans-serif;
  font-size: 15px;
  color: var(--ink);
  background: #fff;
}
* { box-sizing: border-box; min-width: 0; }
body { margin: 0; }
h1, h2, h3 { margin: 0; }
.app { display: flex; flex-direction: column; gap: 16px; padding: 16px 20px 24px; max-width: 1600px; margin: 0 auto; }
.top { display: flex; flex-wrap: wrap; align-items: baseline; gap: 6px 16px; border-bottom: 1px solid var(--rule); padding-bottom: 12px; }
.top h1 { font-size: 22px; }
.status { margin: 0; color: var(--mute); }
.tech-switch { order: 3; margin-left: auto; display: flex; gap: 6px; align-items: center; font-size: 13px; color: var(--mute); cursor: pointer; }
.pill { display: inline-block; background: var(--accent-soft); color: var(--accent); font-weight: 600; border-radius: 99px; padding: 1px 10px; margin-right: 6px; }
.layout { display: grid; grid-template-columns: 280px minmax(0, 1fr); gap: 20px; align-items: start; }
.main { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 16px; align-items: start; }
.panel { display: flex; flex-direction: column; gap: 14px; background: var(--panel); border: 1px solid var(--rule); border-radius: 6px; padding: 14px; }
.field { display: flex; flex-direction: column; gap: 6px; border: 0; margin: 0; padding: 0; }
.field > span, legend { font-weight: 600; font-size: 13px; color: var(--mute); padding: 0; margin-bottom: 4px; }
.check { display: flex; gap: 8px; align-items: center; }
.filter { display: flex; flex-wrap: wrap; gap: 6px; padding-bottom: 8px; border-bottom: 1px dashed var(--rule); }
.filter select, .filter input { flex: 1 1 100%; }
.combine { display: flex; gap: 6px; align-items: center; }
select, input, button { font: inherit; }
select, input[type='text'], input[type='date'], input[type='number'] { min-height: 34px; padding: 4px 8px; border: 1px solid #b8c1ca; border-radius: 4px; background: #fff; color: var(--ink); }
button { cursor: pointer; border-radius: 4px; min-height: 34px; }
button:focus-visible, select:focus-visible, input:focus-visible, tr:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
.primary { background: var(--accent); color: #fff; border: 0; font-weight: 600; padding: 8px 14px; }
.primary:disabled { opacity: 0.6; cursor: default; }
.secondary { background: #fff; border: 1px solid var(--accent); color: var(--accent); padding: 4px 10px; align-self: flex-start; }
.link { background: none; border: 0; color: var(--accent); padding: 0 4px; text-decoration: underline; min-height: 0; }
.scroll { overflow: auto; }
table { border-collapse: collapse; width: 100%; font-size: 14px; }
th, td { text-align: left; padding: 6px 10px; border-bottom: 1px solid var(--rule); white-space: nowrap; }
th { position: sticky; top: 0; background: #fff; font-size: 13px; color: var(--mute); font-weight: 600; }
.num { text-align: right; font-variant-numeric: tabular-nums; }
.results .scroll { max-height: 460px; border: 1px solid var(--rule); border-radius: 6px; }
.results tbody tr { cursor: pointer; }
.results tbody tr:hover { background: var(--panel); }
.results tr.sel { background: var(--accent-soft); }
.summary { margin: 0 0 8px; }
.empty, .hint, .muted { color: var(--mute); }
.hint { margin: 0; padding: 24px; border: 1px dashed var(--rule); border-radius: 6px; }
.warn { color: var(--bad); }
.error { margin: 0; padding: 10px 14px; background: #fdecea; color: var(--bad); border-radius: 6px; }
.related { width: 320px; border: 1px solid var(--rule); border-radius: 6px; padding: 14px; display: flex; flex-direction: column; gap: 10px; max-height: 500px; overflow: auto; }
.related header { display: flex; justify-content: space-between; align-items: center; }
.related h2 { font-size: 17px; }
.related h3 { font-size: 13px; color: var(--mute); margin-bottom: 4px; }
.related ul { margin: 0; padding-left: 16px; }
.related li { margin-bottom: 6px; }
.related p { margin: 0; }
.count { background: var(--panel); border-radius: 99px; padding: 0 8px; color: var(--ink); }
.inspector { border-top: 3px solid var(--accent); padding-top: 10px; }
.inspector header { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 14px; margin-bottom: 8px; }
.inspector h2 { font-size: 16px; }
.inspector .scroll { max-height: 300px; }
.inspector tr.call { cursor: pointer; }
.inspector .path { font-family: ui-monospace, Consolas, monospace; font-size: 13px; }
.badge { display: inline-block; border-radius: 3px; padding: 0 6px; font-size: 12px; font-weight: 600; color: #fff; background: var(--ok); }
.badge.rejected, .badge.error { background: var(--bad); }
.detail td { background: var(--panel); white-space: normal; }
.detail p { margin: 4px 0; }
.code { display: inline-block; vertical-align: top; margin-right: 24px; }
.code pre { margin: 4px 0; font-size: 12px; max-height: 220px; overflow: auto; }
.tabs { display: flex; gap: 4px; border-bottom: 1px solid var(--rule); margin-top: -8px; }
.tabs button { background: none; border: 0; border-bottom: 3px solid transparent; padding: 8px 14px; font-weight: 600; color: var(--mute); border-radius: 0; }
.tabs button[aria-selected='true'] { color: var(--accent); border-bottom-color: var(--accent); }
.datasets { display: grid; grid-template-columns: 220px minmax(320px, 420px) minmax(0, 1fr); gap: 20px; align-items: start; }
.list { display: flex; flex-direction: column; gap: 10px; }
.list-actions { display: flex; flex-wrap: wrap; gap: 6px; }
.list ul { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 2px; }
.list li { display: flex; align-items: center; gap: 4px; border-radius: 4px; }
.list li.active { background: var(--accent-soft); }
.list .item { flex: 1; text-align: left; background: none; border: 0; padding: 6px 8px; display: flex; flex-direction: column; color: var(--ink); }
.notice { background: var(--panel); padding: 8px; border-radius: 4px; margin: 0; }
.editor { display: flex; flex-direction: column; gap: 10px; }
.editor details { border: 1px solid var(--rule); border-radius: 6px; padding: 10px 12px; background: var(--panel); }
.editor summary { font-weight: 700; cursor: pointer; }
.editor details[open] summary { margin-bottom: 10px; }
.title-row { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
.title-row h2 { font-size: 18px; margin-right: auto; }
.title-input { flex: 1; font-size: 18px; font-weight: 700; }
.inline { display: flex; gap: 8px; align-items: center; font-weight: 600; }
.fgroup { display: flex; flex-direction: column; gap: 8px; }
.fgroup.nested { border-left: 3px solid var(--accent); padding-left: 10px; }
.cond { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
.cond select, .cond input { flex: 1 1 140px; }
.row-actions { display: flex; gap: 8px; flex-wrap: wrap; }
.editor-list { display: flex; flex-direction: column; gap: 10px; }
.editor-list h4 { margin: 6px 0 0; font-size: 13px; color: var(--mute); }
.card { background: #fff; border: 1px solid var(--rule); border-radius: 6px; padding: 10px; display: flex; flex-direction: column; gap: 8px; }
.card label, .editor-list > label { display: flex; flex-direction: column; gap: 4px; font-size: 13px; font-weight: 600; color: var(--mute); }
.grid2 { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 8px; align-items: end; }
.seg { display: flex; flex-direction: column; gap: 4px; }
.cols { border: 0; padding: 0; margin: 0; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 4px 12px; }
.formula { display: flex; flex-direction: column; gap: 4px; }
.code-input { font-family: ui-monospace, Consolas, monospace; font-size: 14px; }
.code-input[aria-invalid='true'] { border-color: var(--bad); }
.help { background: #fff; border: 1px solid var(--rule); border-radius: 4px; padding: 8px; }
.chips { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 4px; }
.chip { font-family: ui-monospace, Consolas, monospace; font-size: 12px; min-height: 26px; padding: 2px 8px; border: 1px solid var(--rule); background: var(--panel); border-radius: 99px; }
.chip.fn { background: #fff; }
.small { font-size: 13px; }
.result { display: flex; flex-direction: column; gap: 10px; }
.preview { max-height: 560px; border: 1px solid var(--rule); border-radius: 6px; }
.preview td.key { font-weight: 600; }
.problems { margin: 0; padding: 8px 8px 8px 24px; background: #fff4e5; border-radius: 6px; font-size: 14px; }
code { font-family: ui-monospace, Consolas, monospace; font-size: 0.92em; }
@media (max-width: 1200px) {
  .datasets { grid-template-columns: 200px minmax(0, 1fr); }
  .datasets .result { grid-column: 1 / -1; }
}
@media (max-width: 900px) {
  .datasets { grid-template-columns: minmax(0, 1fr); }
  .layout, .main { grid-template-columns: minmax(0, 1fr); }
  .related { width: auto; }
}
.banner { margin: 0; padding: 10px 14px; background: #fff4e5; border-radius: 6px; }
/* Boards */
.boards { display: grid; grid-template-columns: 220px minmax(0, 1fr); gap: 20px; align-items: start; }
.row { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.row.end { margin-left: auto; }
.board { display: flex; flex-direction: column; gap: 14px; min-width: 0; }
.board-head { display: flex; flex-wrap: wrap; gap: 8px 14px; align-items: center; }
.board-head h2 { font-size: 20px; }
.title-input { font-size: 18px; font-weight: 600; min-width: 280px; }
.filter-bar { display: flex; flex-wrap: wrap; gap: 8px; align-items: flex-start; }
.board-filter { position: relative; border: 1px solid var(--rule); border-radius: 99px; background: #fff; }
.board-filter summary { padding: 5px 12px; cursor: pointer; font-size: 14px; list-style: none; }
.board-filter .choices > * { flex-shrink: 0; }
.board-filter .clear { align-self: flex-end; }
.board-filter[open] summary { border-bottom: 1px solid var(--rule); }
.board-filter .choices { position: absolute; z-index: 5; top: 100%; left: 0; margin-top: 4px; min-width: 200px; max-height: 280px; overflow: auto; background: #fff; border: 1px solid var(--rule); border-radius: 6px; padding: 8px; display: flex; flex-direction: column; gap: 4px; box-shadow: 0 4px 16px rgb(0 0 0 / 0.12); }
.filter-bar .chip { font-family: inherit; display: inline-flex; align-items: center; gap: 4px; font-size: 14px; background: var(--accent-soft); border-color: var(--accent); }
.board-tabs { margin-top: 0; }
.tab-tools label { display: flex; gap: 6px; align-items: center; font-size: 14px; color: var(--mute); font-weight: 600; }
.grid { display: grid; grid-template-columns: repeat(12, minmax(0, 1fr)); gap: 16px; }
.grid .wide { grid-column: 1 / -1; }
.visual { grid-column: span 4; background: #fff; border: 1px solid var(--rule); border-radius: 8px; padding: 12px 14px; display: flex; flex-direction: column; gap: 8px; min-width: 0; }
.visual.size-s { grid-column: span 3; }
.visual.size-m { grid-column: span 4; }
.visual.size-l { grid-column: span 6; }
.visual.size-xl { grid-column: span 12; }
@media (max-width: 1100px) { .visual.size-s { grid-column: span 6; } .visual.size-m, .visual.size-l { grid-column: span 12; } }
.visual header { display: flex; flex-wrap: wrap; gap: 4px 8px; align-items: baseline; justify-content: space-between; }
.visual .tools > * { flex-shrink: 0; }
.visual h3 { font-size: 15px; }
.visual .tools { display: flex; gap: 2px; white-space: nowrap; }
.visual .tools .link { font-size: 13px; }
.visual .chart { height: 280px; width: 100%; }
.visual .note { margin: 0; }
.kpi { display: flex; flex-direction: column; align-items: flex-start; gap: 2px; background: none; border: 0; padding: 4px 0; text-align: left; color: var(--ink); }
.kpi .value { font-size: 40px; font-weight: 700; line-height: 1.1; font-variant-numeric: tabular-nums; }
.kpi .label { color: var(--mute); font-size: 14px; }
.kpi:hover .value { color: var(--accent); }
/* Status (KPI target, table highlights): always an icon and a word or title, never colour alone. */
.kpi { border-left: 4px solid transparent; padding-left: 8px; }
.kpi.status-good { border-left-color: #0b7a28; }
.kpi.status-warning { border-left-color: #b26b00; }
.kpi.status-critical { border-left-color: #c62828; }
.kpi .status { font-size: 13px; font-weight: 600; }
.kpi.status-good .status { color: #0b7a28; }
.kpi.status-warning .status { color: #8a5300; }
.kpi.status-critical .status { color: #b71c1c; }
td.lvl-warning { background: #fff4e0; }
td.lvl-critical { background: #fde7e7; }
.lvl-icon { margin-right: 4px; }
.format .pane-label input[type='number'] { width: 6em; }
.team { margin-top: 12px; border-top: 1px solid var(--rule); padding-top: 8px; }
.team h3 { font-size: 13px; margin: 0 0 4px; }
.badge { display: inline-block; font-size: 11px; padding: 0 6px; border-radius: 8px; background: var(--accent-soft); color: var(--ink); margin-left: 4px; }
.badge.draft { background: #fff4e0; }
.badge.bad { background: #fde7e7; }
.problems-list { margin: 4px 0; padding-left: 18px; font-size: 12px; color: #b71c1c; }
.chip.through { background: var(--accent-soft); }
.single-head { display: flex; gap: 12px; align-items: baseline; margin-bottom: 8px; }
.boards.single { display: block; }
.single .grid { grid-template-columns: 1fr; }
.name-row { display: inline-flex; flex-wrap: wrap; gap: 4px; align-items: center; }
.name-row .badge { margin-left: 0; }
.single .visual { grid-column: 1 / -1; }
.data-list summary { cursor: pointer; font-size: 13px; color: var(--mute); }
.data-list .scroll { max-height: 220px; }
.data-list th[scope='row'] { position: static; background: none; }
.lines { max-height: 360px; border: 1px solid var(--rule); border-radius: 6px; }
tr.clickable { cursor: pointer; }
tr.clickable:hover { background: var(--panel); }
tr.clickable.sel { background: var(--accent-soft); }
.drill { gap: 8px; }
.drill header { justify-content: space-between; }
.drill h3 { font-size: 16px; }
.drill-body { display: flex; gap: 16px; align-items: flex-start; }
.drill-body > .scroll { flex: 1; max-height: 420px; background: #fff; border: 1px solid var(--rule); border-radius: 6px; }
.drill .related { background: #fff; }
.visual-editor { max-width: 720px; }
/* Report editor */
.board-body { display: grid; grid-template-columns: minmax(0, 1fr); gap: 16px; align-items: start; }
.board-body.with-pane { grid-template-columns: minmax(0, 1fr) minmax(0, 520px); }
@media (max-width: 1100px) { .board-body.with-pane { grid-template-columns: minmax(0, 1fr); } }
.visual.selected { border: 2px solid var(--accent); padding: 11px 13px; }
.visual-hint { min-height: 140px; border: 1px dashed #b8c1ca; border-radius: 6px; background: var(--panel); color: var(--mute); }
.report-pane { position: sticky; top: 8px; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; background: var(--panel); border: 1px solid var(--rule); border-radius: 8px; padding: 12px; max-height: calc(100vh - 16px); overflow: auto; }
.report-pane h2 { font-size: 15px; }
.pane-col { display: flex; flex-direction: column; gap: 10px; }
.end-link { margin-left: auto; }
.pane-label { display: flex; flex-direction: column; gap: 4px; font-size: 13px; font-weight: 600; color: var(--mute); }
.kinds { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 4px; }
.kinds button { min-height: 36px; padding: 2px; font-size: 13px; background: #fff; border: 1px solid #b8c1ca; }
.kinds button[aria-pressed='true'] { border: 2px solid var(--accent); background: var(--accent-soft); color: var(--accent); font-weight: 600; }
.well { display: flex; flex-direction: column; gap: 4px; background: #fff; border: 1px dashed #b8c1ca; border-radius: 6px; padding: 6px; }
.well.on { border: 2px solid var(--accent); padding: 5px; }
.well-head { align-self: stretch; text-align: left; background: none; border: 0; padding: 0 2px; min-height: 24px; font-size: 13px; font-weight: 700; color: var(--mute); }
.well.on .well-head { color: var(--accent); }
.slot { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; background: var(--accent-soft); border-radius: 4px; padding: 4px 6px; font-size: 13px; }
.slot > span { flex: 1 1 auto; font-weight: 600; }
.slot select, .slot input { min-height: 28px; font-size: 13px; padding: 2px 4px; }
.slot .rename { flex: 1 1 100%; }
.filter-slot select { flex: 1 1 100%; order: 3; }
.filter-slot .filter-values, .filter-slot input { order: 4; }
.filter-values { flex: 1 1 100%; display: flex; flex-direction: column; gap: 2px; max-height: 160px; overflow: auto; background: #fff; border-radius: 4px; padding: 4px; }
.drop-hint { margin: 0; color: var(--mute); font-size: 12px; padding: 4px 2px; }
.well-hint { margin: -2px 0 2px; padding: 0 2px; color: var(--mute); font-size: 12px; }
.next-step { margin: 0; padding: 8px 10px; border-left: 4px solid var(--accent); background: var(--accent-soft); border-radius: 4px; font-size: 13px; color: var(--ink); }
.chips { display: flex; flex-wrap: wrap; gap: 4px; }
.chip { min-height: 30px; padding: 2px 10px; border: 1px solid #b8c1ca; border-radius: 999px; background: #fff; font-size: 13px; color: var(--ink); cursor: pointer; }
.chip[aria-pressed='true'] { border-color: var(--accent); background: var(--accent-soft); color: var(--accent); font-weight: 600; }
details.format > summary { cursor: pointer; }
.questions { display: flex; flex-direction: column; gap: 10px; }
.questions h3 { font-size: 16px; }
.question-group h4 { margin: 4px 0; font-size: 13px; color: var(--mute); text-transform: uppercase; letter-spacing: .03em; }
.question-list { display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 8px; }
.question { display: flex; flex-direction: column; align-items: flex-start; gap: 2px; text-align: left; min-height: 56px; padding: 8px 10px; background: #fff; border: 1px solid #b8c1ca; border-radius: 6px; color: var(--ink); cursor: pointer; }
.question:hover, .question:focus-visible { border-color: var(--accent); background: var(--accent-soft); }
.question.blank { border-style: dashed; align-self: flex-start; }
.add-count { align-self: flex-start; font-size: 13px; }
.data-col input[type='search'] { min-height: 34px; padding: 4px 8px; border: 1px solid #b8c1ca; border-radius: 4px; }
.fgroup-list { border-top: 1px solid var(--rule); padding-top: 6px; }
.fgroup-list summary { cursor: pointer; display: flex; flex-direction: column; list-style: none; }
.fgroup-list summary::before { content: '▸ '; position: absolute; margin-left: -12px; }
.fgroup-list[open] summary::before { content: '▾ '; }
.fgroup-list summary { padding-left: 12px; position: relative; }
.fgroup-list .via { font-weight: 400; }
.field-btn { display: flex; gap: 6px; align-items: center; width: 100%; text-align: left; background: none; border: 0; border-radius: 4px; padding: 4px 6px; min-height: 30px; font-size: 14px; cursor: grab; color: var(--ink); }
.field-btn:hover { background: #fff; }
.field-btn.used { background: var(--accent-soft); font-weight: 600; }
.ficon { width: 30px; flex: 0 0 30px; color: var(--mute); font-size: 11px; font-weight: 700; text-align: center; }
.visual-editor .field input, .visual-editor .field select { max-width: 420px; }
</style>
