/**
 * Settings storage inside 3DDashboard: the widget's own preferences.
 *
 * This is the ONLY place the widget writes anything that 3DDashboard keeps on the platform, and
 * the only exception to CLAUDE.md rule 1. It writes exactly two values, the widget's own boards
 * and datasets (plain JSON), to its own widget preferences, through the dashboard's widget API.
 * It never touches 3DEXPERIENCE data, makes no HTTP request itself, and the static scan fails if
 * any other file calls setValue.
 */
import { BOARDS_STORAGE_KEY } from './boards';
import { STORAGE_KEY as DATASETS_STORAGE_KEY } from './datasets';

/** The two methods of the 3DDashboard widget object used here (VERIFY in the platform spike). */
export interface WidgetPreferences {
  getValue(name: string): unknown;
  setValue(name: string, value: string): unknown;
}

/** Storage key → widget preference name. Nothing else can be read or written. */
export const PREFERENCE_NAMES: Readonly<Record<string, string>> = {
  [DATASETS_STORAGE_KEY]: 'insightDatasets',
  [BOARDS_STORAGE_KEY]: 'insightBoards',
};

export class PreferenceError extends Error {
  override readonly name = 'PreferenceError';
}

export type KeyValueStorage = Pick<Storage, 'getItem' | 'setItem'>;

/** A Storage-like adapter over the widget's preferences, limited to our two keys and a size cap. */
export function widgetPreferenceStorage(widget: WidgetPreferences, maxBytes: number): KeyValueStorage {
  const nameOf = (key: string): string => {
    const name = PREFERENCE_NAMES[key];
    if (!name) throw new PreferenceError(`Not a widget setting: "${key}"`);
    return name;
  };
  return {
    getItem(key: string): string | null {
      const name = PREFERENCE_NAMES[key];
      if (!name) return null;
      const v = widget.getValue(name);
      return typeof v === 'string' && v !== '' ? v : null;
    },
    setItem(key: string, value: string): void {
      const name = nameOf(key);
      if (typeof value !== 'string') throw new PreferenceError('Only text can be saved');
      const bytes = new TextEncoder().encode(value).length;
      if (bytes > maxBytes) throw new PreferenceError(`Too large to keep in the widget (${bytes} of at most ${maxBytes} bytes); use Export`);
      widget.setValue(name, value);
    },
  };
}
