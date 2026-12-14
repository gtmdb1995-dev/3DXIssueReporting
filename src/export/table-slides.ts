/**
 * Table slides: a table or pivot paged over slides (by row count and by the height of wrapped
 * rows), and one fact-sheet slide per row of a table (continued when the facts do not fit).
 */
import { DEFAULT_ROW_SLIDES, DEFAULT_TABLE_ROWS, DEFAULT_TABLE_SLIDES, type VisualData } from '../engine';
import type { TableCell } from './pptx';
import { columnWidths, linesOf, M, MUTED, pageRows, TABLE_ROOM, text, TOP, WIDTH, type DeckVisual, type Lines, type Planned } from './slide-parts';

export const TABLE_ROWS = DEFAULT_TABLE_ROWS;
/** Slides per table at most; the rest is noted (the XLSX export has every row). */
export const MAX_TABLE_SLIDES = DEFAULT_TABLE_SLIDES;

export function tableSlides(v: DeckVisual, lines: Lines, note: string, perSlide = TABLE_ROWS, maxSlides = MAX_TABLE_SLIDES): Planned[] {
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
export function rowSlides(v: DeckVisual, d: Extract<VisualData, { kind: 'table' | 'pivot' }>, titleIds: readonly string[] | undefined, max = DEFAULT_ROW_SLIDES): Planned[] {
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
