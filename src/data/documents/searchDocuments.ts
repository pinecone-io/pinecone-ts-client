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

/** A match's rank and score in one `scoreBy` clause of a fused search. */
export interface DocumentSearchClauseScore {
  /** The match's 1-based position in this clause's ranking. */
  rank: number;
  /** The match's score from this clause alone, such as a BM25 score or a vector similarity. `null` when not finite. */
  score: number | null;
}

/** A document returned by a search: its `_id`, its `_score`, and the fields named in `includeFields`. */
export interface DocumentSearchMatch {
  /** The fields named in `includeFields`, keyed by field name. */
  [key: string]: any;
  /** The unique identifier of the matched document. */
  _id: string;
  /**
   * The similarity score of the matched document, or the fused score in a search with `fusion`. `null` when the
   * score is not a finite number, which can happen for dense vectors of very large magnitude.
   */
  _score: number | null;
  /**
   * The match's rank and score in each `scoreBy` clause, in `scoreBy` order. An entry is `null` when that clause did
   * not rank the match. Present only when `fusion.includeScores` is `true`.
   */
  _clauses?: Array<DocumentSearchClauseScore | null>;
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
   * A name for this clause, used as its key in {@link DocumentSearchFusion.clauses}. Set a distinct `alias` on every
   * clause or on none.
   */
  alias?: string;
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

/** Fusion settings for one `scoreBy` clause, keyed by its `alias` in {@link DocumentSearchFusion.clauses}. */
export interface DocumentSearchFusionClause {
  /** The multiplier on this clause's contribution to the fused score: a finite number greater than 0. Defaults to 1. */
  weight?: number;
  /**
   * How many of this clause's top-ranked documents it contributes: an integer from `topK` to 10,000. Set a window per
   * clause or {@link DocumentSearchFusion.window} for all clauses, not both.
   */
  window?: number;
}

/**
 * Combines the rankings of several `scoreBy` clauses of any type into one ranking with reciprocal rank fusion (RRF).
 * Each match's `_score` becomes its fused score.
 */
export interface DocumentSearchFusion {
  /** The fusion method: `'rrf'`. */
  type: string;
  /**
   * Added to each rank before taking its reciprocal: a positive integer. Larger values flatten the gap between ranks.
   * Defaults to 60.
   */
  rankConstant?: number;
  /**
   * How many top-ranked documents each clause contributes: an integer from `topK` to 10,000. When neither this nor a
   * per-clause `window` is set, the default is between 100 and 1,000, raised to `topK` if `topK` is larger.
   */
  window?: number;
  /**
   * Per-clause settings, keyed by each clause's `alias`. A setting given for one clause must be given for every
   * clause.
   */
  clauses?: Record<string, DocumentSearchFusionClause>;
  /** Return each match's per-clause rank and score in {@link DocumentSearchMatch._clauses}. Defaults to `false`. */
  includeScores?: boolean;
}

// Written out rather than derived from the generated SearchDocumentsRequest so
// that its TSDoc and field types stay under this file's control.
/** Options for searching documents in a namespace. */
export interface SearchDocumentsOptions {
  /**
   * The scoring clauses that rank documents. Without `fusion`, several clauses can be combined only when every clause
   * is `text` or `query_string`, and their scores are summed.
   *
   * With `fusion`, clauses of any type can be combined. `fusion` takes at least 2 clauses and, unless Pinecone Support
   * has raised the limit for the index, at most 5 on an on-demand index or 10 on a dedicated (DRN) index.
   */
  scoreBy: Array<DocumentScoringMethod>;
  /** Combines the rankings of the `scoreBy` clauses into one. */
  fusion?: DocumentSearchFusion;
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
  alias: value.alias,
  fields: value.fields,
  field: value.field,
  query: value.query,
  values: value.values,
  sparse_values: SparseValuesToJSON(value.sparseValues),
  parameters: value.parameters,
});

// `JSON.stringify` sends `NaN` and `±Infinity` as `null`, so the API would
// report a missing or null setting instead of the value the caller passed.
const assertFiniteFusionNumbers = (
  fusion: DocumentSearchFusion | undefined,
): void => {
  if (fusion == null) return;
  const check = (value: unknown, argumentName: string) => {
    if (typeof value === 'number' && !Number.isFinite(value)) {
      throw new PineconeArgumentError(
        `\`${argumentName}\` is ${value} in searchDocuments, which cannot be sent as JSON. Pass a finite number.`,
      );
    }
  };
  check(fusion.window, 'fusion.window');
  check(fusion.rankConstant, 'fusion.rankConstant');
  if (fusion.clauses != null && typeof fusion.clauses === 'object') {
    for (const [alias, clause] of Object.entries(fusion.clauses)) {
      const key = `fusion.clauses[${JSON.stringify(alias)}]`;
      check(clause?.weight, `${key}.weight`);
      check(clause?.window, `${key}.window`);
    }
  }
};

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
  // `JSON.stringify` sends `NaN` and `±Infinity` as `null`, so the API would
  // report a null `top_k` instead of the value the caller passed.
  if (!Number.isInteger(options.topK) || options.topK < 1) {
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
  assertFiniteFusionNumbers(options.fusion);
  // The generated serializer throws on unknown `type` values and drops fields
  // that don't belong to the clause's type, so `score_by` is swapped into the
  // body after it runs to let the API validate clauses as sent.
  const scoreBy = options.scoreBy.map(DocumentScoringMethodToJSON);
  // The API treats a `null` `clauses` as omitted, but the generated
  // serializer throws on it before the request is sent.
  const fusion =
    options.fusion?.clauses === null
      ? { ...options.fusion, clauses: undefined }
      : options.fusion;
  const request: SearchDocumentsRequest = {
    ...options,
    fusion,
    scoreBy: [],
  };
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
