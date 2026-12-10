/**
 * DEVELOPER NOTE – which attributes the widget may use
 * Only attributes in the search index, plus classification attributes (read separately, capped).
 * Everything else is removed from the schema at load time, so no screen can offer it.
 */
import { buildSchemaRequests } from '../api/builders';
import type { AttributeDef, ConceptDef, SchemaResponse } from '../api/types';
import { ApiError, errorText } from './api-error';
import type { Reader } from './reader';

/** In the search index. Fail-closed: no flag means not indexed. */
export const isIndexed = (a: AttributeDef | undefined): boolean => a?.indexed === true;

/** A classification attribute that is not indexed: read per object from the database, only when used. */
export const needsClassificationRead = (a: AttributeDef | undefined): boolean => !!a && !isIndexed(a) && !!a.classification;

/**
 * The schema the widget works with: only attributes that are in the search index, plus the
 * attributes of classifications (indexed or not). Any other attribute of a type is dropped, so no
 * screen can offer it and no request can ask for it.
 */
export function usableSchema(schema: SchemaResponse): SchemaResponse {
  const concepts: ConceptDef[] = schema.concepts.map((c) => ({
    ...c,
    attributes: c.attributes.filter((a) => isIndexed(a) || !!a.classification),
  }));
  return { ...schema, concepts };
}

export function attributeOf(schema: SchemaResponse, concept: string, name: string): AttributeDef | undefined {
  return schema.concepts.find((c) => c.name === concept)?.attributes.find((a) => a.name === name);
}

/** Loads the platform schema and keeps only what the widget may use (see usableSchema). */
export async function loadSchema(gateway: Reader): Promise<SchemaResponse> {
  const [request] = buildSchemaRequests();
  if (!request) throw new Error('no schema request');
  const response = await gateway.send(request);
  if (response.status !== 200) throw new ApiError(response.status, errorText(response.body, response.status));
  return usableSchema(response.body as SchemaResponse);
}
