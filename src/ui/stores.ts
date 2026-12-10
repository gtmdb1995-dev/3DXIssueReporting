/** Saved datasets and boards, shared by the Datasets and Boards tabs. */
import { ref } from 'vue';
import { loadPinnedView, loadSavedBoards, saveBoards, type PinnedView } from '../config-store/boards';
import { loadSaved, safeStorage, save } from '../config-store/datasets';
import type { BoardDef, DatasetDef } from '../engine';

export type SettingsStorage = Pick<Storage, 'getItem' | 'setItem'>;

/** Browser storage on the standalone page; the widget's own preferences inside 3DDashboard. */
let storage: SettingsStorage | undefined = safeStorage();

export const savedDatasets = ref<DatasetDef[]>(loadSaved(storage));
export const savedBoards = ref<BoardDef[]>(loadSavedBoards(storage));
/** Single-visual mode ("Pin"): kept with the boards. */
export const pinnedView = ref<PinnedView | null>(loadPinnedView(storage));

/** Switches where settings are kept, and loads what is saved there. Call before mounting the app. */
export function useSettingsStorage(next: SettingsStorage | undefined): void {
  storage = next;
  savedDatasets.value = loadSaved(next);
  savedBoards.value = loadSavedBoards(next);
  pinnedView.value = loadPinnedView(next);
}

/** Best-effort autosave; returns false when it could not be kept (no storage, or too large). */
export const persistDatasets = (): boolean => save(savedDatasets.value, storage);
export const persistBoards = (): boolean => saveBoards(savedBoards.value, storage, pinnedView.value);

/**
 * "Show technical details": the Request inspector and the Datasets and Explore tabs. Off by default,
 * so everyday users see only their reports. A view setting of this browser (localStorage), never a
 * widget preference: those hold only boards and datasets (CLAUDE.md rule 1).
 */
const TECHNICAL_KEY = 'insight-widget.technical';
export const technical = ref<boolean>(safeStorage()?.getItem(TECHNICAL_KEY) === '1');
export function setTechnical(on: boolean): void {
  technical.value = on;
  try {
    safeStorage()?.setItem(TECHNICAL_KEY, on ? '1' : '0');
  } catch {
    // Not kept (storage blocked): it still applies until the page is closed.
  }
}
