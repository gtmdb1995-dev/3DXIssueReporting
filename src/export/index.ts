/**
 * DEVELOPER NOTE – exports (CSV, XLSX, ZIP)
 * Written in-house so nothing is downloaded at runtime. Exports never contain formulas
 * (see csv.ts and xlsx.ts), so opening one in Excel cannot run anything.
 */
export { toCsv, safeText } from './csv';
export { toXlsx, sheetName, type Sheet } from './xlsx';
export { zip, crc32, type ZipEntry } from './zip';

/** A file name made from a title: "Open Issues / week" → "open-issues-week". */
export function fileSlug(title: string, fallback = 'export'): string {
  return title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || fallback;
}
