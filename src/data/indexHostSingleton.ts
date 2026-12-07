import type { PineconeConfiguration } from './vectors/types';
import type { IndexName } from '../control/types';
import { indexOperationsBuilder } from '../control/indexOperationsBuilder';
import { describeIndex } from '../control/indexes/describeIndex';
import {
  ErrorReason,
  PineconeApiError,
  PineconeUnableToResolveHostError,
} from '../errors';
import { normalizeUrl } from '../utils';

// An index this API version can't describe is still served by the data plane,
// but its list entry carries no host, so the host has to come from the caller.
const withHostHint = (error: unknown, indexName: IndexName): unknown => {
  if (
    error instanceof PineconeApiError &&
    error.reason === ErrorReason.RESOURCE_INCOMPATIBLE_WITH_API_VERSION
  ) {
    error.message =
      `${error.message} This API version can't look up the host of index ` +
      `'${indexName}', so pass the host yourself: ` +
      `pc.index({ name: '${indexName}', host: '<index host>' }).`;
  }
  return error;
};

// We use describeIndex to retrieve the data plane url (host) for a given API key
// and index. We only ever want to call describeIndex a maximum of once per API key
// and index, so we cache them in a singleton for reuse.
export const IndexHostSingleton = (function () {
  const hostUrls = {}; // map of apiKey-indexName to hostUrl

  const _describeIndex = async (
    config: PineconeConfiguration,
    indexName: IndexName,
  ): Promise<string> => {
    const indexOperationsApi = indexOperationsBuilder(config);
    const describeResponse = await describeIndex(
      indexOperationsApi,
      indexName,
    ).catch((error: unknown) => {
      throw withHostHint(error, indexName);
    });
    const host = describeResponse.host;
    const privateHost = describeResponse.privateHost;

    if (!host) {
      // Generally, middleware will handle most errors from the call itself such as index not found, etc
      // However, we need to explicitly handle the optionality of status.host
      throw new PineconeUnableToResolveHostError(
        'The HTTP call succeeded but the host URL could not be resolved. Please make sure the index exists and is in a ready state.',
      );
    } else {
      return privateHost || host;
    }
  };

  const _key = (config: PineconeConfiguration, indexName: string) =>
    `${config.apiKey}-${indexName}`;

  const singleton = {
    getHostUrl: async (config: PineconeConfiguration, indexName: IndexName) => {
      const cacheKey = _key(config, indexName);
      if (cacheKey in hostUrls) {
        return hostUrls[cacheKey];
      } else {
        const hostUrl = await _describeIndex(config, indexName);
        singleton._set(config, indexName, hostUrl);

        if (!hostUrls[cacheKey]) {
          throw new PineconeUnableToResolveHostError(
            `Could not get host for index: ${indexName}. Call describeIndex('${indexName}') to check the current status.`,
          );
        }
        return hostUrls[cacheKey];
      }
    },

    _reset: () => {
      for (const key of Object.keys(hostUrls)) {
        delete hostUrls[key];
      }
    },

    _set: (
      config: PineconeConfiguration,
      indexName: IndexName,
      hostUrl: string,
    ) => {
      const normalizedHostUrl = normalizeUrl(hostUrl);
      // prevent adding an empty hostUrl to the cache
      if (!normalizedHostUrl) {
        return;
      }

      const cacheKey = _key(config, indexName);
      hostUrls[cacheKey] = normalizedHostUrl;
    },

    _delete: (config: PineconeConfiguration, indexName: IndexName) => {
      const cacheKey = _key(config, indexName);
      delete hostUrls[cacheKey];
    },
  };

  return singleton;
})();
