<script setup lang="ts">
import { computed, onMounted, ref, shallowRef } from 'vue';
import { createGateway } from '../api/gateway';
import type { AttributeDef, PlatformObject, QuerySpec, SchemaResponse } from '../api/types';
import { loadSchema, runSearch, type SearchResult } from '../engine';
import { localToday } from './format';
import QueryPanel from './QueryPanel.vue';
import RelatedPanel from './RelatedPanel.vue';
import RequestInspector from './RequestInspector.vue';
import ResultsTable from './ResultsTable.vue';

const asOf = localToday();
const gateway = createGateway({ asOf });

const schema = shallowRef<SchemaResponse | null>(null);
const result = shallowRef<SearchResult | null>(null);
const lastSpec = shallowRef<QuerySpec | null>(null);
const selected = shallowRef<PlatformObject | null>(null);
const busy = ref(false);
const error = ref('');

const columns = computed<AttributeDef[]>(() => {
  const spec = lastSpec.value;
  const def = schema.value?.concepts.find((c) => c.name === spec?.concept);
  if (!spec || !def) return [];
  return spec.select.map((n) => def.attributes.find((a) => a.name === n)).filter((a): a is AttributeDef => !!a);
});

onMounted(async () => {
  try {
    schema.value = await loadSchema(gateway);
  } catch (err) {
    error.value = `Could not load the schema: ${String(err)}`;
  }
});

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
    <header class="top">
      <h1 data-testid="title">
        Insight Widget
      </h1>
      <p class="status">
        <span class="pill">Offline</span>
        Synthetic data as of {{ asOf }} · read-only
      </p>
    </header>

    <p
      v-if="error"
      class="error"
      role="alert"
    >
      {{ error }}
    </p>

    <main
      v-if="schema"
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
    <p
      v-else-if="!error"
      class="hint"
    >
      Loading…
    </p>

    <RequestInspector :log="gateway.log" />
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
@media (max-width: 900px) {
  .layout, .main { grid-template-columns: minmax(0, 1fr); }
  .related { width: auto; }
}
</style>
