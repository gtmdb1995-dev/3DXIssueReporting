export interface LicenceRow {
  name: string;
  version: string;
  license: string;
  dev: boolean;
}
export function testTitles(text: string): string[];
export function licences(lock: unknown): LicenceRow[];
/** Writes the package to `out`; returns what is missing (empty = complete). */
export function buildPackage(root: string, out: string): string[];
