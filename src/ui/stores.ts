/** Saved datasets and boards, shared by the Datasets and Boards tabs. */
import { ref } from 'vue';
import { loadSavedBoards, saveBoards } from '../config-store/boards';
import { loadSaved, safeStorage, save } from '../config-store/datasets';
import type { BoardDef, DatasetDef } from '../engine';

export type SettingsStorage = Pick<Storage, 'getItem' | 'setItem'>;

/** Browser storage on the standalone page; the widget's own preferences inside 3DDashboard. */
let storage: SettingsStorage | undefined = safeStorage();

export const savedDatasets = ref<DatasetDef[]>(loadSaved(storage));
export const savedBoards = ref<BoardDef[]>(loadSavedBoards(storage));

/** Switches where settings are kept, and loads what is saved there. Call before mounting the app. */
export function useSettingsStorage(next: SettingsStorage | undefined): void {
  storage = next;
  savedDatasets.value = loadSaved(next);
  savedBoards.value = loadSavedBoards(next);
}

/** Best-effort autosave; returns false when it could not be kept (no storage, or too large). */
export const persistDatasets = (): boolean => save(savedDatasets.value, storage);
export const persistBoards = (): boolean => saveBoards(savedBoards.value, storage);
