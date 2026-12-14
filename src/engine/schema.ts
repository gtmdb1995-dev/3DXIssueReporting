/**
 * The data model (concepts, attributes, relationships) for the engine and the UI.
 */
import { SCHEMA } from '../api/platform-model';
import type { SchemaResponse } from '../api/types';

/**
 * Concepts, attributes and relationships. The R2026x services have no schema call for Issues,
 * Change Actions and Engineering Items, so this is the model in src/api/platform-model.ts;
 * it costs no platform call.
 */
export async function loadSchema(): Promise<SchemaResponse> {
  return SCHEMA;
}
