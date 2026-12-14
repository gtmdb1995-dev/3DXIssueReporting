/**
 * PowerPoint settings of a board (board.deck): which visuals go into the deck, table paging, and
 * one slide per row of a table. Pure functions only: the checks, and the edits the settings panel
 * and the board editor make, so both follow one set of rules.
 */
import type { VisualDef } from './visual';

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

export const DEFAULT_TABLE_ROWS = 14;
export const TABLE_ROWS_RANGE = [5, 20] as const;
export const DEFAULT_TABLE_SLIDES = 10;
export const TABLE_SLIDES_RANGE = [1, 30] as const;
export const DEFAULT_ROW_SLIDES = 30;
export const ROW_SLIDES_RANGE = [1, 100] as const;

/** What the deck rules need to know about a visual. */
export type DeckVisualInfo = Pick<VisualDef, 'id' | 'kind' | 'title'>;

const inRange = (n: number | undefined, [lo, hi]: readonly [number, number]) => n === undefined || (Number.isInteger(n) && n >= lo && n <= hi);
const isSet = (n: number | undefined): n is number => n !== undefined && !Number.isNaN(n);

/** Checks the settings against the board's visuals. Returns readable problems; empty = fine. */
export function deckProblems(d: DeckSettings | undefined, visualList: readonly DeckVisualInfo[]): string[] {
  if (!d) return [];
  const errors: string[] = [];
  const visuals = new Map(visualList.map((v) => [v.id, v] as const));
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

/** The settings without empty parts, or undefined when everything is the default. */
export function tidyDeck(d: DeckSettings | undefined): DeckSettings | undefined {
  if (!d) return undefined;
  const tidy: DeckSettings = {
    ...(d.skip?.length ? { skip: d.skip } : {}),
    ...(isSet(d.tableRows) ? { tableRows: d.tableRows } : {}),
    ...(isSet(d.maxTableSlides) ? { maxTableSlides: d.maxTableSlides } : {}),
    ...(d.rowSlides?.length ? { rowSlides: d.rowSlides } : {}),
  };
  return Object.keys(tidy).length ? tidy : undefined;
}

/**
 * Drops settings that no longer fit the board: left-out visuals that are gone, and "one slide per
 * row" of visuals that are gone, left out, or no longer a table. Run after every visual edit, so
 * changing a visual never leaves a board that cannot be saved. Returns the same object when
 * nothing changes.
 */
export function pruneDeck(d: DeckSettings | undefined, visualList: readonly DeckVisualInfo[]): DeckSettings | undefined {
  if (!d) return undefined;
  const kinds = new Map(visualList.map((v) => [v.id, v.kind] as const));
  const skip = (d.skip ?? []).filter((id) => kinds.has(id));
  const rowSlides = (d.rowSlides ?? []).filter((r) => kinds.get(r.visual) === 'table' && !skip.includes(r.visual));
  if (skip.length === (d.skip ?? []).length && rowSlides.length === (d.rowSlides ?? []).length) return d;
  return tidyDeck({ ...d, skip, rowSlides });
}

/** Puts a visual in the deck or leaves it out (leaving it out also ends its row slides). */
export function setIncluded(d: DeckSettings | undefined, id: string, on: boolean): DeckSettings | undefined {
  const skip = (d?.skip ?? []).filter((x) => x !== id);
  const rowSlides = (d?.rowSlides ?? []).filter((r) => on || r.visual !== id);
  return tidyDeck({ ...d, skip: on ? skip : [...skip, id], rowSlides });
}

/** Switches "one slide per row" for a table visual on or off. */
export function setPerRow(d: DeckSettings | undefined, id: string, on: boolean): DeckSettings | undefined {
  const rest = (d?.rowSlides ?? []).filter((r) => r.visual !== id);
  return tidyDeck({ ...d, rowSlides: on ? [...rest, { visual: id }] : rest });
}

/** Sets the row slide limit of a table visual; undefined (or not a number) means the default. */
export function setRowMax(d: DeckSettings | undefined, id: string, max: number | undefined): DeckSettings | undefined {
  return tidyDeck({
    ...d,
    rowSlides: (d?.rowSlides ?? []).map((r): RowSlides => (r.visual === id ? { visual: r.visual, ...(r.title ? { title: r.title } : {}), ...(isSet(max) ? { max } : {}) } : r)),
  });
}

/** Sets rows per table slide or table slides at most; undefined (or not a number) means the default. */
export function setDeckNumber(d: DeckSettings | undefined, key: 'tableRows' | 'maxTableSlides', n: number | undefined): DeckSettings | undefined {
  return tidyDeck({ ...d, [key]: n });
}

/** Text typed in a number box: blank = undefined (the default), anything else as a number. */
export const typedNumber = (raw: string): number | undefined => (raw.trim() === '' ? undefined : Number(raw));
