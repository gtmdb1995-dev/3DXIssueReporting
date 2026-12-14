/**
 * CSV export of a result table, safe against formula injection.
 */
import type { AttributeValue } from '../api/types';
import type { ResultTable } from '../engine';

/**
 * A text cell that a spreadsheet would read as a formula (=, +, -, @, tab, return) gets a leading
 * apostrophe, so opening an export can never run a formula (CSV injection).
 */
export function safeText(s: string): string {
  return /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
}

function cell(v: AttributeValue): string {
  if (v === null) return '';
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : '';
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
  const s = safeText(v);
  return /[",\r\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** RFC 4180 CSV with a header row and CRLF line ends. Starts with a BOM so Excel reads UTF-8. */
export function toCsv(table: ResultTable): string {
  const lines = [table.columns.map((c) => cell(c.label)), ...table.rows.map((r) => r.map(cell))];
  return '\uFEFF' + lines.map((l) => l.join(',')).join('\r\n') + '\r\n';
}
