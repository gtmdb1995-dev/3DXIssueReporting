/** Saved datasets and boards, shared by the Datasets and Boards tabs. */
import { ref } from 'vue';
import { loadSavedBoards, saveBoards } from '../config-store/boards';
import { loadSaved, save } from '../config-store/datasets';
import type { BoardDef, DatasetDef } from '../engine';

export const savedDatasets = ref<DatasetDef[]>(loadSaved());
export const savedBoards = ref<BoardDef[]>(loadSavedBoards());

/** Best-effort autosave; returns false when browser storage is not available. */
export const persistDatasets = (): boolean => save(savedDatasets.value);
export const persistBoards = (): boolean => saveBoards(savedBoards.value);
