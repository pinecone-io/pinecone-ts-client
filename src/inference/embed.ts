import {
  Embedding,
  EmbeddingsList,
  X_PINECONE_API_VERSION,
  EmbedRequestInputsInner,
  InferenceApi,
} from '../pinecone-generated-ts-fetch/inference';

/**
 * A dense embedding: an {@link Embedding} whose `vectorType` is `dense`.
 */
export interface DenseEmbedding extends Pick<Embedding, 'vectorType'> {
  /** The dense embedding values. */
  values: Array<number>;
}

/**
 * A sparse embedding: an {@link Embedding} whose `vectorType` is `sparse`.
 */
export interface SparseEmbedding extends Pick<
  Embedding,
  'vectorType' | 'sparseTokens'
> {
  /** The sparse embedding values. */
  sparseValues: Array<number>;
  /** The sparse embedding indices. */
  sparseIndices: Array<number>;
}

/**
 * Options for generating embeddings.
 *
 * @example
 * ```typescript
 * import type { EmbedOptions } from '@pinecone-database/pinecone';
 * const options: EmbedOptions = {
 *   model: 'multilingual-e5-large',
 *   inputs: ['How do I return an order?'],
 *   parameters: { inputType: 'query' },
 * };
 * ```
 */
export interface EmbedOptions {
  /**
   * The [model](https://docs.pinecone.io/guides/index-data/create-an-index#embedding-models) to use for embedding generation.
   */
  model: string;

  /**
   * List of inputs to generate embeddings for.
   */
  inputs: Array<string>;

  /**
   * Additional model-specific parameters. Refer to the [model guide](https://docs.pinecone.io/guides/index-data/create-an-index#embedding-models) for available model parameters.
   *
   * As a convenience, `inputType` is automatically converted to the API's
   * `input_type` parameter. All other parameters are passed through unchanged,
   * so they must use the model's documented (snake_case) parameter names.
   */
  parameters?: Record<string, string>;
}

export const embed = (infApi: InferenceApi) => {
  return async (options: EmbedOptions): Promise<EmbeddingsList> => {
    const typedAndFormattedInputs: Array<EmbedRequestInputsInner> =
      options.inputs.map((str) => {
        return { text: str };
      });
    const params = options.parameters ? { ...options.parameters } : undefined;
    if (params && params.inputType) {
      // Rename `inputType` to `input_type`
      params.input_type = params.inputType;
      delete params.inputType;
    }

    return await infApi.embed({
      embedRequest: {
        model: options.model,
        inputs: typedAndFormattedInputs,
        parameters: params,
      },
      xPineconeApiVersion: X_PINECONE_API_VERSION,
    });
  };
};
