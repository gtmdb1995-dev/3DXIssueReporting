export { ApiError } from './api-error';
export { loadSchema } from './schema';
export { runSearch, type SearchResult, type SearchOptions } from './search';
export { expandOne, relationshipsOf, type RelationshipView } from './expand';
export * from './dataset';
export { aggregate, rowTable, bucketOf, EMPTY_KEY, type ResultTable, type ResultColumn, type Row } from './aggregate';
export { compileFormula, FormulaError, FUNCTION_NAMES, type CompiledFormula } from './formula';
export { runDataset, DatasetError, type DatasetResult, type RunOptions } from './run-dataset';
