/**
 * Schema of the synthetic data set: the platform model (src/api/platform-model.ts), so offline
 * and live data have the same concepts, attributes, states and relationships. Values are
 * fictional (CLAUDE.md rule 5).
 */
import { SCHEMA as MODEL_SCHEMA } from '../../../platform-model';
import type { SchemaResponse } from '../../../types';

export type { AttributeValue } from '../../../types';
export { CA_SEVERITIES, CA_STATES, ISSUE_PRIORITIES, ISSUE_STATES, ITEM_STATES, ITEM_TYPES } from '../../../platform-model';
export type Schema = SchemaResponse;

/** Fictional people only (CLAUDE.md rule 5). */
export const PEOPLE = Array.from({ length: 12 }, (_, i) => `Demo User ${String(i + 1).padStart(2, '0')}`);

export const SCHEMA: Schema = MODEL_SCHEMA;
