import type {
  DocumentOperationsApi,
  DocumentSearchUsage,
  SearchDocumentsRequest,
  SparseValues,
} from '../../pinecone-generated-ts-fetch/db_data';
import {
  SparseValuesToJSON,
  X_PINECONE_API_VERSION,
} from '../../pinecone-generated-ts-fetch/db_data';
import { PineconeArgumentError } from '../../errors';
import { handleApiError } from '../../errors/handling';
import { assertFiniteValues, assertJsonFilter } from '../jsonValues';

export type {
  DocumentSearchUsage,
  SparseValues,
} from '../../pinecone-generated-ts-fetch/db_data';

// The generated match and result types are not re-exported: their TSDoc
// describes request options this release does not offer.
/** A document returned by a search: its `_id`, its `_score`, and the fields named in `includeFields`. */
export interface DocumentSearchMatch {
  /** The fields named in `includeFields`, keyed by field name. */
  [key: string]: any;
  /** The unique identifier of the matched document. */
  _id: string;
  /**
   * The similarity score of the matched document. `null` when the score is not a finite number, which can happen for
   * dense vectors of very large magnitude.
   */
  _score: number | null;
}

/** The result of a document search. */
export interface SearchDocumentsResponse {
  /** The matching documents, ordered from most to least similar. */
  matches: Array<DocumentSearchMatch>;
  /**
   * The namespace that served the search: the request's namespace, or the alias's target namespace when the request
   * named a namespace alias.
   */
  namespace: string;
  /** The read units and, when applicable, the embedding tokens and egress bytes the search consumed. */
  usage: DocumentSearchUsage;
}

/**
 * A scoring method that defines how documents are scored against a query.
 *
 * `type` selects the method and which other fields apply:
 * - `dense_vector`: `field` or `fields` naming one field, and `values`.
 * - `sparse_vector`: `field` or `fields` naming one field, and `sparseValues`.
 * - `text`: `field` or `fields` naming one or more fields, and `query`.
 * - `query_string`: `query` only. Use field qualifiers (`field:(clause)`) in the query to target a field.
 * - `embed` / `sparse_embed`: `field` or `fields` naming one `string` field that declares `embed` / `sparse_embed`, and `query`.
 *   An `embed` clause also accepts `parameters`.
 */
export interface DocumentScoringMethod {
  /**
   * The scoring method: `dense_vector`, `sparse_vector`, `text`, `query_string`, `embed`, or `sparse_embed`.
   */
  type: string;
  /**
   * The fields to score against. Provide `fields` or `field` (not both) for every type except `query_string`, which takes neither.
   * `text` accepts one or more fields; the other types accept exactly one.
   */
  fields?: Array<string>;
  /**
   * The one-field form of `fields`.
   */
  field?: string;
  /**
   * The text query for `text`, `query_string`, `embed`, and `sparse_embed`. For `embed` and `sparse_embed`, Pinecone embeds
   * this text with the named field's model. Leading and trailing whitespace is trimmed, and an empty query is rejected.
   */
  query?: string;
  /**
   * The dense query vector for `dense_vector`. Its length must match the field's dimension.
   */
  values?: Array<number>;
  /**
   * The sparse query vector for `sparse_vector`.
   */
  sparseValues?: SparseValues;
  /**
   * Model parameters for embedding the query of an `embed` clause in this search, such as
   * `{ task_type: 'fact_verification' }`. They override the field's `readParameters`. Today only `task_type` can be
   * set; `pc.inference.listModels()` lists the models that accept it. The API validates the keys and values, and
   * rejects `parameters` on every other clause type, `sparse_embed` included.
   */
  parameters?: Record<string, unknown>;
}

// Written out rather than derived from the generated SearchDocumentsRequest,
// which carries request options this release does not offer.
/** Options for searching documents in a namespace. */
export interface SearchDocumentsOptions {
  /**
   * The scoring clauses that rank documents. One clause of any type is always valid. Several clauses can be combined
   * only when every clause is `text` or `query_string`; a `dense_vector`, `sparse_vector`, `embed`, or `sparse_embed`
   * clause must be the only clause.
   */
  scoreBy: Array<DocumentScoringMethod>;
  /** The number of top-ranked documents to return. */
  topK: number;
  /**
   * The document fields to return on each match alongside `_id` and `_score`; when omitted or empty, no fields are
   * returned. Pass `["*"]` to return every field. A name the schema doesn't declare is read as a metadata key, and
   * returns nothing for documents without that key.
   *
   * Naming a field whose schema sets `store_text: false` is rejected with `400`, since its text is not stored; `["*"]`
   * leaves such fields out.
   */
  includeFields?: Array<string>;
  /** A metadata filter expression to restrict the documents searched. */
  filter?: object;
}

const DocumentScoringMethodToJSON = (value: DocumentScoringMethod) => ({
  type: value.type,
  fields: value.fields,
  field: value.field,
  query: value.query,
  values: value.values,
  sparse_values: SparseValuesToJSON(value.sparseValues),
  parameters: value.parameters,
});

export const searchDocuments = async (
  api: DocumentOperationsApi,
  namespace: string,
  options: SearchDocumentsOptions,
): Promise<SearchDocumentsResponse> => {
  if (!options.scoreBy || options.scoreBy.length === 0) {
    throw new PineconeArgumentError(
      'You must pass a non-empty `scoreBy` array to searchDocuments.',
    );
  }
  // `fusion` is not part of SearchDocumentsOptions, but a cast or untyped
  // caller can still pass it. Dropping it would silently turn a fused search
  // into an unfused one, so refuse it instead.
  if ((options as { fusion?: unknown }).fusion !== undefined) {
    throw new PineconeArgumentError(
      'The `fusion` option is not supported by searchDocuments in this release of the SDK. Remove `fusion` from the search options.',
    );
  }
  if (options.topK == null || options.topK < 1) {
    throw new PineconeArgumentError(
      '`topK` must be a positive integer of at least 1.',
    );
  }
  assertJsonFilter(options.filter, 'filter', 'searchDocuments');
  options.scoreBy.forEach((clause, i) => {
    assertFiniteValues(
      clause.values,
      `scoreBy[${i}].values`,
      'searchDocuments',
    );
    assertFiniteValues(
      clause.sparseValues?.values,
      `scoreBy[${i}].sparseValues.values`,
      'searchDocuments',
    );
  });
  // The generated serializer throws on unknown `type` values and drops fields
  // that don't belong to the clause's type, so `score_by` is swapped into the
  // body after it runs to let the API validate clauses as sent.
  const scoreBy = options.scoreBy.map(DocumentScoringMethodToJSON);
  const request: SearchDocumentsRequest = { ...options, scoreBy: [] };
  try {
    return await api.searchDocuments(
      {
        namespace,
        searchDocumentsRequest: request,
        xPineconeApiVersion: X_PINECONE_API_VERSION,
      },
      async ({ init }) => ({
        body: {
          ...(init.body as object),
          score_by: scoreBy,
        } as unknown as RequestInit['body'],
      }),
    );
  } catch (e) {
    throw await handleApiError(
      e,
      async (_, rawMessageText) =>
        `Error searching documents in namespace ${namespace}: ${rawMessageText}`,
    );
  }
};
