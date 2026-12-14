/**
 * Public face of the engine: everything the UI, exports and config store may use. Modules
 * outside src/engine/ import from here, never from the files directly.
 */
export { ApiError } from './api-error';
export { loadSchema } from './schema';
export { runSearch, type SearchResult } from './search';
export { expandOne, relationshipsOf, type RelationshipView } from './expand';
export { PlatformReader } from './reader';
export { QueryError } from './query';
export * from './dataset';
export { aggregate, rowTable, bucketOf, bucketEnd, timeline, EMPTY_KEY, type ResultTable, type Row } from './aggregate';
export { compileFormula, FormulaError } from './formula';
export { runDataset, DatasetError, type DatasetResult } from './run-dataset';
export { ROW_ID, ROW_TYPE } from './run-dataset';
export * from './visual';
export * from './board';
export * from './deck';
export * from './model';
export * from './report';
export * from './quick-filters';
export * from './questions';
export * from './validate';
