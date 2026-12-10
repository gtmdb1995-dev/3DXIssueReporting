/**
 * DEVELOPER NOTE – the engine
 * Pure TypeScript logic, no screens: datasets, reports, aggregation, formulas, the board plan,
 * the space report. The UI imports everything from here. The engine reads data only through a
 * Reader (the gateway or the cache in front of it).
 */
export { ApiError } from './api-error';
export { loadSchema, usableSchema, isIndexed, needsClassificationRead, attributeOf } from './schema';
export type { Reader } from './reader';
export { CachedReader, cacheKey, CACHE_TTL_MS, MIN_REFRESH_MS, type CacheOptions } from './request-cache';
export { readClassifications, runQuery, classificationReads, newBudget, ClassificationLimitError, type ReadBudget } from './classification';
export { planBoard, pushdownFilter, DRILL_COLUMNS, type BoardPlan, type PlanSource } from './board-plan';
export { runSearch, type SearchResult, type SearchOptions } from './search';
export { followViaIndex, relationshipsOf, type RelationshipView, type FollowOptions } from './expand';
export * from './dataset';
export { aggregate, rowTable, bucketOf, EMPTY_KEY, eachKey, type ResultTable, type ResultColumn, type Row } from './aggregate';
export { compileFormula, FormulaError, FUNCTION_NAMES, type CompiledFormula } from './formula';
export { runDataset, datasetSelect, DatasetError, type DatasetResult, type RunOptions, type SharedSearch } from './run-dataset';
export { ROW_ID, ROW_TYPE } from './run-dataset';
export * from './visual';
export * from './board';
export * from './model';
export * from './report';
export * from './validate';
export { runSpaceReport, spaceMatrix, spaceModelProblems, SPACE_MODEL, SPACE_STATUSES, SPACE_STATUS_LABELS, type SpaceRow, type SpaceReport, type SpaceStatus, type Ref } from './space-report';
export { dragContent, DRAG_MIME, OFFLINE_DRAG_CONTEXT, type DragContent, type DragContext, type DragItem } from './drag-payload';
