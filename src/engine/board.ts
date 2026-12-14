/** Boards: tabs of visuals, plus board filters. Plain versioned JSON (schemaVersion 1). */
import { ID_RE, type Bucket, type FieldInfo } from './dataset';
import { describeVisual, type VisualDef } from './visual';

export interface BoardFilterDef {
  /** Field id; applies to every visual whose dataset has a field with this id. */
  readonly field: string;
  readonly label: string;
  readonly bucket?: Bucket;
  /** Selected values, kept when the board is saved. Empty = no filtering. */
  readonly values: readonly string[];
}

export interface BoardTab {
  readonly id: string;
  readonly name: string;
  readonly visuals: readonly VisualDef[];
}

/** One slide per row of a table visual: an agenda item or an escalated object as a fact sheet. */
export interface RowSlides {
  /** Id of a table visual on the board. */
  readonly visual: string;
  /** Column ids that make the slide title (default: the first two columns). */
  readonly title?: readonly string[];
  /** At most this many row slides (default DEFAULT_ROW_SLIDES). */
  readonly max?: number;
}

/** How the board is exported to PowerPoint. Everything is optional; no settings = every visual. */
export interface DeckSettings {
  /** Visual ids left out of the deck (they stay on the board). */
  readonly skip?: readonly string[];
  /** Rows per table slide and table slides at most (defaults DEFAULT_TABLE_ROWS, DEFAULT_TABLE_SLIDES). */
  readonly tableRows?: number;
  readonly maxTableSlides?: number;
  readonly rowSlides?: readonly RowSlides[];
}

export interface BoardDef {
  readonly schemaVersion: 1;
  readonly id: string;
  readonly name: string;
  readonly filters: readonly BoardFilterDef[];
  readonly tabs: readonly BoardTab[];
  readonly deck?: DeckSettings;
}

export const DEFAULT_TABLE_ROWS = 14;
export const TABLE_ROWS_RANGE = [5, 20] as const;
export const DEFAULT_TABLE_SLIDES = 10;
export const TABLE_SLIDES_RANGE = [1, 30] as const;
export const DEFAULT_ROW_SLIDES = 30;
export const ROW_SLIDES_RANGE = [1, 100] as const;

export const MAX_TABS = 20;
export const MAX_VISUALS_PER_TAB = 40;
export const MAX_FILTERS = 10;

export function emptyBoard(id: string, name = 'New board'): BoardDef {
  return { schemaVersion: 1, id, name, filters: [], tabs: [{ id: 'tab1', name: 'Overview', visuals: [] }] };
}

/** Saved datasets a board uses, in first-use order (report visuals on an object type use none). */
export function datasetsOf(board: BoardDef): string[] {
  return [...new Set(board.tabs.flatMap((t) => t.visuals.map((v) => v.dataset)))].filter((id) => id !== '');
}

/** A free id with the given prefix, e.g. "v3". */
export function nextId(prefix: string, taken: Iterable<string>): string {
  const used = new Set(taken);
  let n = 1;
  while (used.has(`${prefix}${n}`)) n++;
  return `${prefix}${n}`;
}

export function allVisualIds(board: BoardDef): string[] {
  return board.tabs.flatMap((t) => t.visuals.map((v) => v.id));
}

/**
 * Checks a board. `fieldsOf` returns the fields of a dataset id (undefined when the dataset is
 * missing). Returns readable problems; empty means the board can be shown.
 */
export function describeBoard(board: BoardDef, fieldsOf: (datasetId: string) => readonly FieldInfo[] | undefined): string[] {
  const errors: string[] = [];
  if (!board.name.trim()) errors.push('Give the board a name');
  if (board.tabs.length === 0) errors.push('A board needs at least one tab');
  if (board.tabs.length > MAX_TABS) errors.push(`At most ${MAX_TABS} tabs`);
  if (board.filters.length > MAX_FILTERS) errors.push(`At most ${MAX_FILTERS} board filters`);
  const tabIds = new Set<string>();
  const visualIds = new Set<string>();
  for (const t of board.tabs) {
    if (!ID_RE.test(t.id) || tabIds.has(t.id)) errors.push(`Tab "${t.name}": invalid or repeated id`);
    tabIds.add(t.id);
    if (t.visuals.length > MAX_VISUALS_PER_TAB) errors.push(`Tab "${t.name}": at most ${MAX_VISUALS_PER_TAB} visuals`);
    for (const v of t.visuals) {
      if (visualIds.has(v.id)) errors.push(`Visual "${v.title}": id "${v.id}" is used twice`);
      visualIds.add(v.id);
      if (v.drillTo !== undefined && (v.drillTo === t.id || !board.tabs.some((x) => x.id === v.drillTo))) {
        errors.push(`Tab "${t.name}", "${v.title || v.id}": drills through to a tab that does not exist`);
      }
      // A report visual may be unfinished when saved, as in Power BI; its card says what is missing.
      if (v.report) continue;
      errors.push(...describeVisual(v, fieldsOf(v.dataset)).map((e) => `Tab "${t.name}", ${e}`));
    }
  }
  errors.push(...describeDeck(board));
  const filterFields = new Set<string>();
  for (const f of board.filters) {
    if (filterFields.has(f.field)) errors.push(`Board filter "${f.label}" is there twice`);
    filterFields.add(f.field);
  }
  return errors;
}

const inRange = (n: number | undefined, [lo, hi]: readonly [number, number]) => n === undefined || (Number.isInteger(n) && n >= lo && n <= hi);

/** Checks the PowerPoint settings against the board's visuals. */
export function describeDeck(board: BoardDef): string[] {
  const d = board.deck;
  if (!d) return [];
  const errors: string[] = [];
  const visuals = new Map(board.tabs.flatMap((t) => t.visuals.map((v) => [v.id, v] as const)));
  for (const id of d.skip ?? []) if (!visuals.has(id)) errors.push(`PowerPoint: left-out visual "${id}" does not exist`);
  if (!inRange(d.tableRows, TABLE_ROWS_RANGE)) errors.push(`PowerPoint: rows per table slide must be ${TABLE_ROWS_RANGE[0]} to ${TABLE_ROWS_RANGE[1]}`);
  if (!inRange(d.maxTableSlides, TABLE_SLIDES_RANGE)) errors.push(`PowerPoint: slides per table must be ${TABLE_SLIDES_RANGE[0]} to ${TABLE_SLIDES_RANGE[1]}`);
  const seen = new Set<string>();
  for (const r of d.rowSlides ?? []) {
    const v = visuals.get(r.visual);
    if (!v) errors.push(`PowerPoint: one slide per row: visual "${r.visual}" does not exist`);
    else if (v.kind !== 'table') errors.push(`PowerPoint: one slide per row works on tables only ("${v.title || v.id}")`);
    if (seen.has(r.visual)) errors.push(`PowerPoint: one slide per row is set twice for "${r.visual}"`);
    seen.add(r.visual);
    if (!inRange(r.max, ROW_SLIDES_RANGE)) errors.push(`PowerPoint: row slides must be ${ROW_SLIDES_RANGE[0]} to ${ROW_SLIDES_RANGE[1]}`);
  }
  return errors;
}
