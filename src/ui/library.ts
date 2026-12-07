/**
 * The team reports bundled into this build: every config/reports/*.json, inlined by the build
 * (no file is read at run time, so this works from file:// and inside 3DDashboard alike).
 */
import { parseLibrary, type LibraryEntry } from '../config-store/library';

const files = import.meta.glob('../../config/reports/*.json', { eager: true, import: 'default' });

export const teamReports: readonly LibraryEntry[] = parseLibrary(files);
