/**
 * Boards as plain versioned JSON files (schemaVersion 1). A board file carries copies of the
 * datasets its visuals use, so one file is enough to share a board. Imported files are checked
 * field by field and never executed.
 */
import {
  BUCKETS,
  datasetsOf,
  MAX_FILTERS,
  MAX_TABS,
  MAX_REPORT_FIELDS,
  MAX_REPORT_FILTERS,
  MAX_VISUALS_PER_TAB,
  MEASURE_OPS,
  LEVELS,
  MAX_HIGHLIGHTS,
  REPORT_FILTER_OPS,
  VISUAL_KINDS,
  BURNDOWN_BUCKETS,
  type BurndownSpec,
  VISUAL_SIZES,
  type BoardDef,
  type BoardFilterDef,
  type DeckSettings,
  type RowSlides,
  type BoardTab,
  type DatasetDef,
  type Highlight,
  type KpiTarget,
  type ReportFilter,
  type ReportSpec,
  type VisualDef,
} from '../engine';
import {
  arr,
  DatasetFileError,
  fail,
  groupField,
  isObj,
  oneOf,
  parseDataset,
  parseMeasure,
  safeStorage,
  str,
  type Obj,
} from './datasets';

// ==============================================================================================
// BOARD FILES: reading, writing and storing boards as versioned JSON.
// This file is organised in modules; each starts with a MODULE banner that says what it does.
//
//    1. PARSING A BOARD
//    2. BOARD FILES: EXPORT AND IMPORT
//    3. BROWSER STORAGE
// ==============================================================================================

// ==============================================================================================
// MODULE 1 · PARSING A BOARD
// Field-by-field checks of a board: filters, report wells, visuals, KPI targets, burn down,
// highlights, board filters and PowerPoint settings. Anything unexpected is refused with where
// it is; nothing is executed.
// ==============================================================================================
export const BOARD_FILE_KIND = 'insight-widget/boards';
export const BOARDS_STORAGE_KEY = 'insight-widget.boards.v1';
const MAX_BOARDS = 100;

const names = (raw: Obj, key: string, at: string, max: number): string[] => {
  const list = arr(raw, key, at);
  if (list.length > max) fail(at, `at most ${max} ${key}`);
  return list.map((x) => (typeof x === 'string' ? x : fail(at, `${key} must be text`)));
};

function parseFilterRule(f: unknown, at: string): ReportFilter {
  if (!isObj(f)) return fail(at, 'invalid filter');
  const value = str(f, 'value', at, true);
  return {
    field: str(f, 'field', at) as string,
    op: oneOf(f.op, REPORT_FILTER_OPS, at, 'op'),
    ...(f.values === undefined ? {} : { values: names(f, 'values', at, 1000) }),
    ...(value === undefined ? {} : { value }),
  };
}

const num = (raw: Obj, key: string, at: string): number | undefined => {
  const v = raw[key];
  if (v === undefined) return undefined;
  return typeof v === 'number' && Number.isFinite(v) ? v : fail(at, `"${key}" must be a number`);
};

function parseTarget(raw: unknown, at: string): KpiTarget {
  if (!isObj(raw)) return fail(at, 'invalid target');
  const warning = num(raw, 'warning', at);
  const critical = num(raw, 'critical', at);
  return {
    better: oneOf(raw.better, ['higher', 'lower'] as const, at, 'better'),
    ...(warning === undefined ? {} : { warning }),
    ...(critical === undefined ? {} : { critical }),
  };
}

function parseHighlights(raw: Obj, at: string): Highlight[] {
  const list = arr(raw, 'highlights', at);
  if (list.length > MAX_HIGHLIGHTS) fail(at, `at most ${MAX_HIGHLIGHTS} highlights`);
  return list.map((h) => ({ ...parseFilterRule(h, at), level: oneOf((h as Obj).level, LEVELS, at, 'level') }));
}

/** The wells of a report visual. Field names are checked against the schema when the board is shown. */
function parseReport(raw: unknown, at: string): ReportSpec {
  if (!isObj(raw)) return fail(at, 'invalid report');
  const concept = str(raw, 'concept', at, true);
  const values = arr(raw, 'values', at);
  const filters = arr(raw, 'filters', at);
  if (values.length > MAX_REPORT_FIELDS) fail(at, `at most ${MAX_REPORT_FIELDS} values`);
  if (filters.length > MAX_REPORT_FILTERS) fail(at, `at most ${MAX_REPORT_FILTERS} filters`);
  const axis = arr(raw, 'axis', at);
  if (axis.length > MAX_REPORT_FIELDS) fail(at, `at most ${MAX_REPORT_FIELDS} axis fields`);
  return {
    ...(concept === undefined ? {} : { concept }),
    axis: axis.map((g) => groupField(g, at)),
    values: values.map((v) => {
      if (!isObj(v)) return fail(at, 'invalid value');
      const field = str(v, 'field', at, true);
      const label = str(v, 'label', at, true);
      return {
        id: str(v, 'id', at) as string,
        op: oneOf(v.op, MEASURE_OPS, at, 'op'),
        ...(field === undefined ? {} : { field }),
        ...(label === undefined ? {} : { label }),
      };
    }),
    ...(raw.legend === undefined ? {} : { legend: groupField(raw.legend, at) }),
    filters: filters.map((f) => parseFilterRule(f, at)),
    columns: names(raw, 'columns', at, MAX_REPORT_FIELDS),
  };
}

function parseVisual(raw: unknown, at: string): VisualDef {
  if (!isObj(raw)) return fail(at, 'invalid visual');
  const title = str(raw, 'title', at) as string;
  const where = `${at}, visual "${title}"`;
  const whereF = str(raw, 'where', where, true);
  let sort: VisualDef['sort'];
  if (raw.sort !== undefined) {
    if (!isObj(raw.sort)) return fail(where, 'invalid sort');
    sort = { field: str(raw.sort, 'field', where) as string, direction: oneOf(raw.sort.direction, ['asc', 'desc'] as const, where, 'direction') };
  }
  const limit = raw.limit;
  if (limit !== undefined && (typeof limit !== 'number' || !Number.isInteger(limit))) fail(where, '"limit" must be a whole number');
  return {
    id: str(raw, 'id', where) as string,
    title,
    kind: oneOf(raw.kind, VISUAL_KINDS, where, 'kind'),
    dataset: str(raw, 'dataset', where) as string,
    groupBy: arr(raw, 'groupBy', where).map((g) => groupField(g, where)),
    measures: arr(raw, 'measures', where).map((m) => parseMeasure(m, where)),
    ...(raw.pivot === undefined ? {} : { pivot: groupField(raw.pivot, where) }),
    columns: arr(raw, 'columns', where).map((c) => (typeof c === 'string' ? c : fail(where, 'columns must be names'))),
    ...(whereF === undefined ? {} : { where: whereF }),
    ...(sort ? { sort } : {}),
    ...(limit === undefined ? {} : { limit: limit as number }),
    size: oneOf(raw.size ?? 'm', VISUAL_SIZES, where, 'size'),
    ...(raw.report === undefined ? {} : { report: parseReport(raw.report, where) }),
    ...optional(raw, where),
  };
}

function parseBurndown(raw: unknown, at: string): BurndownSpec {
  if (!isObj(raw)) return fail(at, 'invalid burn down');
  const from = str(raw, 'from', at, true);
  return {
    start: str(raw, 'start', at) as string,
    end: str(raw, 'end', at) as string,
    ...(raw.bucket === undefined ? {} : { bucket: oneOf(raw.bucket, BURNDOWN_BUCKETS, at, 'bucket') }),
    ...(from === undefined ? {} : { from }),
  };
}

/** M8 settings: drill-through, Top N, KPI target, table highlights; burn down dates. */
function optional(raw: Obj, where: string): Pick<VisualDef, 'drillTo' | 'top' | 'target' | 'highlights' | 'burndown'> {
  const drillTo = str(raw, 'drillTo', where, true);
  const top = num(raw, 'top', where);
  if (top !== undefined && !Number.isInteger(top)) fail(where, '"top" must be a whole number');
  return {
    ...(drillTo === undefined ? {} : { drillTo }),
    ...(top === undefined ? {} : { top }),
    ...(raw.target === undefined ? {} : { target: parseTarget(raw.target, where) }),
    ...(raw.highlights === undefined ? {} : { highlights: parseHighlights(raw, where) }),
    ...(raw.burndown === undefined ? {} : { burndown: parseBurndown(raw.burndown, where) }),
  };
}

function parseFilter(raw: unknown, at: string): BoardFilterDef {
  if (!isObj(raw)) return fail(at, 'invalid board filter');
  const values = arr(raw, 'values', at).map((v) => (typeof v === 'string' ? v : fail(at, 'filter values must be text')));
  return {
    field: str(raw, 'field', at) as string,
    label: str(raw, 'label', at) as string,
    ...(raw.bucket === undefined ? {} : { bucket: oneOf(raw.bucket, BUCKETS, at, 'bucket') }),
    values,
  };
}

function parseDeck(raw: unknown, at: string): DeckSettings {
  const where = `${at}, PowerPoint settings`;
  if (!isObj(raw)) return fail(where, 'must be an object');
  const whole = (key: string) => {
    const n = num(raw, key, where);
    if (n !== undefined && !Number.isInteger(n)) fail(where, `"${key}" must be a whole number`);
    return n;
  };
  const tableRows = whole('tableRows');
  const maxTableSlides = whole('maxTableSlides');
  return {
    ...(raw.skip === undefined ? {} : { skip: names(raw, 'skip', where, MAX_TABS * MAX_VISUALS_PER_TAB) }),
    ...(tableRows === undefined ? {} : { tableRows }),
    ...(maxTableSlides === undefined ? {} : { maxTableSlides }),
    ...(raw.rowSlides === undefined
      ? {}
      : {
          rowSlides: arr(raw, 'rowSlides', where).map((r): RowSlides => {
            if (!isObj(r)) return fail(where, 'invalid "one slide per row" setting');
            const max = num(r, 'max', where);
            if (max !== undefined && !Number.isInteger(max)) fail(where, '"max" must be a whole number');
            return {
              visual: str(r, 'visual', where) as string,
              ...(r.title === undefined ? {} : { title: names(r, 'title', where, 5) }),
              ...(max === undefined ? {} : { max }),
            };
          }),
        }),
  };
}

/** Checks the shape of one board (the engine checks it against the datasets when it is shown). */
export function parseBoard(raw: unknown, where = 'board'): BoardDef {
  if (!isObj(raw)) return fail(where, 'must be an object');
  if (raw.schemaVersion !== 1) fail(where, `unsupported schemaVersion ${String(raw.schemaVersion)} (expected 1)`);
  const name = str(raw, 'name', where) as string;
  const at = `board "${name}"`;
  const tabs = arr(raw, 'tabs', at);
  const filters = arr(raw, 'filters', at);
  if (tabs.length > MAX_TABS) fail(at, `at most ${MAX_TABS} tabs`);
  if (filters.length > MAX_FILTERS) fail(at, `at most ${MAX_FILTERS} filters`);
  return {
    schemaVersion: 1,
    id: str(raw, 'id', at) as string,
    name,
    filters: filters.map((f) => parseFilter(f, at)),
    tabs: tabs.map((t): BoardTab => {
      if (!isObj(t)) return fail(at, 'invalid tab');
      const tabName = str(t, 'name', at) as string;
      const visuals = arr(t, 'visuals', at);
      if (visuals.length > MAX_VISUALS_PER_TAB) fail(at, `tab "${tabName}": at most ${MAX_VISUALS_PER_TAB} visuals`);
      return { id: str(t, 'id', at) as string, name: tabName, visuals: visuals.map((v) => parseVisual(v, `${at}, tab "${tabName}"`)) };
    }),
    ...(raw.deck === undefined ? {} : { deck: parseDeck(raw.deck, at) }),
  };
}

// ==============================================================================================
// MODULE 2 · BOARD FILES: EXPORT AND IMPORT
// A file with boards and copies of their datasets, reading one back, and merging an import into
// the saved boards (a dataset with a taken name gets a new one).
// ==============================================================================================
export interface BoardsFile {
  readonly boards: BoardDef[];
  readonly datasets: DatasetDef[];
}

/** One file with the boards and every dataset they use. */
export function serializeBoards(boards: readonly BoardDef[], datasets: readonly DatasetDef[]): string {
  const used = new Set(boards.flatMap(datasetsOf));
  return JSON.stringify(
    { schemaVersion: 1, kind: BOARD_FILE_KIND, boards, datasets: datasets.filter((d) => used.has(d.id)) },
    null,
    2,
  );
}

export function parseBoardsFile(text: string): BoardsFile {
  if (text.length > 5_000_000) throw new DatasetFileError('File is too large');
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new DatasetFileError('File is not valid JSON');
  }
  if (!isObj(raw) || raw.kind !== BOARD_FILE_KIND) throw new DatasetFileError('This is not an Insight Widget boards file');
  if (raw.schemaVersion !== 1) throw new DatasetFileError(`Unsupported file version ${String(raw.schemaVersion)}`);
  const list = (k: string, max: number): unknown[] => {
    const v = (raw as Obj)[k] ?? [];
    if (!Array.isArray(v) || v.length > max) throw new DatasetFileError(`"${k}" must be a list`);
    return v;
  };
  return {
    boards: list('boards', MAX_BOARDS).map((b, i) => parseBoard(b, `board ${i + 1}`)),
    datasets: list('datasets', 200).map((d, i) => parseDataset(d, `dataset ${i + 1}`)),
  };
}

export interface ImportResult {
  readonly boards: BoardDef[];
  readonly datasets: DatasetDef[];
  /** Imported boards and datasets, by id after import. */
  readonly importedBoards: readonly string[];
  readonly addedDatasets: readonly string[];
  /** Incoming datasets whose id was taken by a different dataset: old id → new id. */
  readonly renamedDatasets: ReadonlyMap<string, string>;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Merges an imported file into the saved boards and datasets. A board replaces a saved board with
 * the same id. An incoming dataset that is identical to a saved one is reused; one whose id is
 * taken by a different dataset is added under a new id, and the imported boards point to it.
 * Saved datasets are never changed.
 */
export function mergeImport(saved: { boards: readonly BoardDef[]; datasets: readonly DatasetDef[] }, incoming: BoardsFile): ImportResult {
  const datasets = [...saved.datasets];
  const renamed = new Map<string, string>();
  const added: string[] = [];
  const taken = new Set(datasets.map((d) => d.id));
  for (const d of incoming.datasets) {
    const existing = datasets.find((x) => x.id === d.id);
    if (existing && same(existing, d)) continue;
    let id = d.id;
    if (existing) {
      let n = 2;
      while (taken.has(`${d.id}_${n}`)) n++;
      id = `${d.id}_${n}`;
      renamed.set(d.id, id);
    }
    taken.add(id);
    datasets.push({ ...d, id });
    added.push(id);
  }
  const boards = [...saved.boards];
  const imported: string[] = [];
  for (const b of incoming.boards) {
    const fixed: BoardDef = renamed.size
      ? { ...b, tabs: b.tabs.map((t) => ({ ...t, visuals: t.visuals.map((v) => ({ ...v, dataset: renamed.get(v.dataset) ?? v.dataset })) })) }
      : b;
    const i = boards.findIndex((x) => x.id === b.id);
    if (i >= 0) boards.splice(i, 1, fixed);
    else boards.push(fixed);
    imported.push(b.id);
  }
  return { boards, datasets, importedBoards: imported, addedDatasets: added, renamedDatasets: renamed };
}

// ==============================================================================================
// MODULE 3 · BROWSER STORAGE
// Loading and saving the user's boards and the pinned view in the browser's own storage.
// ==============================================================================================
export function loadSavedBoards(storage: Pick<Storage, 'getItem'> | undefined = safeStorage()): BoardDef[] {
  try {
    const text = storage?.getItem(BOARDS_STORAGE_KEY);
    return text ? parseBoardsFile(text).boards : [];
  } catch {
    return [];
  }
}

/** Single-visual mode: the one visual this widget shows (kept with the boards, in the same setting). */
export interface PinnedView {
  readonly board: string;
  readonly visual: string;
}

export function loadPinnedView(storage: Pick<Storage, 'getItem'> | undefined = safeStorage()): PinnedView | null {
  try {
    const raw: unknown = JSON.parse(storage?.getItem(BOARDS_STORAGE_KEY) ?? 'null');
    const view = isObj(raw) ? raw.view : undefined;
    return isObj(view) && typeof view.board === 'string' && typeof view.visual === 'string' ? { board: view.board, visual: view.visual } : null;
  } catch {
    return null;
  }
}

export function saveBoards(boards: readonly BoardDef[], storage: Pick<Storage, 'setItem'> | undefined = safeStorage(), view: PinnedView | null = null): boolean {
  try {
    storage?.setItem(BOARDS_STORAGE_KEY, JSON.stringify({ schemaVersion: 1, kind: BOARD_FILE_KIND, boards, datasets: [], ...(view ? { view } : {}) }));
    return storage !== undefined;
  } catch {
    return false;
  }
}
