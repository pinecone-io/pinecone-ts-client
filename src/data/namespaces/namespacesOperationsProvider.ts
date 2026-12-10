import { withoutContentType } from '../../utils/additionalHeaders';
import { redactApiKey } from '../../utils/redactApiKey';
import type { PineconeConfiguration } from '../vectors/types';
import type { HTTPHeaders } from '../../pinecone-generated-ts-fetch/db_data';
import {
  Configuration,
  ConfigurationParameters,
  NamespaceAliasOperationsApi,
  NamespaceOperationsApi,
  X_PINECONE_API_VERSION,
} from '../../pinecone-generated-ts-fetch/db_data';
import {
  buildUserAgent,
  getFetch,
  normalizeUrl,
  queryParamsStringify,
} from '../../utils';
import { IndexHostSingleton } from '../indexHostSingleton';
import { createMiddlewareArray } from '../../utils/middleware';
import { PineconeArgumentError } from '../../errors';
import { withApiErrorHandling } from '../../errors/handling';

export class NamespaceOperationsProvider {
  private readonly config: PineconeConfiguration;
  private readonly indexName?: string;
  private indexHostUrl?: string;
  private namespaceOperations?: NamespaceOperationsApi;
  private namespaceAliasOperations?: NamespaceAliasOperationsApi;
  private readonly additionalHeaders?: HTTPHeaders;

  constructor(
    config: PineconeConfiguration,
    indexName?: string,
    indexHostUrl?: string,
    additionalHeaders?: HTTPHeaders,
  ) {
    this.config = config;
    this.indexName = indexName;
    this.indexHostUrl = normalizeUrl(indexHostUrl);
    this.additionalHeaders = additionalHeaders;
  }

  async provide() {
    if (this.namespaceOperations) {
      return this.namespaceOperations;
    }

    await this.resolveHostUrl();
    this.namespaceOperations = this.buildNamespaceOperationsConfig();
    return this.namespaceOperations;
  }

  async provideAliases() {
    if (this.namespaceAliasOperations) {
      return this.namespaceAliasOperations;
    }

    await this.resolveHostUrl();
    this.namespaceAliasOperations = withApiErrorHandling(
      new NamespaceAliasOperationsApi(this.buildConfiguration()),
    );
    return this.namespaceAliasOperations;
  }

  buildNamespaceOperationsConfig() {
    return withApiErrorHandling(
      new NamespaceOperationsApi(this.buildConfiguration()),
    );
  }

  // A manually passed indexHostUrl wins; otherwise the host is resolved once
  // through IndexHostSingleton and shared by both namespace APIs.
  private async resolveHostUrl() {
    if (this.indexHostUrl) {
      return;
    }
    if (!this.indexName) {
      throw new PineconeArgumentError(
        'Either indexName or indexHostUrl must be provided to NamespaceOperationsProvider',
      );
    }
    this.indexHostUrl = await IndexHostSingleton.getHostUrl(
      this.config,
      this.indexName,
    );
  }

  private buildConfiguration() {
    const headers = withoutContentType(this.additionalHeaders);

    const indexConfigurationParameters: ConfigurationParameters = {
      basePath: this.indexHostUrl,
      apiKey: this.config.apiKey,
      queryParamsStringify,
      headers: {
        'User-Agent': buildUserAgent(this.config),
        'X-Pinecone-Api-Version': X_PINECONE_API_VERSION,
        ...headers,
      },
      fetchApi: getFetch(this.config),
      middleware: createMiddlewareArray(headers),
    };

    return new Configuration(redactApiKey(indexConfigurationParameters));
  }
}
