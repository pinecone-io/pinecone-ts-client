import { OperationUsage, RecordValues, RecordSparseValues } from './types';
import type { PineconeRecord, RecordMetadata } from './types';
import { VectorOperationsProvider } from './vectorOperationsProvider';
import { X_PINECONE_API_VERSION } from '../../pinecone-generated-ts-fetch/db_data';
import { PineconeArgumentError } from '../../errors';
import { assertFiniteValues, assertJsonFilter } from '../jsonValues';

/**
 * Query settings shared by searches using a vector or an existing record ID.
 *
 * @see [Query data](https://docs.pinecone.io/docs/query-data)
 */
export type QueryShared = {
  /** The number of query results you would like returned. */
  topK: number;

  /**
   * Include embedding values in each match. Omit or use `false` to keep the response smaller.
   */
  includeValues?: boolean;

  /**
   * Include metadata in each match. Omit or use `false` to keep the response smaller.
   */
  includeMetadata?: boolean;

  /**
   * This parameter allows you to modify your query with a metadata filter.
   *
   * @see [Metadata filtering](https://docs.pinecone.io/docs/metadata-filtering)
   */
  filter?: object;

  /**
   * The namespace to query. If not specified, uses the namespace configured on the Index.
   */
  namespace?: string;

  /**
   * Search effort for dedicated dense indexes, from `0.5` to `4`.
   * Lower values trade recall for lower latency; omit to use the service default.
   */
  scanFactor?: number;

  /**
   * Maximum candidates to rerank for dedicated dense indexes, from `topK` to `100000`.
   * Increase to favor recall or decrease to favor latency; omit for the service default.
   */
  maxCandidates?: number;
};

/**
 * Include an `id` in your query configuration along with properties defined in
 * {@link QueryShared} if you want to use vector values from a record in the
 * index as your query.
 *
 * @see [Querying data](https://docs.pinecone.io/docs/query-data)
 */
export type QueryByRecordId = QueryShared & {
  /**
   * Specifies the {@link RecordId} of a record whose `values` you'd
   * like to query with.
   */
  id: string;
};

/**
 * Include vector values in your query configuration along with properties defined
 * in {@link QueryShared}.
 *
 * @see [Querying data](https://docs.pinecone.io/docs/query-data)
 */
export type QueryByVectorValues = QueryShared & {
  /**
   * Vector values output from an embedding model.
   */
  vector: RecordValues;

  /**
   * The sparse values of the query vector, if applicable.
   */
  sparseVector?: RecordSparseValues;
};
/**
 * The options that may be passed to {@link Index.query }
 */
export type QueryOptions = QueryByRecordId | QueryByVectorValues;

/**
 * A {@link PineconeRecord} with a similarity score.
 */
export interface ScoredPineconeRecord<
  T extends RecordMetadata = RecordMetadata,
> extends PineconeRecord<T> {
  /**
   * The similarity score of the record. The interpretation of this score will be different
   * depending on the distance metric configured on the index.
   *
   * For indexes using the `euclidean` distance metric, a lower similarity score is more
   * similar, while for indexes using the `dotproduct` metric, higher scores are more similar.
   */
  score?: number;
}

/**
 * Response from {@link Index.query}.
 *
 * @see [Query data](https://docs.pinecone.io/docs/query-data)
 */
export type QueryResponse<T extends RecordMetadata = RecordMetadata> = {
  /** The query results sorted by similarity */
  matches: Array<ScoredPineconeRecord<T>>;

  /**
   * The namespace that served the query. When the request named a namespace
   * alias, this is the alias's target namespace.
   */
  namespace: string;

  /** The usage information for the query operation. */
  usage?: OperationUsage;
};

export class QueryCommand<T extends RecordMetadata = RecordMetadata> {
  apiProvider: VectorOperationsProvider;
  namespace: string;

  constructor(apiProvider, namespace) {
    this.apiProvider = apiProvider;
    this.namespace = namespace;
  }

  validator = (options: QueryOptions) => {
    if (!options) {
      throw new PineconeArgumentError(
        'You must enter a query configuration object to query the index.',
      );
    }
    if (options && !options.topK) {
      throw new PineconeArgumentError(
        'You must enter an integer for the `topK` search results to be returned.',
      );
    }
    if (options && options.topK && options.topK < 1) {
      throw new PineconeArgumentError(
        '`topK` property must be greater than 0.',
      );
    }
    if (options && options.filter) {
      const keys = Object.keys(options.filter);
      if (keys.length === 0) {
        throw new PineconeArgumentError(
          'You must enter a `filter` object with at least one key-value pair.',
        );
      }
    }
    assertJsonFilter(options.filter, 'filter', 'query');
    if ('id' in options) {
      if (!options.id) {
        throw new PineconeArgumentError(
          'You must enter non-empty string for `id` to query by record ID.',
        );
      }
    }
    if ('vector' in options) {
      if (options.vector.length === 0) {
        throw new PineconeArgumentError(
          'You must enter an array of `RecordValues` in order to query by vector values.',
        );
      }
      assertFiniteValues(options.vector, 'vector', 'query');
    }
    if ('sparseVector' in options) {
      if (
        options.sparseVector?.indices.length === 0 ||
        options.sparseVector?.values.length === 0
      ) {
        throw new PineconeArgumentError(
          'You must enter a `RecordSparseValues` object with `indices` and `values` properties in order to query by' +
            ' sparse vector values.',
        );
      }
      assertFiniteValues(
        options.sparseVector?.values,
        'sparseVector.values',
        'query',
      );
    }
    if (options.scanFactor !== undefined) {
      if (options.scanFactor < 0.5 || options.scanFactor > 4) {
        throw new PineconeArgumentError(
          '`scanFactor` must be between 0.5 and 4 (inclusive).',
        );
      }
    }
    if (options.maxCandidates !== undefined) {
      if (options.maxCandidates < options.topK) {
        throw new PineconeArgumentError(
          '`maxCandidates` must be greater than or equal to `topK`.',
        );
      }
      if (options.maxCandidates > 100000) {
        throw new PineconeArgumentError(
          '`maxCandidates` must be less than or equal to 100000.',
        );
      }
    }
  };

  async run(query: QueryOptions): Promise<QueryResponse<T>> {
    this.validator(query);
    const namespace = query.namespace ?? this.namespace;
    const api = await this.apiProvider.provide();
    const results = await api.queryVectors({
      xPineconeApiVersion: X_PINECONE_API_VERSION,
      queryRequest: { ...query, namespace },
    });

    const matches = results.matches ? results.matches : [];

    return {
      matches: matches as Array<ScoredPineconeRecord<T>>,
      namespace: results.namespace ?? namespace,
      ...(results.usage && { usage: results.usage }),
    };
  }
}
