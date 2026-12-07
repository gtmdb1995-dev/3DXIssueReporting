/**
 * Team reports: report files an administrator puts in config/reports/. They are the normal
 * export files (kind "insight-widget/boards") with three optional extra fields:
 *   "status": "active" | "draft"   (default active; drafts only show with "Show drafts")
 *   "owner": who maintains it
 *   "description": one line for the list
 * The build bundles them into the page (no file is fetched at run time). Users open them
 * read-only and copy them into their own reports; nothing is written anywhere else.
 */
import { nextId, type BoardDef, type DatasetDef } from '../engine';
import { mergeImport, parseBoardsFile, type ImportResult } from './boards';
import { DatasetFileError, isObj } from './datasets';

export type LibraryStatus = 'active' | 'draft';
export const LIBRARY_STATUSES: readonly LibraryStatus[] = ['active', 'draft'];

export interface LibraryEntry {
  /** File name, e.g. "issue-health.json": the entry's id. */
  readonly file: string;
  readonly status: LibraryStatus;
  readonly owner?: string;
  readonly description?: string;
  readonly boards: readonly BoardDef[];
  readonly datasets: readonly DatasetDef[];
  /** Set when the file could not be read; boards and datasets are then empty. */
  readonly error?: string;
}

const text = (v: unknown, max: number): string | undefined => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined);

/** One library file (already parsed JSON, as the build bundles it). */
export function parseLibraryFile(file: string, raw: unknown): LibraryEntry {
  const meta = isObj(raw) ? raw : {};
  const status = meta.status === undefined ? 'active' : meta.status;
  const owner = text(meta.owner, 80);
  const description = text(meta.description, 300);
  const base = { file, ...(owner ? { owner } : {}), ...(description ? { description } : {}) };
  if (!LIBRARY_STATUSES.includes(status as LibraryStatus)) {
    return { ...base, status: 'draft', boards: [], datasets: [], error: `"status" must be "active" or "draft"` };
  }
  try {
    const parsed = parseBoardsFile(JSON.stringify(raw));
    if (parsed.boards.length === 0) throw new DatasetFileError('The file has no reports');
    return { ...base, status: status as LibraryStatus, ...parsed };
  } catch (err) {
    return { ...base, status: status as LibraryStatus, boards: [], datasets: [], error: err instanceof DatasetFileError ? err.message : String(err) };
  }
}

/** All library files, sorted by file name. Keys may be paths; only the file name is kept. */
export function parseLibrary(files: Readonly<Record<string, unknown>>): LibraryEntry[] {
  return Object.entries(files)
    .map(([path, raw]) => parseLibraryFile(path.split('/').pop() ?? path, raw))
    .sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : 0));
}

/**
 * Copies one board of a library entry into the user's own reports, under a new id (so it never
 * replaces a report of theirs), with the datasets it needs (reused when identical, renamed when
 * the id is taken).
 */
export function copyFromLibrary(
  saved: { readonly boards: readonly BoardDef[]; readonly datasets: readonly DatasetDef[] },
  entry: LibraryEntry,
  boardId: string,
): ImportResult {
  const board = entry.boards.find((b) => b.id === boardId);
  if (!board) throw new DatasetFileError(`Report "${boardId}" is not in ${entry.file}`);
  const id = nextId('board', saved.boards.map((b) => b.id));
  return mergeImport(saved, { boards: [{ ...board, id }], datasets: [...entry.datasets] });
}
