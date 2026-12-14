<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue';
import type { ReadOnlyGateway } from '../../api/gateway';
import type { DataType, SchemaResponse } from '../../api/types';
import { DatasetFileError, parseDatasetsFile, serializeDatasets } from '../../config-store/datasets';
import { DatasetError, describeDataset, emptyDataset, runDataset, type DatasetDef, type DatasetResult } from '../../engine';
import { downloadFile } from '../download';
import { persistDatasets, savedDatasets } from '../stores';
import CalculatedEditor from './CalculatedEditor.vue';
import { clone, fromGroup, toGroup, type EditableDataset, type EditableGroup } from './editable';
import FilterEditor from './FilterEditor.vue';
import FormulaInput from './FormulaInput.vue';
import PreviewTable from './PreviewTable.vue';
import RelatedEditor from './RelatedEditor.vue';
import SummaryEditor from './SummaryEditor.vue';

// ==============================================================================================
// DATASETS VIEW: saved datasets, the dataset editor (five steps) and the preview of its rows.
// This file is organised in modules; each starts with a MODULE banner that says what it does.
//
//    1. STATE
//    2. THE DATASET BEING EDITED
//    3. OPEN, NEW, RUN
//    4. SAVE, DELETE, IMPORT, EXPORT
//
// The template is marked with REGION comments that name each part of the screen.
// ==============================================================================================

// ==============================================================================================
// MODULE 1 · STATE
// The saved datasets, the dataset being edited, its base filter, the last run and messages.
// ==============================================================================================
const props = defineProps<{ gateway: ReadOnlyGateway; schema: SchemaResponse; today: string }>();

const saved = savedDatasets;
const draft = ref<EditableDataset>(clone(emptyDataset(props.schema.concepts[0]?.name ?? 'Issue', nextId())));
const filter = ref<EditableGroup>(toGroup(undefined));
const result = shallowRef<DatasetResult | null>(null);
const running = ref(false);
const progress = ref('');
const runError = ref('');
const notice = ref('');
const confirmDelete = ref<string | null>(null);
const fileInput = ref<HTMLInputElement | null>(null);
const calcTypes = ref(new Map<string, DataType>());

function nextId(): string {
  let n = 1;
  const ids = new Set(saved.value?.map((d) => d.id) ?? []);
  while (ids.has(`dataset${n}`)) n++;
  return `dataset${n}`;
}

// ==============================================================================================
// MODULE 2 · THE DATASET BEING EDITED
// The dataset as it would be saved, its fields and problems, and whether it has unsaved
// changes.
// ==============================================================================================
/** The dataset as it would be saved (base filter folded back in). */
const current = computed<DatasetDef>(() => {
  const f = fromGroup(filter.value);
  const d = JSON.parse(JSON.stringify(draft.value)) as DatasetDef & { filter?: unknown };
  delete d.filter;
  return f ? { ...d, filter: f } : d;
});
const described = computed(() => describeDataset(current.value, props.schema, calcTypes.value));
const conceptDef = computed(() => props.schema.concepts.find((c) => c.name === draft.value.concept));
const isSaved = computed(() => saved.value.some((d) => d.id === draft.value.id));
const dirty = computed(() => JSON.stringify(saved.value.find((d) => d.id === draft.value.id)) !== JSON.stringify(current.value));

watch(
  () => draft.value.concept,
  (now, before) => {
    if (before === undefined || now === before) return;
    // A new concept invalidates everything that referred to the old one's fields.
    Object.assign(draft.value, { related: [], calculated: [], columns: [], groupBy: [], measures: [], rowFilter: undefined });
    delete draft.value.pivot;
    delete draft.value.orderBy;
    filter.value = toGroup(undefined);
    result.value = null;
  },
);

// ==============================================================================================
// MODULE 3 · OPEN, NEW, RUN
// Opening a saved dataset, starting a new one, and running it through the read-only gateway.
// ==============================================================================================
function open(def: DatasetDef) {
  draft.value = clone(def);
  filter.value = toGroup(def.filter);
  result.value = null;
  runError.value = '';
  calcTypes.value = new Map();
}
function newDataset() {
  open(emptyDataset(props.schema.concepts[0]?.name ?? 'Issue', nextId()));
}

async function run() {
  running.value = true;
  runError.value = '';
  try {
    result.value = await runDataset(props.gateway, props.schema, current.value, {
      today: props.today,
      onProgress: (m) => (progress.value = m),
    });
    calcTypes.value = new Map(result.value.fields.filter((f) => f.source === 'calculated').map((f) => [f.id, f.dataType]));
  } catch (err) {
    result.value = null;
    runError.value = err instanceof DatasetError ? err.problems.join(' · ') : String(err);
  } finally {
    running.value = false;
    progress.value = '';
  }
}

// ==============================================================================================
// MODULE 4 · SAVE, DELETE, IMPORT, EXPORT
// Storing datasets in the widget's own storage and as JSON files.
// ==============================================================================================
function persist(message: string) {
  notice.value = persistDatasets() ? message : `${message} It could not be kept here (no storage, or too large), so use Export to keep it.`;
}
function saveDraft() {
  const def = current.value;
  const i = saved.value.findIndex((d) => d.id === def.id);
  if (i >= 0) saved.value.splice(i, 1, def);
  else saved.value.push(def);
  persist(`Saved "${def.name}".`);
}
function remove(id: string) {
  saved.value = saved.value.filter((d) => d.id !== id);
  confirmDelete.value = null;
  persist('Dataset deleted.');
  if (draft.value.id === id) newDataset();
}

function download(datasets: readonly DatasetDef[], filename: string) {
  downloadFile(serializeDatasets(datasets), 'application/json', filename);
}
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'dataset';

async function importFile(event: Event) {
  const file = (event.target as HTMLInputElement).files?.[0];
  if (!file) return;
  try {
    const incoming = parseDatasetsFile(await file.text());
    for (const d of incoming) {
      const i = saved.value.findIndex((x) => x.id === d.id);
      if (i >= 0) saved.value.splice(i, 1, d);
      else saved.value.push(d);
    }
    persist(`Imported ${incoming.length} dataset${incoming.length === 1 ? '' : 's'} from ${file.name}.`);
    if (incoming[0]) open(incoming[0]);
  } catch (err) {
    notice.value = err instanceof DatasetFileError ? `Could not import: ${err.message}` : `Could not import: ${String(err)}`;
  } finally {
    if (fileInput.value) fileInput.value.value = '';
  }
}
</script>

<template>
  <div class="datasets">
    <!-- ===== REGION · SAVED DATASETS (side list) ===== -->
    <aside
      class="list"
      aria-label="Saved datasets"
    >
      <div class="list-actions">
        <button
          type="button"
          class="primary"
          data-testid="new-dataset"
          @click="newDataset"
        >
          New dataset
        </button>
        <button
          type="button"
          class="secondary"
          data-testid="import"
          @click="fileInput?.click()"
        >
          Import…
        </button>
        <input
          ref="fileInput"
          type="file"
          accept=".json,application/json"
          hidden
          data-testid="import-file"
          @change="importFile"
        >
      </div>
      <ul data-testid="saved-list">
        <li
          v-for="d in saved"
          :key="d.id"
          :class="{ active: d.id === draft.id }"
        >
          <button
            type="button"
            class="item"
            @click="open(d)"
          >
            {{ d.name }}
            <span class="small muted">{{ schema.concepts.find((c) => c.name === d.concept)?.displayName ?? d.concept }}</span>
          </button>
          <template v-if="confirmDelete === d.id">
            <button
              type="button"
              class="link warn"
              @click="remove(d.id)"
            >
              Delete
            </button>
            <button
              type="button"
              class="link"
              @click="confirmDelete = null"
            >
              Keep
            </button>
          </template>
          <button
            v-else
            type="button"
            class="link"
            :aria-label="`Delete ${d.name}`"
            @click="confirmDelete = d.id"
          >
            Delete
          </button>
        </li>
        <li
          v-if="saved.length === 0"
          class="small muted"
        >
          No saved datasets yet. Build one, or import <code>examples/datasets.json</code>.
        </li>
      </ul>
      <button
        v-if="saved.length"
        type="button"
        class="link"
        @click="download(saved, 'insight-datasets.json')"
      >
        Export all ({{ saved.length }})
      </button>
      <p
        v-if="notice"
        class="small notice"
        role="status"
        data-testid="notice"
      >
        {{ notice }}
      </p>
    </aside>

    <!-- ===== REGION · DATASET EDITOR ===== -->
    <section
      class="editor"
      aria-label="Dataset editor"
    >
      <div class="title-row">
        <input
          v-model="draft.name"
          class="title-input"
          type="text"
          aria-label="Dataset name"
          data-testid="dataset-name"
        >
        <button
          type="button"
          class="primary"
          data-testid="save"
          :disabled="!dirty && isSaved"
          @click="saveDraft"
        >
          {{ isSaved ? (dirty ? 'Save changes' : 'Saved') : 'Save' }}
        </button>
        <button
          type="button"
          class="secondary"
          data-testid="export"
          @click="download([current], `${slug(current.name)}.json`)"
        >
          Export
        </button>
      </div>

      <!-- ===== REGION · Step 1 · Source ===== -->
      <details open>
        <summary>1 · Source</summary>
        <label class="inline">Concept
          <select
            v-model="draft.concept"
            data-testid="ds-concept"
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
        <p class="small muted">
          Conditions here are sent with the search, so fewer objects come back.
        </p>
        <FilterEditor
          v-model:group="filter"
          :attributes="conceptDef?.attributes ?? []"
        />
      </details>

      <!-- ===== REGION · Step 2 · Related fields ===== -->
      <details :open="draft.related.length > 0">
        <summary>2 · Related fields <span class="count">{{ draft.related.length }}</span></summary>
        <RelatedEditor
          v-model:dataset="draft"
          :schema="schema"
        />
      </details>

      <!-- ===== REGION · Step 3 · Calculated fields ===== -->
      <details :open="draft.calculated.length > 0">
        <summary>3 · Calculated fields <span class="count">{{ draft.calculated.length }}</span></summary>
        <CalculatedEditor
          v-model:dataset="draft"
          :fields="described.fields"
        />
      </details>

      <!-- ===== REGION · Step 4 · Keep rows where ===== -->
      <details :open="!!draft.rowFilter">
        <summary>4 · Keep rows where</summary>
        <p class="small muted">
          A formula on any field, including related and calculated ones, e.g. <code>caCount = 0</code>.
        </p>
        <FormulaInput
          :model-value="draft.rowFilter ?? ''"
          :fields="described.fields"
          label="Row filter"
          optional
          placeholder="Keep all rows"
          testid="row-filter"
          @update:model-value="(v: string) => (v.trim() ? (draft.rowFilter = v) : delete draft.rowFilter)"
        />
      </details>

      <!-- ===== REGION · Step 5 · Result ===== -->
      <details open>
        <summary>5 · Result</summary>
        <SummaryEditor
          v-model:dataset="draft"
          :fields="described.fields"
        />
      </details>
    </section>

    <!-- ===== REGION · PREVIEW: problems, progress and the first rows ===== -->
    <section
      class="result"
      aria-label="Preview"
    >
      <div class="title-row">
        <h2>Preview</h2>
        <button
          type="button"
          class="primary"
          data-testid="run-preview"
          :disabled="running || described.errors.length > 0"
          @click="run"
        >
          {{ running ? 'Running…' : 'Run preview' }}
        </button>
      </div>
      <ul
        v-if="described.errors.length"
        class="problems"
        data-testid="problems"
      >
        <li
          v-for="e in described.errors"
          :key="e"
        >
          {{ e }}
        </li>
      </ul>
      <p v-if="progress">
        {{ progress }}
      </p>
      <p
        v-if="runError"
        class="error"
        role="alert"
      >
        {{ runError }}
      </p>
      <template v-if="result">
        <p
          class="summary"
          data-testid="preview-stats"
        >
          <strong>{{ result.fetched }}</strong> matching of {{ result.total }} objects read ·
          <strong data-testid="kept">{{ result.rows.length }}</strong> rows kept ·
          <strong>{{ result.table.rows.length }}</strong> result rows ·
          {{ result.calls }} calls
          <span
            v-if="result.truncated"
            class="warn"
          >· stopped at the row limit</span>
        </p>
        <PreviewTable :table="result.table" />
      </template>
      <p
        v-else-if="!running && !runError"
        class="hint"
      >
        Run the preview to see the result. Every call it makes appears in the request inspector below.
      </p>
    </section>
  </div>
</template>
