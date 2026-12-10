/**
 * DEVELOPER NOTE – where a board gets its rows
 *
 * A board shows visuals; each visual needs rows of data. This module answers three questions
 * for the open board, so BoardsView.vue only has to deal with what is on screen:
 *
 *   1. "Where do a visual's rows come from?"  (sourceOf)
 *      - a classic visual points at a saved dataset (Datasets tab);
 *      - a report visual (built by dragging fields into wells) is compiled into its own small
 *        dataset. Two visuals that need the same dataset share one source (same key).
 *
 *   2. "What exactly do we ask the platform?"  (plan)
 *      engine/board-plan.ts works out, for the whole board, the fewest searches: only the
 *      fields that are used, one search per kind of object, visual filters pushed into it.
 *
 *   3. "When do we ask?"  (runDatasets, scheduleRun, refresh)
 *      - only for the visuals of the open tab (or the pinned visual);
 *      - a result is reused until the plan for it changes;
 *      - while editing, we wait 600 ms after the last change before asking;
 *      - Refresh empties the cache and asks again, at most once per MIN_REFRESH_MS.
 *
 * Everything that reaches the platform goes through `gateway` (the read-only gateway, behind
 * the request cache). Nothing here writes.
 */
import { computed, onBeforeUnmount, ref, shallowRef, watch, type ComputedRef, type Ref } from 'vue';
import type { SchemaResponse } from '../../api/types';
import type { LibraryEntry } from '../../config-store/library';
import {
  compileReport,
  DatasetError,
  describeDataset,
  MIN_REFRESH_MS,
  planBoard,
  runDataset,
  type BoardDef,
  type CompiledReport,
  type DatasetDef,
  type DatasetResult,
  type FieldInfo,
  type PlanSource,
  type Reader,
  type VisualDef,
} from '../../engine';
import { clone, type Editable } from '../datasets/editable';
import { savedDatasets } from '../stores';

/** The result (or error) of one source, and the plan it was fetched with. */
export interface Run {
  result?: DatasetResult;
  error?: string;
  /** The plan the result was fetched with: a different plan (other fields, filters) runs again. */
  plan?: string;
}

/** Where a visual's rows come from. `missing` explains why there is no dataset. */
export interface Source {
  key: string;
  def?: DatasetDef;
  missing: string;
}

/** How long to wait after the last edit before asking the platform again. */
const EDIT_PAUSE_MS = 600;

export interface BoardDataInput {
  gateway: Reader & { clear?: () => void };
  schema: () => SchemaResponse;
  today: () => string;
  /** Pinned single-visual mode: only that visual is shown and fetched. */
  single: () => { board: string; visual: string } | null | undefined;
  draft: Ref<Editable<BoardDef> | null>;
  editing: Ref<boolean>;
  activeTab: Ref<string>;
  /** The team report the open board comes from, if any (its datasets come with it). */
  libraryEntry: ComputedRef<LibraryEntry | undefined>;
}

export function useBoardData(input: BoardDataInput) {
  const { draft, editing, activeTab, libraryEntry } = input;

  /** Results per source key. A shallowRef: we replace the Map instead of changing it. */
  const runs = shallowRef(new Map<string, Run>());
  const running = ref(false);

  // ---- 1. where rows come from ----------------------------------------------------------------
  const datasetById = (id: string) => libraryEntry.value?.datasets.find((d) => d.id === id) ?? savedDatasets.value.find((d) => d.id === id);

  /** The fields of a saved dataset: from its last result, else from its definition. */
  function fieldsOf(id: string): readonly FieldInfo[] {
    const run = runs.value.get(id)?.result;
    if (run) return run.fields;
    const def = datasetById(id);
    return def ? describeDataset(def, input.schema()).fields : [];
  }
  const fieldsOrNone = (id: string) => (datasetById(id) ? fieldsOf(id) : undefined);

  /** Report visuals compiled to the dataset they run and the visual they show. */
  const compiledReports = computed(() => {
    const out = new Map<string, CompiledReport>();
    for (const t of draft.value?.tabs ?? []) {
      for (const v of t.visuals as VisualDef[]) if (v.report) out.set(v.id, compileReport(clone(v) as VisualDef, input.schema(), datasetById));
    }
    return out;
  });

  function sourceOf(v: VisualDef): Source {
    if (!v.report) {
      const def = datasetById(v.dataset);
      return { key: v.dataset, missing: `Dataset "${v.dataset}" not found. Import it in the Datasets tab.`, ...(def ? { def } : {}) };
    }
    const c = compiledReports.value.get(v.id);
    const def = c?.dataset;
    // The key is the dataset itself, so two visuals with the same query share one search.
    return def ? { key: `report:${JSON.stringify(def)}`, def, missing: '' } : { key: `report-missing:${v.id}`, missing: c?.problems.join(' · ') ?? 'Not found' };
  }

  /** What the visual shows: for a report visual, its compiled form. */
  const viewOf = (v: VisualDef): VisualDef => (v.report ? (compiledReports.value.get(v.id)?.visual ?? v) : v);
  function fieldsFor(v: VisualDef): readonly FieldInfo[] {
    const s = sourceOf(v);
    const run = runs.value.get(s.key)?.result;
    if (run) return run.fields;
    return s.def ? describeDataset(s.def, input.schema()).fields : [];
  }
  const resultOf = (v: VisualDef) => runs.value.get(sourceOf(v).key)?.result;
  const conceptOf = (v: VisualDef) => sourceOf(v).def?.concept ?? '';
  const allVisuals = computed(() => (draft.value?.tabs ?? []).flatMap((t) => t.visuals as VisualDef[]));
  const tab = computed(() => draft.value?.tabs.find((t) => t.id === activeTab.value) ?? draft.value?.tabs[0]);

  // ---- 2. what is asked: worked out for the whole board ---------------------------------------
  /**
   * Made for every tab at once, so switching tabs reuses the same searches (and the cache).
   * See engine/board-plan.ts for the rules.
   */
  const plan = computed(() => {
    const sources = new Map<string, { key: string; def: DatasetDef; stored: VisualDef[]; views: VisualDef[] }>();
    for (const v of allVisuals.value) {
      const s = sourceOf(v);
      if (!s.def) continue;
      const entry = sources.get(s.key) ?? { key: s.key, def: s.def, stored: [], views: [] };
      entry.stored.push(v);
      entry.views.push(viewOf(v));
      sources.set(s.key, entry);
    }
    return planBoard([...sources.values()] as PlanSource[], input.schema(), (draft.value?.filters ?? []).map((f) => f.field), input.today());
  });
  const planKeyOf = (key: string) => JSON.stringify(plan.value.runs.get(key) ?? {});

  /** The visuals whose data is needed now: those of the open tab (or the pinned one). */
  const neededVisuals = computed(() => {
    const list = (tab.value?.visuals ?? []) as VisualDef[];
    const single = input.single();
    return single ? list.filter((v) => v.id === single.visual) : list;
  });

  // ---- 3. when it is asked ----------------------------------------------------------------------
  // If a run is asked for while one is busy, we remember it and start it when the busy one ends.
  let again = false;
  let againForce = false;

  /** Fetches the sources the open tab needs. `force` ignores earlier results (Refresh). */
  async function runDatasets(force = false) {
    if (!draft.value) return;
    if (running.value) {
      again = true;
      againForce ||= force;
      return;
    }
    running.value = true;
    const sources = new Map<string, Source>();
    for (const v of neededVisuals.value) {
      const s = sourceOf(v);
      if (!sources.has(s.key)) sources.set(s.key, s);
    }
    for (const [key, s] of sources) {
      const planKey = planKeyOf(key);
      const known = runs.value.get(key);
      if (!force && known?.result && known.plan === planKey) continue; // still up to date
      const next = new Map(runs.value);
      if (!s.def) {
        next.set(key, { error: s.missing });
      } else {
        try {
          const options = plan.value.runs.get(key);
          next.set(key, {
            result: await runDataset(input.gateway, input.schema(), s.def, {
              today: input.today(),
              ...(options ? { extraFields: options.extraFields, ...(options.search ? { search: options.search } : {}) } : {}),
            }),
            plan: planKey,
          });
        } catch (err) {
          next.set(key, { error: err instanceof DatasetError ? err.problems.join(' · ') : String(err), plan: planKey });
        }
      }
      runs.value = next;
    }
    // Forget results no visual on the board uses any more (e.g. after changing a visual's fields).
    const inUse = new Set(allVisuals.value.map((v) => sourceOf(v).key));
    if ([...runs.value.keys()].some((k) => !inUse.has(k))) runs.value = new Map([...runs.value].filter(([k]) => inUse.has(k)));
    running.value = false;
    if (again) {
      const f = againForce;
      again = false;
      againForce = false;
      void runDatasets(f);
    }
  }

  /** Runs now, or – while editing – after a short pause, so dragging fields does not search each time. */
  let pending: ReturnType<typeof setTimeout> | undefined;
  function scheduleRun() {
    if (pending) clearTimeout(pending);
    if (!editing.value) {
      void runDatasets();
      return;
    }
    pending = setTimeout(() => {
      pending = undefined;
      void runDatasets();
    }, EDIT_PAUSE_MS);
  }

  // Run again whenever the open tab, or what its visuals need, changes.
  watch(() => [activeTab.value, ...neededVisuals.value.map((v) => `${sourceOf(v).key}|${planKeyOf(sourceOf(v).key)}`)].join('\n'), scheduleRun);

  // ---- Refresh: asks the platform again, at most once per MIN_REFRESH_MS --------------------------
  const lastRefresh = ref(0);
  const nowTick = ref(Date.now());
  const ticker = setInterval(() => (nowTick.value = Date.now()), 1000);
  onBeforeUnmount(() => {
    clearInterval(ticker);
    if (pending) clearTimeout(pending);
  });
  /** Seconds until Refresh may be used again (0: now). */
  const refreshWait = computed(() => Math.max(0, Math.ceil((lastRefresh.value + MIN_REFRESH_MS - nowTick.value) / 1000)));
  function refresh() {
    if (refreshWait.value > 0) return;
    lastRefresh.value = Date.now();
    nowTick.value = lastRefresh.value;
    input.gateway.clear?.(); // empty the request cache, so the platform is really asked again
    void runDatasets(true);
  }

  return {
    runs,
    running,
    tab,
    datasetById,
    fieldsOf,
    fieldsOrNone,
    compiledReports,
    sourceOf,
    viewOf,
    fieldsFor,
    resultOf,
    conceptOf,
    allVisuals,
    plan,
    runDatasets,
    refreshWait,
    refresh,
  };
}
