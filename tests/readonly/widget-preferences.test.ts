import { describe, expect, it } from 'vitest';
import { loadSavedBoards, saveBoards } from '../../src/config-store/boards';
import { loadSaved, save } from '../../src/config-store/datasets';
import { PREFERENCE_NAMES, PreferenceError, widgetPreferenceStorage } from '../../src/config-store/widget-preferences';
import { emptyBoard, emptyDataset } from '../../src/engine';

/** The one exception to "read-only": the widget's own two settings, nothing else. */
function fakeWidget(initial: Record<string, unknown> = {}) {
  const prefs = new Map<string, unknown>(Object.entries(initial));
  const writes: [string, string][] = [];
  return {
    prefs,
    writes,
    widget: {
      getValue: (n: string) => prefs.get(n),
      setValue: (n: string, v: string) => {
        writes.push([n, v]);
        prefs.set(n, v);
      },
    },
  };
}

describe('widget preference storage', () => {
  it('keeps boards and datasets under exactly two preference names', () => {
    expect(Object.values(PREFERENCE_NAMES).sort()).toEqual(['insightBoards', 'insightDatasets']);
    const { widget, writes } = fakeWidget();
    const storage = widgetPreferenceStorage(widget, 100_000);
    expect(save([emptyDataset('Issue', 'd1')], storage)).toBe(true);
    expect(saveBoards([emptyBoard('b1')], storage)).toBe(true);
    expect(writes.map(([n]) => n)).toEqual(['insightDatasets', 'insightBoards']);
    expect(loadSaved(storage).map((d) => d.id)).toEqual(['d1']);
    expect(loadSavedBoards(storage).map((b) => b.id)).toEqual(['b1']);
  });

  it('refuses any other key, for reading and writing', () => {
    const { widget, writes } = fakeWidget({ other: 'secret' });
    const storage = widgetPreferenceStorage(widget, 100_000);
    expect(storage.getItem('other')).toBeNull();
    expect(() => storage.setItem('other', 'x')).toThrow(PreferenceError);
    expect(() => storage.setItem('insightBoards', 'x')).toThrow(PreferenceError);
    expect(writes).toEqual([]);
  });

  it('refuses values over the size cap, without writing', () => {
    const { widget, writes } = fakeWidget();
    const storage = widgetPreferenceStorage(widget, 1000);
    const big = Array.from({ length: 30 }, (_, i) => emptyDataset('Issue', `d${i}`, 'x'.repeat(50)));
    expect(save(big, storage)).toBe(false);
    expect(writes).toEqual([]);
  });

  it('an empty or missing preference reads as nothing saved', () => {
    const storage = widgetPreferenceStorage(fakeWidget({ insightDatasets: '' }).widget, 1000);
    expect(loadSaved(storage)).toEqual([]);
    expect(loadSavedBoards(storage)).toEqual([]);
  });
});
