import { decorateModelInfoList, type ModelInfoList } from './modelInfo';
import {
  ModelInfoSupportedParameter,
  InferenceApi,
  X_PINECONE_API_VERSION,
} from '../pinecone-generated-ts-fetch/inference';

/** One allowed value of a model parameter. */
export type ModelInfoSupportedParameterAllowedValuesInner = NonNullable<
  ModelInfoSupportedParameter['allowedValues']
>[number];

/** The default value of a model parameter. */
export type ModelInfoSupportedParameterDefault =
  ModelInfoSupportedParameter['_default'];

/**
 * The options for listing models.
 *
 * @example
 * ```typescript
 * import type { ListModelsOptions } from '@pinecone-database/pinecone';
 * const options: ListModelsOptions = { type: 'embed', vectorType: 'dense' };
 * ```
 */
export interface ListModelsOptions {
  /**
   * Filter to limit the models returned. ('embed' or 'rerank')
   */
  type?: string;
  /**
   * Filter embedding models by vector type ('dense' or 'sparse'). Only relevant when type is 'embed'.
   */
  vectorType?: string;
  /**
   * Filter models by a kind of input they accept, such as 'text', 'image', or 'pdf'.
   * More values may be added, so any string is accepted.
   */
  modality?: string;
}

export const listModels = (infApi: InferenceApi) => {
  return async (options?: ListModelsOptions): Promise<ModelInfoList> => {
    return decorateModelInfoList(
      await infApi.listModels({
        ...options,
        xPineconeApiVersion: X_PINECONE_API_VERSION,
      }),
    );
  };
};
