/**
 * Building blocks of the board deck: layout constants, the slide frame, KPI tiles, chart boxes,
 * table cells with their highlights, and the height of a table row. Pure; no slide planning here.
 */
import type { AttributeValue } from '../api/types';
import type { BoardFilterDef, Level, ResultTable, VisualData, VisualDef } from '../engine';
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

const MAX_CELL = 80;

export const M = 36; // margin
export const TOP = 80; // content starts below the title
export const BOTTOM = SLIDE_H - 40; // footer starts here
export const WIDTH = SLIDE_W - 2 * M;
export const MUTED = '666666';
export const ACCENT = '257DE0';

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

export const text = (x: number, y: number, w: number, h: number, paras: Para[], extra: Partial<Extract<Shape, { kind: 'text' }>> = {}): Shape => ({
  kind: 'text',
  x,
  y,
  w,
  h,
  paras,
  ...extra,
});

export function frame(title: string, subtitle: string, footer: string, page: number, body: Shape[]): Slide {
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
export function fitted(p: ChartPicture, x: number, y: number, w: number, h: number, alt: string): Shape {
  const r = Math.min(w / p.width, h / p.height);
  const pw = p.width * r;
  const ph = p.height * r;
  return { kind: 'image', png: p.png, x: x + (w - pw) / 2, y: y + (h - ph) / 2, w: pw, h: ph, alt };
}

export function kpiTile(v: DeckVisual, x: number, y: number, w: number, h: number): Shape {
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

export interface Lines {
  readonly header: string[];
  readonly rows: TableCell[][];
  readonly numeric: boolean[];
}

export function linesOf(t: ResultTable, levels?: readonly (readonly (Level | null)[])[]): Lines {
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
export function pageRows<T extends readonly TableCell[]>(rows: readonly T[], header: readonly string[], widths: readonly number[], size: number, min: number, room: number, maxRows = Infinity): T[][] {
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
export const TABLE_ROOM = BOTTOM - (TOP + 4) - 6;

/** A slide before it gets its frame (title, footer, page number). */
export interface Planned {
  title: string;
  subtitle: string;
  body: Shape[];
}

export const isChart = (v: DeckVisual) => v.data?.kind === 'chart';

export function chartBody(v: DeckVisual, x: number, y: number, w: number, h: number, small = false): Shape[] {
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
