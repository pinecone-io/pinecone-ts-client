import { withoutContentType } from '../utils/additionalHeaders';
import { redactApiKey } from '../utils/redactApiKey';
import type { PineconeConfiguration } from '../data';
import {
  InferenceApi,
  Configuration,
  type ConfigurationParameters as IndexOperationsApiConfigurationParameters,
  X_PINECONE_API_VERSION,
} from '../pinecone-generated-ts-fetch/inference';
import {
  buildUserAgent,
  getFetch,
  normalizeUrl,
  queryParamsStringify,
} from '../utils';
import { createMiddlewareArray } from '../utils/middleware';
import { withApiErrorHandling } from '../errors/handling';

export const inferenceOperationsBuilder = (
  config: PineconeConfiguration,
): InferenceApi => {
  const { apiKey } = config;
  const controllerPath =
    normalizeUrl(config.controllerHostUrl) || 'https://api.pinecone.io';
  const headers = withoutContentType(config.additionalHeaders);
  const apiConfig: IndexOperationsApiConfigurationParameters = {
    basePath: controllerPath,
    apiKey,
    queryParamsStringify,
    headers: {
      'User-Agent': buildUserAgent(config),
      'X-Pinecone-Api-Version': X_PINECONE_API_VERSION,
      ...headers,
    },
    fetchApi: getFetch(config),
    middleware: createMiddlewareArray(headers),
  };

  return withApiErrorHandling(
    new InferenceApi(new Configuration(redactApiKey(apiConfig))),
  );
};
