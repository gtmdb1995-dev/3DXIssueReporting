<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue';
import type { ReadOnlyGateway } from '../../api/gateway';
import type { AttributeValue, PlatformObject, SchemaResponse } from '../../api/types';
import { mergeImport, parseBoardsFile, serializeBoards } from '../../config-store/boards';
import { copyFromLibrary, type LibraryEntry } from '../../config-store/library';
import { DatasetFileError } from '../../config-store/datasets';
import {
  allVisualIds,
  autoTitle,
  checkBoards,
  compileReport,
  computeVisual,
  DatasetError,
  describeBoard,
  describeDataset,
  describeVisual,
  drillRows,
  emptyBoard,
  EMPTY_KEY,
  emptyReport,
  newVisual,
  nextId,
  OTHER_KEY,
  questionsFor,
  ROW_ID,
  ROW_TYPE,
  reportHint,
  rowTable,
  runDataset,
  valuesOf,
  visualFromQuestion,
  type ActiveFilter,
  type BoardDef,
  type CompiledReport,
  type DatasetDef,
  type DatasetResult,
  pruneDeck,
  type DeckSettings,
  type DrillPoint,
  type FieldInfo,
  type Question,
  type Row,
  type VisualData,
  type VisualDef,
} from '../../engine';
import { fileSlug } from '../../export';
import { downloadFile } from '../download';
import { clone, type Editable } from '../datasets/editable';
import RelatedPanel from '../RelatedPanel.vue';
import { persistBoards, persistDatasets, pinnedView, savedBoards, savedDatasets } from '../stores';
import { teamReports } from '../library';
import type { OptionContext } from './chart-option';
import { downloadBoardPptx } from './pptx-export';
import VisualCard from './VisualCard.vue';
import VisualEditor from './VisualEditor.vue';
import DeckSettingsEditor from './DeckSettingsEditor.vue';
import ReportPane from '../report/ReportPane.vue';

// ==============================================================================================
// BOARDS VIEW: one board (tabs of visuals) with filters, editing and export.
// This file is organised in modules; each starts with a MODULE banner that says what it does.
//
//    1. PROPS AND BOARD STATE
//    2. TEAM REPORTS (BUNDLED, READ-ONLY)
//    3. DATASETS AND THEIR ROWS
//    4. BOARD LIFECYCLE: NEW, OPEN, SAVE, DELETE, IMPORT, EXPORT
//    5. TABS
//    6. VISUALS: ADD, EDIT, MOVE, REMOVE
//    7. POWERPOINT SETTINGS OF THE BOARD
//    8. BOARD FILTERS
//    9. WHAT EACH VISUAL SHOWS
//   10. CLICKS: CHART SELECTION, DRILL-DOWN, DRILL-THROUGH, ROW PANEL
//   11. POWERPOINT EXPORT
//   12. SINGLE-VISUAL MODE (PIN) AND START-UP
//
// The template is marked with REGION comments that name the modules behind each part of the screen.
// ==============================================================================================

// ==============================================================================================
// MODULE 1 · PROPS AND BOARD STATE
// The inputs from the app (gateway, schema, today, pinned visual) and every piece of state the
// board view keeps: the open board (draft), edit mode, active tab, dataset runs, notices, the
// chart selection, drill-down, drill-through, the row panel and the visual being edited.
// Only state lives here; the modules below change it.
// Used by: all modules
// ==============================================================================================
const props = defineProps<{
  gateway: ReadOnlyGateway;
  schema: SchemaResponse;
  today: string;
  /** Single-visual mode: show only this pinned visual. */
  single?: { board: string; visual: string } | null;
}>();

type EditableBoard = Editable<BoardDef>;
interface Run {
  result?: DatasetResult;
  error?: string;
}

const draft = ref<EditableBoard | null>(null);
const editing = ref(false);
const activeTab = ref('');
const runs = shallowRef(new Map<string, Run>());
const running = ref(false);
const notice = ref('');
const confirmDelete = ref<string | null>(null);
const fileInput = ref<HTMLInputElement | null>(null);
/** The chart selection: filters the other visuals on the tab that show the same kind of object. */
const cross = ref<(ActiveFilter & { text: string; concept: string }) | null>(null);
const drill = shallowRef<{ title: string; rows: Row[]; fields: readonly FieldInfo[] } | null>(null);
const related = shallowRef<PlatformObject | null>(null);
const editor = ref<{ tabId: string; index: number; model: Editable<VisualDef> } | null>(null);
/** The report visual being built in the side pane. */
const selectedId = ref<string | null>(null);
/** Drill-through: the tab opened from a chart click, filtered to the objects behind the point. */
const through = ref<{ tab: string; from: string; ids: string[]; concept: string; text: string } | null>(null);

// ==============================================================================================
// MODULE 2 · TEAM REPORTS (BUNDLED, READ-ONLY)
// The standard reports shipped in config/reports/: the list in the side bar (with drafts on
// request), opening one read-only, and "Copy to my reports" so it can be changed.
// Uses: module 4 (open, persist)
// Used by: the side bar, module 3 (datasets of a team report)
// ==============================================================================================
const showDrafts = ref(false);
const hasDrafts = teamReports.some((e) => e.status === 'draft');
/** The team report file the open board comes from (null: the user's own board). */
const libraryFile = ref<string | null>(null);
const libraryEntry = computed<LibraryEntry | undefined>(() => teamReports.find((e) => e.file === libraryFile.value));
const teamList = computed(() =>
  teamReports
    .filter((e) => e.status === 'active' || showDrafts.value)
    .map((e) => ({ entry: e, problems: e.error ? [e.error] : checkBoards(e, props.schema) })),
);
const importProblems = ref<string[]>([]);

/** Opens a team report, read-only. */
function openTeam(entry: LibraryEntry, b: BoardDef) {
  open(b);
  libraryFile.value = entry.file;
  notice.value = `"${b.name}" is a team report (read-only). Use “Copy to my reports” to change it.`;
}
function copyTeam() {
  const entry = libraryEntry.value;
  const b = draft.value;
  if (!entry || !b) return;
  const r = copyFromLibrary({ boards: saved.value, datasets: savedDatasets.value }, entry, b.id);
  savedDatasets.value = r.datasets;
  saved.value = r.boards;
  persistDatasets();
  const copy = r.boards.find((x) => x.id === r.importedBoards[0]);
  if (copy) open(copy);
  persist(`Copied "${b.name}" to your reports. You can change it now.`);
}

// ==============================================================================================
// MODULE 3 · DATASETS AND THEIR ROWS
// Finds the dataset behind each visual (a saved dataset, or the query a report visual's wells
// make), runs it through the read-only gateway once per distinct source, keeps the results in
// `runs`, and forgets results no visual needs any more. Reruns when a visual's source changes.
// Uses: the read-only gateway (runDataset)
// Used by: modules 6, 8, 9, 10
// ==============================================================================================
const datasetById = (id: string) => libraryEntry.value?.datasets.find((d) => d.id === id) ?? savedDatasets.value.find((d) => d.id === id);
function fieldsOf(id: string): readonly FieldInfo[] {
  const run = runs.value.get(id)?.result;
  if (run) return run.fields;
  const def = datasetById(id);
  return def ? describeDataset(def, props.schema).fields : [];
}
const fieldsOrNone = (id: string) => (datasetById(id) ? fieldsOf(id) : undefined);

/** Report visuals (built from wells) compiled to the dataset they run and the visual they show. */
const compiledReports = computed(() => {
  const out = new Map<string, CompiledReport>();
  for (const t of draft.value?.tabs ?? []) {
    for (const v of t.visuals as VisualDef[]) if (v.report) out.set(v.id, compileReport(clone(v) as VisualDef, props.schema, datasetById));
  }
  return out;
});
/** What a visual's rows come from: a saved dataset, or the query its wells make (shared when equal). */
function sourceOf(v: VisualDef): { key: string; def?: DatasetDef; missing: string } {
  if (!v.report) return { key: v.dataset, missing: `Dataset "${v.dataset}" not found. Import it in the Datasets tab.`, ...(datasetById(v.dataset) ? { def: datasetById(v.dataset) as DatasetDef } : {}) };
  const c = compiledReports.value.get(v.id);
  const def = c?.dataset;
  return def ? { key: `report:${JSON.stringify(def)}`, def, missing: '' } : { key: `report-missing:${v.id}`, missing: c?.problems.join(' · ') ?? 'Not found' };
}
const viewOf = (v: VisualDef): VisualDef => (v.report ? (compiledReports.value.get(v.id)?.visual ?? v) : v);
function fieldsFor(v: VisualDef): readonly FieldInfo[] {
  const s = sourceOf(v);
  const run = runs.value.get(s.key)?.result;
  if (run) return run.fields;
  return s.def ? describeDataset(s.def, props.schema).fields : [];
}
const resultOf = (v: VisualDef) => runs.value.get(sourceOf(v).key)?.result;
const conceptOf = (v: VisualDef) => sourceOf(v).def?.concept ?? '';
const allVisuals = computed(() => (draft.value?.tabs ?? []).flatMap((t) => t.visuals as VisualDef[]));

let again = false;
async function runDatasets(force = false) {
  const b = draft.value;
  if (!b) return;
  if (running.value) {
    again = true;
    return;
  }
  running.value = true;
  const sources = new Map<string, { def?: DatasetDef; missing: string }>();
  for (const v of allVisuals.value) {
    const s = sourceOf(v);
    if (!sources.has(s.key)) sources.set(s.key, s);
  }
  for (const [key, s] of sources) {
    if (!force && runs.value.get(key)?.result) continue;
    const next = new Map(runs.value);
    if (!s.def) {
      next.set(key, { error: s.missing });
    } else {
      try {
        next.set(key, { result: await runDataset(props.gateway, props.schema, s.def, { today: props.today, allAttributes: true }) });
      } catch (err) {
        next.set(key, { error: err instanceof DatasetError ? err.problems.join(' · ') : String(err) });
      }
    }
    runs.value = next;
  }
  // Forget results no visual uses any more (e.g. after changing a visual's fields).
  const inUse = new Set(allVisuals.value.map((v) => sourceOf(v).key));
  if ([...runs.value.keys()].some((k) => !inUse.has(k))) runs.value = new Map([...runs.value].filter(([k]) => inUse.has(k)));
  running.value = false;
  if (again) {
    again = false;
    void runDatasets();
  }
}
watch(
  () => allVisuals.value.map((v) => sourceOf(v).key).join('\n'),
  () => void runDatasets(),
);

// ==============================================================================================
// MODULE 4 · BOARD LIFECYCLE: NEW, OPEN, SAVE, DELETE, IMPORT, EXPORT
// Everything that loads or stores whole boards: a new board, opening a saved one, saving
// (only when the board has no problems), deleting, and the board JSON import and export.
// Boards are kept in the widget's own storage (persistBoards); nothing goes to the platform.
// Uses: module 3 (runDatasets)
// Used by: the side bar and the board header
// ==============================================================================================
const saved = savedBoards;
const current = computed(() => (draft.value ? (JSON.parse(JSON.stringify(draft.value)) as BoardDef) : null));
const problems = computed(() => (current.value ? describeBoard(current.value, fieldsOrNone) : []));
const isSaved = computed(() => !!draft.value && saved.value.some((b) => b.id === draft.value?.id));
const dirty = computed(() => {
  const c = current.value;
  return !!c && JSON.stringify(saved.value.find((b) => b.id === c.id)) !== JSON.stringify(c);
});

function open(b: BoardDef, edit = false) {
  libraryFile.value = null;
  importProblems.value = [];
  through.value = null;
  draft.value = clone(b);
  editing.value = edit;
  activeTab.value = b.tabs[0]?.id ?? '';
  cross.value = null;
  drill.value = null;
  related.value = null;
  editor.value = null;
  selectedId.value = null;
  void runDatasets();
}
function newBoard() {
  open(emptyBoard(nextId('board', saved.value.map((b) => b.id))), true);
}
function persist(message: string) {
  notice.value = persistBoards() ? message : `${message} It could not be kept here (no storage, or too large), so use Export to keep it.`;
}
function saveBoard() {
  const b = current.value;
  if (!b || problems.value.length) return;
  const i = saved.value.findIndex((x) => x.id === b.id);
  if (i >= 0) saved.value.splice(i, 1, b);
  else saved.value.push(b);
  persist(`Saved "${b.name}".`);
}
function remove(id: string) {
  saved.value = saved.value.filter((b) => b.id !== id);
  confirmDelete.value = null;
  if (draft.value?.id === id) draft.value = null;
  persist('Board deleted.');
}
function exportBoards(boards: readonly BoardDef[], name: string) {
  downloadFile(serializeBoards(boards, savedDatasets.value), 'application/json', `${fileSlug(name, 'board')}.board.json`);
}
async function importFile(event: Event) {
  const file = (event.target as HTMLInputElement).files?.[0];
  if (!file) return;
  try {
    const incoming = parseBoardsFile(await file.text());
    const r = mergeImport({ boards: saved.value, datasets: savedDatasets.value }, incoming);
    savedDatasets.value = r.datasets;
    saved.value = r.boards;
    persistDatasets();
    const renamed = [...r.renamedDatasets].map(([a, b]) => `${a} → ${b}`);
    persist(
      `Imported ${r.importedBoards.length} board${r.importedBoards.length === 1 ? '' : 's'} and ${r.addedDatasets.length} new dataset${r.addedDatasets.length === 1 ? '' : 's'} from ${file.name}.` +
        (renamed.length ? ` Datasets with a taken name were added as: ${renamed.join(', ')}.` : ''),
    );
    const first = r.boards.find((b) => b.id === r.importedBoards[0]);
    runs.value = new Map();
    if (first) open(first);
    importProblems.value = checkBoards(incoming, props.schema, (id) => savedDatasets.value.find((d) => d.id === id));
    if (importProblems.value.length) notice.value += ` Check found ${importProblems.value.length} problem${importProblems.value.length === 1 ? '' : 's'}:`;
  } catch (err) {
    notice.value = `Could not import: ${err instanceof DatasetFileError ? err.message : String(err)}`;
  } finally {
    if (fileInput.value) fileInput.value.value = '';
  }
}

// ==============================================================================================
// MODULE 5 · TABS
// The tab being shown, adding a tab and removing one (a board keeps at least one).
// Used by: the tab bar
// ==============================================================================================
const tab = computed(() => draft.value?.tabs.find((t) => t.id === activeTab.value) ?? draft.value?.tabs[0]);
function addTab() {
  const b = draft.value;
  if (!b) return;
  const id = nextId('tab', b.tabs.map((t) => t.id));
  b.tabs.push({ id, name: `Tab ${b.tabs.length + 1}`, visuals: [] });
  activeTab.value = id;
}
function removeTab(id: string) {
  const b = draft.value;
  if (!b || b.tabs.length < 2) return;
  b.tabs = b.tabs.filter((t) => t.id !== id);
  activeTab.value = b.tabs[0]?.id ?? '';
}

// ==============================================================================================
// MODULE 6 · VISUALS: ADD, EDIT, MOVE, REMOVE
// Adding a visual (from a question, as a blank report visual, or the classic editor on a saved
// dataset), editing it in the report pane or the visual editor, moving and removing it.
// Uses: module 3 (fields, runs)
// Used by: the visual grid, ReportPane, VisualEditor
// ==============================================================================================
/** "Add visual" first asks what the user wants to know; building one yourself is one of the choices. */
const asking = ref(false);
const questions = computed(() => questionsFor(props.schema));
const questionGroups = computed(() =>
  props.schema.concepts
    .map((c) => ({ label: c.displayName, items: questions.value.filter((q) => q.report.concept === c.name) }))
    .filter((g) => g.items.length > 0),
);
function addVisual() {
  asking.value = true;
  selectedId.value = null;
  editor.value = null;
}
/** A finished visual that answers the question. It can still be changed with "Build". */
function addQuestion(q: Question) {
  const b = draft.value;
  const t = tab.value;
  if (!b || !t) return;
  const c = compileReport(visualFromQuestion(q, nextId('v', allVisualIds(b as BoardDef))), props.schema, datasetById);
  t.visuals.push(clone(c.visual));
  asking.value = false;
}
/** A new report visual on the same object type as the last one on this tab, ready to build. */
function addBlankVisual() {
  asking.value = false;
  const b = draft.value;
  const t = tab.value;
  if (!b || !t) return;
  const last = [...(t.visuals as VisualDef[])].reverse().find((x) => x.report);
  const concept = last ? last.report?.concept : props.schema.concepts[0]?.name;
  const v: VisualDef = {
    id: nextId('v', allVisualIds(b as BoardDef)),
    title: '',
    kind: 'bar',
    dataset: last && !last.report?.concept ? last.dataset : '',
    groupBy: [],
    measures: [],
    columns: [],
    size: 'l',
    report: { ...emptyReport(concept), values: [{ id: 'm1', op: 'count' }] },
  };
  const c = compileReport(v, props.schema, datasetById);
  t.visuals.push(clone({ ...c.visual, title: autoTitle(c.visual, props.schema, datasetById) }));
  selectedId.value = v.id;
  editor.value = null;
}
const selectedIndex = computed(() => (editing.value && selectedId.value ? (tab.value?.visuals.findIndex((x) => x.id === selectedId.value) ?? -1) : -1));
function editAt(index: number) {
  const v = tab.value?.visuals[index];
  if (!v) return;
  if (v.report) {
    selectedId.value = v.id;
    editor.value = null;
  } else {
    selectedId.value = null;
    editVisual(index);
  }
}
function removeAt(index: number) {
  const list = tab.value?.visuals;
  const v = list?.[index];
  if (!list || !v) return;
  if (v.id === selectedId.value) selectedId.value = null;
  list.splice(index, 1);
}
/** Classic visual on a saved dataset (the M5 editor). */
function addClassicVisual() {
  const b = draft.value;
  const t = tab.value;
  const ds = savedDatasets.value[0];
  if (!b || !t || !ds) return;
  selectedId.value = null;
  const v = newVisual(nextId('v', allVisualIds(b as BoardDef)), 'bar', ds.id, fieldsOf(ds.id));
  editor.value = { tabId: t.id, index: -1, model: clone(v) };
}
function editVisual(index: number) {
  const t = tab.value;
  const v = t?.visuals[index];
  if (t && v) editor.value = { tabId: t.id, index, model: clone(v) };
}
const editorProblems = computed(() => {
  const e = editor.value;
  return e ? describeVisual(JSON.parse(JSON.stringify(e.model)) as VisualDef, fieldsOrNone(e.model.dataset)) : [];
});
function finishEdit() {
  const e = editor.value;
  const t = draft.value?.tabs.find((x) => x.id === e?.tabId);
  if (!e || !t || editorProblems.value.length) return;
  const v = clone(e.model);
  if (e.index < 0) t.visuals.push(v);
  else t.visuals.splice(e.index, 1, v);
  editor.value = null;
  void runDatasets();
}
function moveVisual(index: number, step: -1 | 1) {
  const list = tab.value?.visuals;
  const v = list?.[index];
  if (!list || !v || index + step < 0 || index + step >= list.length) return;
  list.splice(index, 1);
  list.splice(index + step, 0, v);
}
watch(
  () => editor.value?.model.dataset,
  (id) => {
    if (id && !runs.value.get(id)?.result) {
      void (async () => {
        const def = datasetById(id);
        if (!def) return;
        try {
          const result = await runDataset(props.gateway, props.schema, def, { today: props.today, allAttributes: true });
          runs.value = new Map(runs.value).set(id, { result });
        } catch {
          /* shown when the visual is added */
        }
      })();
    }
  },
);

// ==============================================================================================
// MODULE 7 · POWERPOINT SETTINGS OF THE BOARD
// Stores the deck settings the PowerPoint panel emits, and after every visual change drops
// settings that no longer fit (the rules are in engine/deck.ts), so the board can always be saved.
// Uses: engine/deck.ts (pruneDeck)
// Used by: DeckSettingsEditor, module 11
// ==============================================================================================
function setDeck(deck: DeckSettings | undefined) {
  const b = draft.value;
  if (!b) return;
  if (deck) b.deck = clone(deck);
  else delete b.deck;
}
// Visuals change in the visual editor, the report pane and on removal. After each change, drop
// PowerPoint settings that no longer fit (see pruneDeck), so the board can always be saved.
watch(
  () => draft.value?.tabs.map((t) => t.visuals.map((v) => `${v.id}:${v.kind}`).join(',')).join('|'),
  () => {
    const b = draft.value;
    if (!b?.deck) return;
    const next = pruneDeck(b.deck, b.tabs.flatMap((t) => t.visuals));
    if (next !== b.deck) setDeck(next);
  },
);

// ==============================================================================================
// MODULE 8 · BOARD FILTERS
// The filter bar: adding a board filter, the values to choose from, ticking values, and the
// filters that apply to one visual (board filters + chart selection + drill-through).
// Uses: module 3 (results), module 10 (cross, through)
// Used by: module 9
// ==============================================================================================
const allFields = computed(() => {
  const out = new Map<string, FieldInfo>();
  for (const v of allVisuals.value) for (const f of fieldsFor(v)) if (!out.has(f.id)) out.set(f.id, f);
  return out;
});
const filterLabels = computed(() => new Map([[ROW_ID, 'the drill-through selection'], ...(draft.value?.filters ?? []).map((f): [string, string] => [f.field, f.label])]));
const newFilterField = ref('');
function addFilter() {
  const f = allFields.value.get(newFilterField.value);
  if (!f || !draft.value) return;
  draft.value.filters.push({ field: f.id, label: f.label, values: [], ...(f.dataType === 'date' ? { bucket: 'month' as const } : {}) });
  newFilterField.value = '';
}
/** Values of a field in one visual's rows (for its own filters). */
function choicesFor(v: VisualDef, field: string): string[] {
  const run = resultOf(v);
  return run ? valuesOf(field, [run]) : [];
}
function choices(field: string, bucket?: 'day' | 'week' | 'month' | 'quarter' | 'year'): string[] {
  const sets = [...runs.value.values()].flatMap((r) => (r.result ? [r.result] : []));
  return valuesOf(field, sets, bucket);
}
function toggleValue(index: number, value: string, on: boolean) {
  const f = draft.value?.filters[index];
  if (!f) return;
  f.values = on ? [...f.values, value] : f.values.filter((x) => x !== value);
  drill.value = null;
}
function filtersFor(v: VisualDef): ActiveFilter[] {
  const board = current.value?.filters ?? [];
  const c = cross.value;
  const t = through.value;
  return [
    ...board,
    ...(c && conceptOf(v) === c.concept ? [c] : []),
    ...(t && tab.value?.id === t.tab && conceptOf(v) === t.concept ? [{ field: ROW_ID, values: t.ids }] : []),
  ];
}

// ==============================================================================================
// MODULE 9 · WHAT EACH VISUAL SHOWS
// Computes a visual's data from its dataset rows with the given filters, or says why it
// cannot (report not finished, dataset error, invalid visual). Also the labels a chart needs.
// The board uses it with all filters; the PowerPoint export with the board filters only.
// Uses: modules 3 and 8
// Used by: the visual cards, modules 10 and 11
// ==============================================================================================
type Computed = { data: VisualData | null; error: string; hint?: string };
/** One visual's data with the given filters (the board shows it; the PowerPoint export uses it too). */
function computeOne(stored: VisualDef, filters: readonly ActiveFilter[]): Computed {
  const v = viewOf(stored);
  const problems = stored.report ? (compiledReports.value.get(stored.id)?.problems ?? []) : [];
  if (problems.length) return { data: null, error: problems.join(' · ') };
  const hint = reportHint(stored);
  if (hint) return { data: null, error: '', hint };
  const run = runs.value.get(sourceOf(stored).key);
  if (!run) return { data: null, error: '' };
  if (run.error) return { data: null, error: run.error };
  const result = run.result as DatasetResult;
  const p = describeVisual(v, result.fields);
  if (p.length) return { data: null, error: p.join(' · ') };
  try {
    return { data: computeVisual(v, result, { today: props.today, filters: [...filters] }), error: '' };
  } catch (err) {
    return { data: null, error: String(err) };
  }
}
const computed_ = computed(() => {
  const out = new Map<string, Computed>();
  for (const stored of (tab.value?.visuals ?? []) as VisualDef[]) out.set(viewOf(stored).id, computeOne(stored, filtersFor(viewOf(stored))));
  return out;
});

function contextOf(stored: VisualDef): OptionContext {
  const v = viewOf(stored);
  const f = fieldsFor(stored);
  const values = (id: string | undefined) => f.find((x) => x.id === id)?.values;
  const cat = values(v.groupBy[0]?.field);
  const ser = values(v.pivot?.field);
  return { ...(cat ? { categoryValues: cat } : {}), ...(ser ? { seriesValues: ser } : {}) };
}

// ==============================================================================================
// MODULE 10 · CLICKS: CHART SELECTION, DRILL-DOWN, DRILL-THROUGH, ROW PANEL
// A click on a chart point filters the other visuals (cross-filter) and lists the rows behind
// it, or opens the drill-through tab. A click on a table row opens it with its related objects.
// Uses: module 9 (computed data)
// Used by: the visual cards, the drill list, RelatedPanel
// ==============================================================================================
/** Click on a chart point: filter the other visuals by that category and show the rows behind it. */
function select(stored: VisualDef, point: DrillPoint) {
  const v = viewOf(stored);
  const entry = computed_.value.get(v.id);
  const data = entry?.data;
  const run = resultOf(stored);
  if (!data || !run) return;
  const g = v.groupBy[0];
  if (point.category !== undefined && g && v.kind !== 'table') {
    const same = cross.value?.sourceVisual === v.id && cross.value.values[0] === point.category;
    const label = run.fields.find((f) => f.id === g.field)?.label ?? g.field;
    cross.value = same
      ? null
      : { field: g.field, ...(g.bucket ? { bucket: g.bucket } : {}), values: point.category === OTHER_KEY && data.kind === 'chart' && data.otherKeys ? [...data.otherKeys] : [point.category], sourceVisual: v.id, concept: conceptOf(stored), text: `${label} = ${point.category === EMPTY_KEY ? '(empty)' : point.category}` };
  }
  const rows = drillRows(v, data, run.fields, point, props.today);
  const m = point.measureId ? v.measures.find((x) => x.id === point.measureId) : undefined;
  const parts = [v.title, point.category, point.pivotKey, m && v.measures.length > 1 ? m.label : undefined].filter((x) => x !== undefined);
  if (!props.single && stored.drillTo && stored.drillTo !== tab.value?.id && draft.value?.tabs.some((t) => t.id === stored.drillTo)) {
    through.value = { tab: stored.drillTo, from: tab.value?.id ?? '', ids: [...new Set(rows.map((r) => String(r[ROW_ID])))], concept: conceptOf(stored), text: parts.join(' · ') };
    activeTab.value = stored.drillTo;
    cross.value = null;
    drill.value = null;
    related.value = null;
    return;
  }
  drill.value = { title: parts.join(' · '), rows, fields: run.fields };
  related.value = null;
}
const drillTable = computed(() => {
  const d = drill.value;
  if (!d) return null;
  const preferred = ['name', 'title', 'state', 'priority', 'severity', 'owner', 'responsible', 'dueDate'];
  const ids = [...preferred.filter((id) => d.fields.some((f) => f.id === id)), ...d.fields.filter((f) => f.source !== 'attribute').map((f) => f.id)];
  return rowTable(d.rows, d.fields, ids);
});
/** A row clicked in a table visual: show it with its related objects. */
function openVisualRow(v: VisualDef, row: Row) {
  const fields = resultOf(v)?.fields ?? [];
  drill.value = { title: `${v.title} · ${String(row.name ?? '')}`, rows: [row], fields };
  openRow(row);
}
function openRow(row: Row) {
  const id = row[ROW_ID];
  const type = row[ROW_TYPE];
  if (typeof id !== 'string' || typeof type !== 'string') return;
  const attributes: Record<string, AttributeValue> = {};
  for (const [k, val] of Object.entries(row)) if (!k.startsWith('$')) attributes[k] = val;
  related.value = { id, type, attributes };
}
function goBack() {
  const t = through.value;
  through.value = null;
  if (t) activeTab.value = t.from;
}
const tabName = (id: string | undefined) => (id ? draft.value?.tabs.find((t) => t.id === id)?.name : undefined);

// ==============================================================================================
// MODULE 11 · POWERPOINT EXPORT
// The PowerPoint button: hands the board and module 9's computing to ui/boards/pptx-export.ts,
// which draws the charts, lays out the slides and downloads the deck. Every tab, board filters
// only (no chart selection or drill-through).
// Uses: modules 7 and 9, pptx-export.ts
// Used by: the board header
// ==============================================================================================
const exporting = ref(false);
async function exportPptx() {
  const b = current.value;
  if (!b || exporting.value) return;
  exporting.value = true;
  try {
    await downloadBoardPptx(b, props.today, { compute: (stored) => computeOne(stored, b.filters), view: viewOf, context: contextOf });
  } finally {
    exporting.value = false;
  }
}

// ==============================================================================================
// MODULE 12 · SINGLE-VISUAL MODE (PIN) AND START-UP
// Pinning one visual so the widget shows only that visual, and the visuals shown on a tab.
// Kept last: its start-up watch opens the pinned board at once and needs every module above.
// Used by: the visual cards, the app's pinned view
// ==============================================================================================
function pin(v: VisualDef) {
  if (!draft.value) return;
  pinnedView.value = { board: draft.value.id, visual: v.id };
  if (!persistBoards()) notice.value = 'Pinned, but it could not be kept here (no storage).';
}
function unpin() {
  pinnedView.value = null;
  persistBoards();
}
/** The visuals shown: all of the tab, or only the pinned one. */
const shown = computed(() => {
  const all = ((tab.value?.visuals ?? []) as VisualDef[]).map((v, i) => ({ v, i }));
  return props.single ? all.filter((x) => x.v.id === props.single?.visual) : all;
});
watch(
  () => props.single,
  (s) => {
    const b = s && saved.value.find((x) => x.id === s.board);
    if (!b) return;
    open(b);
    activeTab.value = b.tabs.find((t) => t.visuals.some((v) => v.id === s.visual))?.id ?? activeTab.value;
  },
  { immediate: true },
);
</script>

<template>
  <div
    class="boards"
    :class="{ single: !!single }"
  >
    <!-- ===== REGION · SIDE BAR: new / import, my boards (module 4) and team reports (module 2) ===== -->
    <aside
      v-if="!single"
      class="panel list"
      aria-label="Saved boards"
    >
      <div class="row">
        <button
          type="button"
          class="primary"
          data-testid="new-board"
          @click="newBoard"
        >
          New board
        </button>
        <button
          type="button"
          class="secondary"
          @click="fileInput?.click()"
        >
          Import…
        </button>
        <input
          ref="fileInput"
          type="file"
          accept=".json,application/json"
          hidden
          data-testid="import-board"
          @change="importFile"
        >
      </div>
      <ul
        class="saved"
        data-testid="board-list"
      >
        <li
          v-for="b in saved"
          :key="b.id"
          :class="{ active: draft?.id === b.id }"
        >
          <button
            type="button"
            class="item"
            @click="open(b)"
          >
            {{ b.name }}
            <span class="small muted">{{ b.tabs.reduce((n, t) => n + t.visuals.length, 0) }} visuals</span>
          </button>
          <template v-if="confirmDelete === b.id">
            <button
              type="button"
              class="link warn"
              @click="remove(b.id)"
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
            @click="confirmDelete = b.id"
          >
            Delete
          </button>
        </li>
        <li
          v-if="saved.length === 0"
          class="muted small"
        >
          No boards yet.
        </li>
      </ul>
      <button
        v-if="saved.length > 1"
        type="button"
        class="link"
        @click="exportBoards(saved, 'boards')"
      >
        Export all ({{ saved.length }})
      </button>
      <p
        v-if="notice"
        class="notice small"
        role="status"
        data-testid="board-notice"
      >
        {{ notice }}
      </p>
      <ul
        v-if="importProblems.length"
        class="problems-list"
        data-testid="import-problems"
      >
        <li
          v-for="p in importProblems"
          :key="p"
        >
          {{ p }}
        </li>
      </ul>

      <!-- ===== REGION · Team reports list (module 2) ===== -->
      <section
        v-if="teamReports.length"
        class="team"
        data-testid="team-reports"
      >
        <h3>Team reports</h3>
        <ul class="saved">
          <template
            v-for="t in teamList"
            :key="t.entry.file"
          >
            <li
              v-for="b in t.entry.boards"
              :key="`${t.entry.file}/${b.id}`"
              :class="{ active: libraryFile === t.entry.file && draft?.id === b.id }"
            >
              <button
                type="button"
                class="item"
                :data-testid="`team-${b.id}`"
                :title="t.entry.description ?? ''"
                @click="openTeam(t.entry, b)"
              >
                <span class="name-row">
                  {{ b.name }}
                  <span
                    v-if="t.entry.status === 'draft'"
                    class="badge draft"
                  >Draft</span>
                  <span
                    v-if="t.problems.length"
                    class="badge bad"
                    :title="t.problems.join('\n')"
                  >{{ t.problems.length }} problem{{ t.problems.length === 1 ? '' : 's' }}</span>
                </span>
                <span class="small muted">{{ t.entry.description }}<template v-if="t.entry.owner"> · {{ t.entry.owner }}</template></span>
              </button>
            </li>
            <li
              v-if="t.entry.error"
              class="small"
              :data-testid="`team-error-${t.entry.file}`"
            >
              {{ t.entry.file }} <span class="badge bad">cannot be read</span>
              <ul class="problems-list">
                <li>{{ t.entry.error }}</li>
              </ul>
            </li>
          </template>
        </ul>
        <label
          v-if="hasDrafts"
          class="check small"
        >
          <input
            v-model="showDrafts"
            type="checkbox"
            data-testid="show-drafts"
          >
          Show drafts
        </label>
      </section>
    </aside>

    <!-- ===== REGION · EMPTY STATE: no board open ===== -->
    <section
      v-if="!draft && !single"
      class="hint"
    >
      Open a report on the left, or click <b>New board</b>, then <b>Add visual</b> and pick a question, e.g. "Which Issues are overdue?".
    </section>

    <!-- ===== REGION · THE OPEN BOARD ===== -->
    <section
      v-else-if="draft"
      class="board"
      aria-label="Board"
    >
      <!-- ===== REGION · Board header, pinned mode (module 12) ===== -->
      <header
        v-if="single"
        class="single-head"
      >
        <span class="small muted">{{ draft.name }}</span>
        <button
          type="button"
          class="link"
          data-testid="unpin"
          @click="unpin"
        >
          Show the full report
        </button>
      </header>
      <!-- ===== REGION · Board header: name, status, Edit, Save, Export, PowerPoint (modules 4, 11) ===== -->
      <header
        v-else
        class="board-head"
      >
        <input
          v-if="editing"
          v-model="draft.name"
          type="text"
          class="title-input"
          aria-label="Board name"
          data-testid="board-name"
        >
        <h2
          v-else
          data-testid="board-title"
        >
          {{ draft.name }}
        </h2>
        <span
          v-if="libraryFile"
          class="badge"
          data-testid="team-badge"
        >Team report · read-only</span>
        <span
          v-else-if="dirty"
          class="small muted"
        >{{ isSaved ? 'Unsaved changes' : 'Not saved yet' }}</span>
        <div class="row end">
          <button
            v-if="libraryFile"
            type="button"
            class="primary"
            data-testid="copy-report"
            @click="copyTeam"
          >
            Copy to my reports
          </button>
          <button
            v-if="!libraryFile"
            type="button"
            class="secondary"
            data-testid="toggle-edit"
            @click="editing = !editing; editor = null; selectedId = null"
          >
            {{ editing ? 'View' : 'Edit' }}
          </button>
          <button
            v-if="!libraryFile"
            type="button"
            class="primary"
            data-testid="save-board"
            :disabled="!dirty || problems.length > 0"
            @click="saveBoard"
          >
            Save
          </button>
          <button
            type="button"
            class="secondary"
            data-testid="export-board"
            @click="current && exportBoards([current], current.name)"
          >
            Export
          </button>
          <button
            type="button"
            class="secondary"
            data-testid="export-pptx"
            title="Download the board as a PowerPoint deck (every tab, with the board filters)"
            :disabled="running || exporting"
            @click="exportPptx"
          >
            {{ exporting ? 'Preparing…' : 'PowerPoint' }}
          </button>
          <button
            type="button"
            class="secondary"
            data-testid="refresh"
            :disabled="running"
            @click="runDatasets(true)"
          >
            {{ running ? 'Loading…' : 'Refresh' }}
          </button>
        </div>
      </header>

      <!-- ===== REGION · Problems that block Save (module 4) ===== -->
      <ul
        v-if="editing && problems.length"
        class="problems"
        data-testid="board-problems"
      >
        <li
          v-for="p in problems"
          :key="p"
        >
          {{ p }}
        </li>
      </ul>

      <!-- ===== REGION · FILTER BAR: board filters (module 8), chart selection and drill-through chips (module 10) ===== -->
      <div
        class="filter-bar"
        aria-label="Board filters"
      >
        <details
          v-for="(f, i) in draft.filters"
          :key="f.field"
          class="board-filter"
          :data-testid="`filter-${f.field}`"
        >
          <summary>
            {{ f.label }}: <b>{{ f.values.length ? f.values.join(', ') : 'all' }}</b>
          </summary>
          <div class="choices">
            <button
              type="button"
              class="link clear"
              :disabled="f.values.length === 0"
              @click="f.values = []"
            >
              Clear
            </button>
            <label
              v-for="c in choices(f.field, f.bucket)"
              :key="c"
              class="check"
            >
              <input
                type="checkbox"
                :checked="f.values.includes(c)"
                @change="toggleValue(i, c, ($event.target as HTMLInputElement).checked)"
              >
              {{ c }}
            </label>
            <button
              v-if="editing"
              type="button"
              class="link warn"
              @click="draft.filters.splice(i, 1)"
            >
              Remove filter
            </button>
          </div>
        </details>
        <span
          v-if="editing"
          class="row"
        >
          <select
            v-model="newFilterField"
            aria-label="Field to filter the board by"
            data-testid="new-filter-field"
          >
            <option value="">Add a board filter…</option>
            <option
              v-for="f in [...allFields.values()].filter((x) => !draft?.filters.some((y) => y.field === x.id))"
              :key="f.id"
              :value="f.id"
            >{{ f.label }}</option>
          </select>
          <button
            type="button"
            class="secondary"
            data-testid="add-filter"
            :disabled="!newFilterField"
            @click="addFilter"
          >
            Add
          </button>
        </span>
        <span
          v-if="cross"
          class="chip"
          data-testid="cross-filter"
        >
          {{ cross.text }}
          <button
            type="button"
            class="link"
            aria-label="Clear the chart selection"
            @click="cross = null"
          >✕</button>
        </span>
        <span
          v-if="through && tab?.id === through.tab"
          class="chip through"
          data-testid="drill-through"
        >
          Drill-through: {{ through.text }} ({{ through.ids.length }})
          <button
            type="button"
            class="link"
            data-testid="drill-back"
            @click="goBack"
          >← Back</button>
        </span>
      </div>

      <!-- ===== REGION · PowerPoint settings panel, edit mode (module 7) ===== -->
      <DeckSettingsEditor
        v-if="editing && current"
        :board="current"
        @change="setDeck"
      />

      <!-- ===== REGION · TAB BAR (module 5) ===== -->
      <nav
        v-if="!single"
        class="tabs board-tabs"
        role="tablist"
        aria-label="Board tabs"
      >
        <template
          v-for="t in draft.tabs"
          :key="t.id"
        >
          <button
            type="button"
            role="tab"
            :aria-selected="tab?.id === t.id"
            :data-testid="`board-tab-${t.id}`"
            @click="activeTab = t.id; drill = null; related = null; cross = null; through = null"
          >
            {{ t.name }}
          </button>
        </template>
        <button
          v-if="editing"
          type="button"
          class="link"
          data-testid="add-tab"
          @click="addTab"
        >
          + Tab
        </button>
      </nav>

      <!-- ===== REGION · Tab tools, edit mode: rename, remove, add visual (modules 5, 6) ===== -->
      <div
        v-if="editing && tab"
        class="row tab-tools"
      >
        <label>Tab name
          <input
            v-model="tab.name"
            type="text"
            data-testid="tab-name"
          >
        </label>
        <button
          v-if="draft.tabs.length > 1"
          type="button"
          class="link warn"
          @click="removeTab(tab.id)"
        >
          Remove tab
        </button>
        <button
          type="button"
          class="primary"
          data-testid="add-visual"
          @click="addVisual"
        >
          Add visual
        </button>
        <button
          v-if="savedDatasets.length"
          type="button"
          class="link"
          data-testid="add-classic-visual"
          @click="addClassicVisual"
        >
          Classic visual from a dataset
        </button>
      </div>

      <!-- ===== REGION · ADD VISUAL: pick a question (module 6) ===== -->
      <section
        v-if="editing && asking"
        class="panel questions"
        aria-label="What do you want to see?"
        data-testid="questions"
      >
        <header class="row">
          <h3>What do you want to see?</h3>
          <button
            type="button"
            class="link end-link"
            data-testid="questions-cancel"
            @click="asking = false"
          >
            Cancel
          </button>
        </header>
        <p class="small muted">
          Pick a question: the visual appears ready-made. You can change it afterwards with <b>Build</b>.
        </p>
        <div
          v-for="g in questionGroups"
          :key="g.label"
          class="question-group"
        >
          <h4>{{ g.label }}</h4>
          <div class="question-list">
            <button
              v-for="q in g.items"
              :key="q.id"
              type="button"
              class="question"
              :data-testid="`question-${q.id}`"
              @click="addQuestion(q)"
            >
              <b>{{ q.text }}</b>
              <span class="small muted">{{ q.answer }}</span>
            </button>
          </div>
        </div>
        <button
          type="button"
          class="question blank"
          data-testid="question-blank"
          @click="addBlankVisual"
        >
          <b>Something else: build it myself</b>
          <span class="small muted">An empty visual; pick the fields yourself</span>
        </button>
      </section>

      <!-- ===== REGION · Classic visual editor (module 6) ===== -->
      <VisualEditor
        v-if="editor"
        v-model:visual="editor.model"
        :datasets="savedDatasets"
        :fields-of="fieldsOf"
        :problems="editorProblems"
        @done="finishEdit"
        @cancel="editor = null"
      />

      <!-- ===== REGION · VISUAL GRID: the cards of the tab (modules 9, 10, 12) ===== -->
      <div
        v-if="tab"
        class="board-body"
        :class="{ 'with-pane': selectedIndex >= 0 }"
      >
        <div
          class="grid"
          data-testid="board-grid"
        >
          <VisualCard
            v-for="{ v, i } in shown"
            :key="v.id"
            :visual="viewOf(v)"
            :data="computed_.get(v.id)?.data ?? null"
            :error="computed_.get(v.id)?.error ?? ''"
            :hint="computed_.get(v.id)?.hint ?? ''"
            :selected="v.id === selectedId && editing"
            :fields="fieldsFor(v)"
            :context="contextOf(v)"
            :editing="editing"
            :first="i === 0"
            :last="i === tab.visuals.length - 1"
            :filter-labels="filterLabels"
            :drill-label="single ? undefined : tabName(v.drillTo)"
            :pinnable="!single && !editing && !libraryFile && isSaved && !dirty"
            @pin="pin(v)"
            @select="(p: DrillPoint) => select(v, p)"
            @open-row="(r: Row) => openVisualRow(v, r)"
            @edit="editAt(i)"
            @remove="removeAt(i)"
            @move="(s: -1 | 1) => moveVisual(i, s)"
          />
          <p
            v-if="tab.visuals.length === 0"
            class="hint wide"
          >
            {{ editing ? 'This tab is empty. Click “Add visual” and pick a question.' : 'This tab is empty. Click Edit to add visuals.' }}
          </p>
        </div>
        <!-- ===== REGION · Report pane: build the selected report visual (module 6) ===== -->
        <ReportPane
          v-if="selectedIndex >= 0"
          v-model:visual="tab.visuals[selectedIndex]!"
          :tabs="draft.tabs.filter((t) => t.id !== tab!.id)"
          :schema="schema"
          :datasets="savedDatasets"
          :choices="(f: string) => choicesFor(tab!.visuals[selectedIndex] as VisualDef, f)"
          @close="selectedId = null"
        />
      </div>

      <!-- ===== REGION · DRILL-DOWN LIST AND ROW PANEL (module 10) ===== -->
      <section
        v-if="drill && drillTable"
        class="drill panel"
        aria-label="Rows behind the selection"
        data-testid="drill"
      >
        <header class="row">
          <h3>Rows behind: {{ drill.title }} <span class="count">{{ drill.rows.length }}</span></h3>
          <button
            type="button"
            class="link"
            @click="drill = null; related = null"
          >
            Close
          </button>
        </header>
        <p class="small muted">
          Click a row to see its related objects.
        </p>
        <div class="drill-body">
          <div class="scroll">
            <table data-testid="drill-table">
              <thead>
                <tr>
                  <th
                    v-for="c in drillTable.columns"
                    :key="c.id"
                  >
                    {{ c.label }}
                  </th>
                </tr>
              </thead>
              <tbody>
                <tr
                  v-for="(r, i) in drillTable.rows.slice(0, 500)"
                  :key="i"
                  tabindex="0"
                  class="clickable"
                  :class="{ sel: related && drill.rows[i]?.[ROW_ID] === related.id }"
                  data-testid="drill-row"
                  @click="drill.rows[i] && openRow(drill.rows[i])"
                  @keydown.enter="drill.rows[i] && openRow(drill.rows[i])"
                >
                  <td
                    v-for="(val, j) in r"
                    :key="j"
                  >
                    {{ val === null ? '' : String(val) }}
                  </td>
                </tr>
              </tbody>
            </table>
            <p
              v-if="drill.rows.length > 500"
              class="small muted"
            >
              Showing the first 500 of {{ drill.rows.length }} rows.
            </p>
          </div>
          <RelatedPanel
            v-if="related"
            :gateway="gateway"
            :schema="schema"
            :object="related"
            @close="related = null"
          />
        </div>
      </section>
    </section>
  </div>
</template>
