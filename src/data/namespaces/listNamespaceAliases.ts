import {
  ListNamespaceAliasesResult,
  X_PINECONE_API_VERSION,
} from '../../pinecone-generated-ts-fetch/db_data';
import { NamespaceOperationsProvider } from './namespacesOperationsProvider';
import { PineconeArgumentError } from '../../errors';
import { decodeAliasList } from './namespaceAliasDecode';

/** Options for listing namespace aliases in an index. */
export interface ListNamespaceAliasesOptions {
  /** (Optional) Max number of aliases to return per page, as a positive integer. The server sets the upper bound. */
  limit?: number;
  /** (Optional) Pagination token to continue a previous listing operation. */
  paginationToken?: string;
  /** (Optional) Return only aliases whose names start with this prefix. */
  prefix?: string;
  /** (Optional) Return only aliases that resolve to this namespace. */
  targetNamespace?: string;
}

export const listNamespaceAliases = (
  apiProvider: NamespaceOperationsProvider,
) => {
  return async (
    options?: ListNamespaceAliasesOptions,
  ): Promise<ListNamespaceAliasesResult> => {
    // Only the shape is checked; the server enforces the allowed range.
    const limit = options?.limit;
    if (limit !== undefined && (!Number.isInteger(limit) || limit < 1)) {
      throw new PineconeArgumentError(
        `\`limit\` must be a positive integer, such as 50. Received: ${String(limit)}.`,
      );
    }

    const api = await apiProvider.provideAliases();
    const response = await api.listNamespaceAliasesRaw({
      xPineconeApiVersion: X_PINECONE_API_VERSION,
      limit,
      paginationToken: options?.paginationToken,
      prefix: options?.prefix,
      targetNamespace: options?.targetNamespace,
    });
    return await decodeAliasList('namespaceAliases.list', response);
  };
};
