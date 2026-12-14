/**
 * A board as a slide deck: pure layout from the board's computed visuals to PPTX slides.
 * The UI computes the visuals (with the board filters) and renders chart pictures; this module
 * only places them, so the same input always gives the same deck.
 *
 * Layout per tab:
 * - an overview slide with the tab's KPI tiles and, below them, its first one or two charts
 *   (more than three rows of tiles continue on another overview slide);
 * - every other chart on a slide of its own;
 * - every table or pivot on slides of its own (table-slides.ts), paged by rows and row height;
 * - with deck settings (board.deck): visuals left out, other table paging, and one slide per row
 *   of a table (a fact sheet per agenda item or escalated object) right after that table.
 * A chart without a picture (no canvas) is shown as the table of its numbers.
 *
 * Modules: slide-parts.ts (shapes, cells, sizes) ← table-slides.ts ← board-deck.ts (the plan).
 */
import type { BoardFilterDef, DeckSettings } from '../engine';
import { SLIDE_W, type Shape, type Slide } from './pptx';
import { ACCENT, BOTTOM, chartBody, filterLine, frame, isChart, kpiTile, linesOf, M, MUTED, text, TOP, WIDTH, type DeckVisual, type Planned } from './slide-parts';
import { rowSlides, tableSlides } from './table-slides';

export type { ChartPicture, DeckVisual } from './slide-parts';
export { filterLine } from './slide-parts';

export interface DeckInput {
  readonly name: string;
  /** YYYY-MM-DD: the date the numbers are from. */
  readonly asOf: string;
  readonly filters: readonly BoardFilterDef[];
  readonly tabs: readonly { readonly name: string; readonly visuals: readonly DeckVisual[] }[];
  readonly deck?: DeckSettings;
}

const MAX_KPI_PER_ROW = 5;
/** KPI rows per overview slide; more KPIs continue on another overview slide. */
const MAX_KPI_ROWS = 3;

const GAP = 12;
const TILE_H = 96;

/**
 * The overview slides of a tab: its KPI tiles, at most MAX_KPI_ROWS rows per slide, and below the
 * tiles of the first slide its first one or two charts when they fit. Returns the slides and the
 * charts that were placed (they get no slide of their own).
 */
function overviewSlides(tabName: string, kpis: readonly DeckVisual[], charts: readonly DeckVisual[]): { slides: Planned[]; placed: DeckVisual[] } {
  if (!kpis.length) return { slides: [], placed: [] };
  const perRow = Math.min(MAX_KPI_PER_ROW, kpis.length);
  const perSlide = perRow * MAX_KPI_ROWS;
  const tileW = (WIDTH - GAP * (perRow - 1)) / perRow;
  const parts: DeckVisual[][] = [];
  for (let i = 0; i < kpis.length; i += perSlide) parts.push(kpis.slice(i, i + perSlide));
  const bodies: Shape[][] = parts.map((part) => part.map((k, i) => kpiTile(k, M + (i % perRow) * (tileW + GAP), TOP + Math.floor(i / perRow) * (TILE_H + GAP), tileW, TILE_H)));

  const first = bodies[0] ?? [];
  const top = TOP + Math.ceil((parts[0]?.length ?? 0) / perRow) * (TILE_H + GAP) + 4;
  const room = BOTTOM - top;
  const placed = room >= 150 ? charts.slice(0, 2) : [];
  const cw = (WIDTH - GAP * (placed.length - 1)) / Math.max(1, placed.length);
  placed.forEach((c, i) => {
    const x = M + i * (cw + GAP);
    first.push(text(x, top, cw, 22, [{ text: c.def.title, size: 12, bold: true }]));
    first.push(...chartBody(c, x, top + 24, cw, room - 28, true));
  });
  const slides = bodies.map((body, i) => ({ title: bodies.length > 1 ? `${tabName} (${i + 1}/${bodies.length})` : tabName, subtitle: '', body }));
  return { slides, placed };
}

function coverSlide(input: DeckInput, filters: string): Slide {
  return {
    shapes: [
      { kind: 'text', x: 0, y: 0, w: SLIDE_W, h: 8, paras: [], fill: ACCENT },
      text(60, 170, SLIDE_W - 120, 70, [{ text: input.name, size: 40, bold: true }]),
      text(60, 245, SLIDE_W - 120, 30, [{ text: `Data as of ${input.asOf}`, size: 18, color: MUTED }]),
      ...(filters ? [text(60, 280, SLIDE_W - 120, 50, [{ text: `Filters: ${filters}`, size: 14, color: MUTED }])] : []),
      text(60, 440, SLIDE_W - 120, 40, [{ text: 'Snapshot exported from Insight Widget (read-only). Open the board for the current numbers.', size: 11, color: MUTED }]),
    ],
  };
}

/** The slides of one visual that is not on the overview: table pages (plus row slides), or a chart. */
function visualSlides(v: DeckVisual, tabName: string, deck: DeckSettings): Planned[] {
  const d = v.data;
  if (d && (d.kind === 'table' || d.kind === 'pivot')) {
    const note = d.truncated ? `First ${d.table.rows.length} rows (the visual's limit)` : '';
    const pages = tableSlides(v, linesOf(d.table, d.kind === 'table' ? d.levels : undefined), note, deck.tableRows, deck.maxTableSlides);
    const r = d.kind === 'table' ? deck.rowSlides?.find((x) => x.visual === v.def.id) : undefined;
    return r && d.kind === 'table' ? [...pages, ...rowSlides(v, d, r.title, r.max)] : pages;
  }
  return [{ title: v.def.title || v.def.id, subtitle: tabName, body: chartBody(v, M, TOP, WIDTH, BOTTOM - TOP - 8) }];
}

export function boardSlides(input: DeckInput): Slide[] {
  const filters = filterLine(input.filters);
  const footer = `${input.name} · data as of ${input.asOf}${filters ? ` · ${filters}` : ''}`;
  const deck = input.deck ?? {};
  const skip = new Set(deck.skip ?? []);
  const planned: Planned[] = [];
  for (const tab of input.tabs) {
    const visuals = tab.visuals.filter((v) => !skip.has(v.def.id));
    const kpis = visuals.filter((v) => v.def.kind === 'kpi');
    const charts = visuals.filter((v) => v.def.kind !== 'kpi' && isChart(v));
    const overview = overviewSlides(tab.name, kpis, charts);
    planned.push(...overview.slides);
    for (const v of visuals) if (v.def.kind !== 'kpi' && !overview.placed.includes(v)) planned.push(...visualSlides(v, tab.name, deck));
  }
  return [coverSlide(input, filters), ...planned.map((p, i) => frame(p.title, p.subtitle, footer, i + 2, p.body))];
}
