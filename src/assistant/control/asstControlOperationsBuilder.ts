import { withoutContentType } from '../../utils/additionalHeaders';
import { redactApiKey } from '../../utils/redactApiKey';
import type { PineconeConfiguration } from '../../data';
import {
  ManageAssistantsApi as ManageAssistantsControlApi,
  Configuration,
  type ConfigurationParameters as AssistantOperationsApiConfigurationParameters,
  X_PINECONE_API_VERSION,
} from '../../pinecone-generated-ts-fetch/assistant_control';
import {
  buildUserAgent,
  getFetch,
  normalizeUrl,
  queryParamsStringify,
} from '../../utils';
import { createMiddlewareArray } from '../../utils/middleware';
import { withApiErrorHandling } from '../../errors/handling';

export const asstControlOperationsBuilder = (
  config: PineconeConfiguration,
): ManageAssistantsControlApi => {
  const { apiKey } = config;
  const controllerPath =
    normalizeUrl(config.controllerHostUrl) ||
    'https://api.pinecone.io/assistant';
  const headers = withoutContentType(config.additionalHeaders);
  const apiConfig: AssistantOperationsApiConfigurationParameters = {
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
    new ManageAssistantsControlApi(new Configuration(redactApiKey(apiConfig))),
  );
};
