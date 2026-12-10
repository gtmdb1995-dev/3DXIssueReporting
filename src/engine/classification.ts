/**
 * Classification attributes that are not in the search index are read from the database, one
 * object per call. That is the only per-object database read the widget makes, so it is kept small:
 * only the attributes a report uses, only for the objects in its result, each object once per
 * refresh (and the cache in front of the gateway keeps answers between refreshes), and never more
 * than a fixed number of objects per refresh: above that the run stops and asks for a filter.
 */
import { buildClassificationRequest, limits } from '../api/builders';
import type { AttributeValue, ClassificationResponse, QuerySpec, SchemaResponse } from '../api/types';
import { ApiError, errorText } from './api-error';
import type { Reader } from './reader';
import { attributeOf, isIndexed, needsClassificationRead } from './schema';
import { runSearch, type SearchResult } from './search';

export class ClassificationLimitError extends Error {
  override readonly name = 'ClassificationLimitError';
}

/** How many objects may still be read in this refresh. Shared by every read of one run. */
export interface ReadBudget {
  left: number;
}

export const newBudget = (max = limits.maxClassificationReads): ReadBudget => ({ left: max });

/** The attributes of `names` that need a classification read (not indexed). */
export function classificationReads(schema: SchemaResponse, concept: string, names: Iterable<string>): string[] {
  return [...new Set(names)].filter((n) => needsClassificationRead(attributeOf(schema, concept, n))).sort();
}

/**
 * Reads `attributes` for each object id (all of type `concept`). Objects without the
 * classification get null. Throws ClassificationLimitError when the budget is too small.
 */
export async function readClassifications(
  reader: Reader,
  schema: SchemaResponse,
  concept: string,
  ids: readonly string[],
  attributes: readonly string[],
  budget: ReadBudget,
  concurrency = 4,
): Promise<Map<string, Record<string, AttributeValue>>> {
  const out = new Map<string, Record<string, AttributeValue>>();
  const unique = [...new Set(ids)];
  if (attributes.length === 0 || unique.length === 0) return out;
  if (unique.length > budget.left) {
    const labels = attributes.map((a) => attributeOf(schema, concept, a)?.displayName ?? a).join(', ');
    throw new ClassificationLimitError(
      `${labels} ${attributes.length === 1 ? 'is a classification attribute that is' : 'are classification attributes that are'} not indexed: ` +
        `reading ${unique.length} objects would need ${unique.length} database calls (at most ${budget.left + 0} allowed per refresh). Add a filter so fewer objects remain.`,
    );
  }
  budget.left -= unique.length;
  let next = 0;
  const worker = async () => {
    while (next < unique.length) {
      const id = unique[next++] as string;
      const response = await reader.send(buildClassificationRequest(concept, id, attributes));
      if (response.status !== 200) throw new ApiError(response.status, errorText(response.body, response.status));
      const body = response.body as ClassificationResponse;
      const values: Record<string, AttributeValue> = {};
      for (const a of attributes) values[a] = body.attributes[a] ?? null;
      out.set(id, values);
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, unique.length) }, worker));
  return out;
}

/**
 * A query of the Explore tab: the search on the index (indexed attributes only), then the chosen
 * classification attributes that are not indexed, read per object within the read budget.
 */
export async function runQuery(reader: Reader, schema: SchemaResponse, spec: QuerySpec): Promise<SearchResult> {
  const reads = classificationReads(schema, spec.concept, spec.select);
  const select = spec.select.filter((n) => isIndexed(attributeOf(schema, spec.concept, n)));
  const result = await runSearch(reader, { ...spec, select: select.length ? select : ['name'] });
  if (!reads.length) return result;
  const values = await readClassifications(reader, schema, spec.concept, result.rows.map((o) => o.id), reads, newBudget());
  return { ...result, rows: result.rows.map((o) => ({ ...o, attributes: { ...o.attributes, ...(values.get(o.id) ?? {}) } })) };
}
