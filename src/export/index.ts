/**
 * Public face of the exports: CSV, XLSX, PPTX (board decks), ZIP, and file names.
 */
export { toCsv, safeText } from './csv';
export { toXlsx, sheetName, type Sheet } from './xlsx';
export { zip, crc32, type ZipEntry } from './zip';

/** A file name made from a title: "Open Issues / week" → "open-issues-week". */
export function fileSlug(title: string, fallback = 'export'): string {
  return title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || fallback;
}
export { toPptx, pptxParts, SLIDE_W, SLIDE_H, type Deck, type Slide, type Shape } from './pptx';
export { boardSlides, filterLine, type DeckInput, type DeckVisual, type ChartPicture } from './board-deck';
