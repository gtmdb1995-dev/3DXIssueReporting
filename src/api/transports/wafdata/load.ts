/**
 * Loads the platform's WAFData module through the 3DDashboard AMD loader, with a timeout.
 */
import type { WafData } from './index';

/** The AMD loader 3DDashboard provides to widgets (VERIFY in the platform spike). */
export type AmdRequire = (modules: string[], onLoad: (...mods: unknown[]) => void, onError?: (err: unknown) => void) => void;

/** Loads the platform's WAFData module through the dashboard's AMD loader. */
export function loadWafData(amdRequire: AmdRequire | undefined, moduleId: string, timeoutMs = 15_000): Promise<WafData> {
  return new Promise((resolve, reject) => {
    if (typeof amdRequire !== 'function') {
      reject(new Error('No module loader: this page must run inside 3DDashboard to reach the platform'));
      return;
    }
    const timer = setTimeout(() => reject(new Error(`Loading ${moduleId} timed out`)), timeoutMs);
    amdRequire(
      [moduleId],
      (mod) => {
        clearTimeout(timer);
        const waf = mod as Partial<WafData> | undefined;
        if (!waf || typeof waf.authenticatedRequest !== 'function') reject(new Error(`${moduleId} has no authenticatedRequest`));
        else resolve(waf as WafData);
      },
      (err) => {
        clearTimeout(timer);
        reject(new Error(`Could not load ${moduleId}: ${String(err)}`));
      },
    );
  });
}
