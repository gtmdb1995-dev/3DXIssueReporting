/**
 * A board as a slide deck: pure layout from the board's computed visuals to PPTX slides.
 * The UI computes the visuals (with the board filters) and renders chart pictures; this module
 * only places them, so the same input always gives the same deck.
 *
 * Layout per tab:
 * - an overview slide with the tab's KPI tiles and, below them, its first one or two charts;
 * - every other chart on a slide of its own;
 * - every table or pivot on slides of its own, at most TABLE_ROWS rows per slide;
 * - with deck settings (board.deck): visuals left out, other table paging, and one slide per row
 *   of a table (a fact sheet per agenda item or escalated object) right after that table.
 * A chart without a picture (no canvas) is shown as the table of its numbers.
 */
import type { AttributeValue } from '../api/types';
import { DEFAULT_ROW_SLIDES, DEFAULT_TABLE_ROWS, DEFAULT_TABLE_SLIDES, type BoardFilterDef, type DeckSettings, type Level, type ResultTable, type VisualData, type VisualDef } from '../engine';
import { SLIDE_H, SLIDE_W, type Para, type Shape, type Slide, type TableCell } from './pptx';

export interface ChartPicture {
  readonly png: Uint8Array;
  /** Size in pixels, for the aspect ratio. */
  readonly width: number;
  readonly height: number;
}

export interface DeckVisual {
  readonly def: VisualDef;
  /** Null when the visual could not be computed; `error` then says why. */
  readonly data: VisualData | null;
  readonly error?: string;
  readonly picture?: ChartPicture;
  /** The same chart drawn for a half-width box (the tab overview), so its labels stay readable. */
  readonly smallPicture?: ChartPicture;
}

export interface DeckInput {
  readonly name: string;
  /** YYYY-MM-DD: the date the numbers are from. */
  readonly asOf: string;
  readonly filters: readonly BoardFilterDef[];
  readonly tabs: readonly { readonly name: string; readonly visuals: readonly DeckVisual[] }[];
  readonly deck?: DeckSettings;
}

export const TABLE_ROWS = DEFAULT_TABLE_ROWS;
/** Slides per table at most; the rest is noted (the XLSX export has every row). */
export const MAX_TABLE_SLIDES = DEFAULT_TABLE_SLIDES;
const MAX_CELL = 80;
const MAX_KPI_PER_ROW = 5;
/** KPI rows per overview slide; more KPIs continue on another overview slide. */
const MAX_KPI_ROWS = 3;

const M = 36; // margin
const TOP = 80; // content starts below the title
const BOTTOM = SLIDE_H - 40; // footer starts here
const WIDTH = SLIDE_W - 2 * M;
const MUTED = '666666';
const ACCENT = '257DE0';

const LEVEL_FILL: Record<Level, string> = { warning: 'FFF1CC', critical: 'FDDCDC' };
const LEVEL_ICON: Record<Level, string> = { warning: '⚠', critical: '⛔' };
const STATUS: Record<Level | 'good', { word: string; fill: string; line: string }> = {
  good: { word: '✓ On target', fill: 'E3F6EE', line: '00B894' },
  warning: { word: '⚠ Warning', fill: 'FFF1CC', line: 'F2A600' },
  critical: { word: '⛔ Critical', fill: 'FDDCDC', line: 'EC4647' },
};

export function formatCell(v: AttributeValue | undefined): string {
  if (v === null || v === undefined) return '';
  if (typeof v === 'number') return Number.isFinite(v) ? v.toLocaleString(undefined, { maximumFractionDigits: 2 }) : '';
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  const s = String(v);
  return s.length > MAX_CELL ? `${s.slice(0, MAX_CELL - 1)}…` : s;
}

const text = (x: number, y: number, w: number, h: number, paras: Para[], extra: Partial<Extract<Shape, { kind: 'text' }>> = {}): Shape => ({
  kind: 'text',
  x,
  y,
  w,
  h,
  paras,
  ...extra,
});

function frame(title: string, subtitle: string, footer: string, page: number, body: Shape[]): Slide {
  return {
    shapes: [
      text(M, 20, WIDTH, 36, [{ text: title, size: 24, bold: true }]),
      ...(subtitle ? [text(M, 54, WIDTH, 22, [{ text: subtitle, size: 12, color: MUTED }])] : []),
      ...body,
      text(M, BOTTOM + 8, WIDTH - 60, 22, [{ text: footer, size: 9, color: MUTED }]),
      text(SLIDE_W - M - 60, BOTTOM + 8, 60, 22, [{ text: String(page), size: 9, color: MUTED, align: 'r' }]),
    ],
  };
}

/** The picture fitted in a box, centred, keeping its aspect ratio. */
function fitted(p: ChartPicture, x: number, y: number, w: number, h: number, alt: string): Shape {
  const r = Math.min(w / p.width, h / p.height);
  const pw = p.width * r;
  const ph = p.height * r;
  return { kind: 'image', png: p.png, x: x + (w - pw) / 2, y: y + (h - ph) / 2, w: pw, h: ph, alt };
}

function kpiTile(v: DeckVisual, x: number, y: number, w: number, h: number): Shape {
  const d = v.data;
  if (!d || d.kind !== 'kpi') return text(x, y, w, h, [{ text: v.def.title, size: 12, bold: true }, { text: v.error || 'No data', size: 11, color: MUTED }], { line: 'C4C4C4' });
  const s = d.status ? STATUS[d.status] : undefined;
  return text(
    x,
    y,
    w,
    h,
    [
      { text: v.def.title || d.label, size: 12, color: MUTED },
      { text: formatCell(d.value) || '–', size: 30, bold: true },
      ...(s ? [{ text: s.word, size: 11, bold: true }] : []),
    ],
    { fill: s?.fill ?? 'F7F7F7', line: s?.line ?? 'E0E0E0' },
  );
}

/** Column widths in points that fill `total`, by the length of the text in each column. */
export function columnWidths(header: readonly string[], rows: readonly (readonly string[])[], total: number): number[] {
  const len = header.map((h, j) => Math.min(40, Math.max(4, h.length, ...rows.map((r) => (r[j] ?? '').length))));
  const sum = len.reduce((s, n) => s + n, 0) || 1;
  return len.map((n) => Math.round((total * n) / sum));
}

interface Lines {
  readonly header: string[];
  readonly rows: TableCell[][];
  readonly numeric: boolean[];
}

function linesOf(t: ResultTable, levels?: readonly (readonly (Level | null)[])[]): Lines {
  const numeric = t.columns.map((_, j) => t.rows.length > 0 && t.rows.every((r) => r[j] === null || typeof r[j] === 'number'));
  return {
    header: t.columns.map((c) => c.label),
    numeric,
    rows: t.rows.map((r, i) =>
      t.columns.map((_, j): TableCell => {
        const level = levels?.[i]?.[j] ?? null;
        const value = formatCell(r[j]);
        return {
          text: level ? `${LEVEL_ICON[level]} ${value || 'none'}` : value,
          align: numeric[j] ? 'r' : 'l',
          ...(level ? { fill: LEVEL_FILL[level], bold: level === 'critical' } : {}),
        };
      }),
    ),
  };
}

/**
 * Estimated height of a table row in points. PowerPoint makes a row taller when its text wraps, so
 * paging by row count alone can run past the footer: estimate the lines from the text length, the
 * column width and the font size (an average character is about half the font size wide).
 */
export function rowHeight(cells: readonly string[], widths: readonly number[], size: number, min: number): number {
  const lines = Math.max(
    1,
    ...cells.map((t, j) => {
      const perLine = Math.max(1, Math.floor(((widths[j] ?? 100) - 10) / (size * 0.5)));
      return t.split('\n').reduce((n, part) => n + Math.max(1, Math.ceil(part.length / perLine)), 0);
    }),
  );
  return Math.max(min, Math.ceil(lines * size * 1.2 + 10));
}

/** Rows split into pages that fit `room` points (header included), at most `maxRows` per page. */
function pageRows<T extends readonly TableCell[]>(rows: readonly T[], header: readonly string[], widths: readonly number[], size: number, min: number, room: number, maxRows = Infinity): T[][] {
  const pages: T[][] = [];
  const headerH = rowHeight(header, widths, size, min);
  let page: T[] = [];
  let used = headerH;
  for (const r of rows) {
    const h = rowHeight(r.map((c) => c.text), widths, size, min);
    if (page.length && (page.length >= maxRows || used + h > room)) {
      pages.push(page);
      page = [];
      used = headerH;
    }
    page.push(r);
    used += h;
  }
  if (page.length) pages.push(page);
  return pages;
}

/** Room for a table that starts at TOP + 4 and must end above the footer. */
const TABLE_ROOM = BOTTOM - (TOP + 4) - 6;

interface Planned {
  title: string;
  subtitle: string;
  body: Shape[];
}

function tableSlides(v: DeckVisual, lines: Lines, note: string, perSlide = TABLE_ROWS, maxSlides = MAX_TABLE_SLIDES): Planned[] {
  const title = v.def.title || v.def.id;
  if (!lines.rows.length) return [{ title, subtitle: note, body: [text(M, TOP, WIDTH, 30, [{ text: 'No rows.', size: 14, color: MUTED }])] }];
  const widths = columnWidths(lines.header, lines.rows.map((r) => r.map((c) => c.text)), WIDTH);
  const size = lines.header.length > 8 ? 9 : lines.header.length > 5 ? 10 : 11;
  const pages = pageRows(lines.rows, lines.header, widths, size, 24, TABLE_ROOM, perSlide).slice(0, maxSlides);
  const shownRows = pages.reduce((s, p) => s + p.length, 0);
  const rest = lines.rows.length - shownRows;
  return pages.map((rows, p) => {
    const last = p === pages.length - 1;
    const notes = [note, last && rest > 0 ? `${rest} more rows not shown: use the XLSX export for every row.` : ''].filter(Boolean).join(' · ');
    return {
      title: pages.length > 1 ? `${title} (${p + 1}/${pages.length})` : title,
      subtitle: notes,
      body: [{ kind: 'table', x: M, y: TOP + 4, widths, header: lines.header, rows, size, rowHeight: 24 }],
    };
  });
}

/**
 * One slide per table row: the title columns as the slide title, every other column as a
 * "Field | Value" list. Highlighted values keep their icon and fill.
 */
function rowSlides(v: DeckVisual, d: Extract<VisualData, { kind: 'table' | 'pivot' }>, titleIds: readonly string[] | undefined, max = DEFAULT_ROW_SLIDES): Planned[] {
  const lines = linesOf(d.table, d.kind === 'table' ? d.levels : undefined);
  const ids = d.table.columns.map((c) => c.id);
  const wanted = (titleIds ?? []).map((id) => ids.indexOf(id)).filter((j) => j >= 0);
  const titleCols = wanted.length ? wanted : ids.slice(0, 2).map((_, j) => j);
  const what = v.def.title || v.def.id;
  const shown = lines.rows.slice(0, max);
  const widths = [Math.round(WIDTH * 0.3), WIDTH - Math.round(WIDTH * 0.3)];
  const header = ['Field', 'Value'];
  return shown.flatMap((row, i): Planned[] => {
    const title = titleCols.map((j) => row[j]?.text.replace(/^(⚠|⛔) /, '') ?? '').filter(Boolean).join(' – ') || `${what} ${i + 1}`;
    const facts = row.map((c, j) => ({ label: lines.header[j] ?? '', cell: c, j })).filter((f) => !titleCols.includes(f.j));
    const more = i === shown.length - 1 && lines.rows.length > max ? ` · ${lines.rows.length - max} more not shown` : '';
    const subtitle = `${what} · ${i + 1} of ${shown.length}${more}`;
    if (!facts.length) return [{ title, subtitle, body: [] }];
    const size = facts.length > 12 ? 11 : 13;
    const minH = facts.length > 12 ? 24 : 28;
    const rows = facts.map((f): TableCell[] => [{ text: f.label, bold: true }, { ...f.cell, align: 'l' }]);
    // Many columns or long values: the facts continue on another slide instead of running off this one.
    const pages = pageRows(rows, header, widths, size, minH, TABLE_ROOM);
    return pages.map((part, p) => ({
      title: pages.length > 1 ? `${title} (${p + 1}/${pages.length})` : title,
      subtitle,
      body: [{ kind: 'table', x: M, y: TOP + 4, widths, header, rows: part, size, rowHeight: minH }],
    }));
  });
}

const isChart = (v: DeckVisual) => v.data?.kind === 'chart';

function chartBody(v: DeckVisual, x: number, y: number, w: number, h: number, small = false): Shape[] {
  const d = v.data;
  const picture = (small && v.smallPicture) || v.picture;
  if (d && d.kind === 'chart' && picture) return [fitted(picture, x, y, w, h, v.def.title || 'Chart')];
  if (d) {
    // No picture: the numbers behind the chart, as a small table.
    const lines = linesOf(d.table);
    const rows = lines.rows.slice(0, Math.max(1, Math.floor(h / 22) - 1));
    return [{ kind: 'table', x, y, widths: columnWidths(lines.header, rows.map((r) => r.map((c) => c.text)), w), header: lines.header, rows, size: 10, rowHeight: 22 }];
  }
  return [text(x, y, w, 30, [{ text: v.error || 'No data', size: 12, color: MUTED }])];
}

/** Filters that are set, as one line: "Severity: High, Critical · State: In Work". */
export function filterLine(filters: readonly BoardFilterDef[]): string {
  return filters
    .filter((f) => f.values.length)
    .map((f) => `${f.label}: ${f.values.join(', ')}`)
    .join(' · ');
}

export function boardSlides(input: DeckInput): Slide[] {
  const filters = filterLine(input.filters);
  const footer = `${input.name} · data as of ${input.asOf}${filters ? ` · ${filters}` : ''}`;
  const planned: Planned[] = [];
  const deck = input.deck ?? {};
  const skip = new Set(deck.skip ?? []);
  const rowSettings = new Map((deck.rowSlides ?? []).map((r) => [r.visual, r]));

  for (const tab_ of input.tabs) {
    const tab = { ...tab_, visuals: tab_.visuals.filter((v) => !skip.has(v.def.id)) };
    const kpis = tab.visuals.filter((v) => v.def.kind === 'kpi');
    const charts = tab.visuals.filter((v) => v.def.kind !== 'kpi' && isChart(v));
    const overviewCharts = kpis.length ? charts.slice(0, Math.min(2, charts.length)) : [];

    if (kpis.length) {
      const perRow = Math.min(MAX_KPI_PER_ROW, kpis.length);
      const perSlide = perRow * MAX_KPI_ROWS;
      const gap = 12;
      const tileW = (WIDTH - gap * (perRow - 1)) / perRow;
      const tileH = 96;
      const parts: DeckVisual[][] = [];
      for (let i = 0; i < kpis.length; i += perSlide) parts.push(kpis.slice(i, i + perSlide));
      const bodies = parts.map((part) =>
        part.map((k, i) => kpiTile(k, M + (i % perRow) * (tileW + gap), TOP + Math.floor(i / perRow) * (tileH + gap), tileW, tileH)),
      );
      // The charts go below the tiles of the first overview slide, when there is room.
      const body = bodies[0] ?? [];
      const top = TOP + Math.ceil((parts[0]?.length ?? 0) / perRow) * (tileH + gap) + 4;
      const room = BOTTOM - top;
      if (overviewCharts.length && room >= 150) {
        const cw = (WIDTH - gap * (overviewCharts.length - 1)) / overviewCharts.length;
        overviewCharts.forEach((c, i) => {
          const x = M + i * (cw + gap);
          body.push(text(x, top, cw, 22, [{ text: c.def.title, size: 12, bold: true }]));
          body.push(...chartBody(c, x, top + 24, cw, room - 28, true));
        });
      } else overviewCharts.length = 0;
      bodies.forEach((b, i) => planned.push({ title: bodies.length > 1 ? `${tab.name} (${i + 1}/${bodies.length})` : tab.name, subtitle: '', body: b }));
    }

    for (const v of tab.visuals) {
      if (v.def.kind === 'kpi' || overviewCharts.includes(v)) continue;
      const d = v.data;
      if (d && (d.kind === 'table' || d.kind === 'pivot')) {
        const note = d.truncated ? `First ${d.table.rows.length} rows (the visual's limit)` : '';
        planned.push(...tableSlides(v, linesOf(d.table, d.kind === 'table' ? d.levels : undefined), note, deck.tableRows, deck.maxTableSlides));
        const r = rowSettings.get(v.def.id);
        if (r && d.kind === 'table') planned.push(...rowSlides(v, d, r.title, r.max));
      } else {
        planned.push({ title: v.def.title || v.def.id, subtitle: tab.name, body: chartBody(v, M, TOP, WIDTH, BOTTOM - TOP - 8) });
      }
    }
  }

  const cover: Slide = {
    shapes: [
      { kind: 'text', x: 0, y: 0, w: SLIDE_W, h: 8, paras: [], fill: ACCENT },
      text(60, 170, SLIDE_W - 120, 70, [{ text: input.name, size: 40, bold: true }]),
      text(60, 245, SLIDE_W - 120, 30, [{ text: `Data as of ${input.asOf}`, size: 18, color: MUTED }]),
      ...(filters ? [text(60, 280, SLIDE_W - 120, 50, [{ text: `Filters: ${filters}`, size: 14, color: MUTED }])] : []),
      text(60, 440, SLIDE_W - 120, 40, [{ text: 'Snapshot exported from Insight Widget (read-only). Open the board for the current numbers.', size: 11, color: MUTED }]),
    ],
  };
  return [cover, ...planned.map((p, i) => frame(p.title, p.subtitle, footer, i + 2, p.body))];
}
