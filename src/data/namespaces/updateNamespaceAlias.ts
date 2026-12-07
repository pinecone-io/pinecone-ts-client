import {
  NamespaceAliasDescription,
  X_PINECONE_API_VERSION,
} from '../../pinecone-generated-ts-fetch/db_data';
import { NamespaceOperationsProvider } from './namespacesOperationsProvider';
import {
  validateAliasName,
  validateTargetNamespace,
} from './namespaceAliasValidation';
import { decodeAliasDescription } from './namespaceAliasDecode';

/** Options for updating a namespace alias to point at a different namespace. */
export interface UpdateNamespaceAliasOptions {
  /** The name of the alias to update, such as `products`. */
  name: string;
  /**
   * The namespace the alias resolves to after the update, such as `products-2026-11`. Use
   * `__default__` for the default namespace.
   */
  targetNamespace: string;
}

export const updateNamespaceAlias = (
  apiProvider: NamespaceOperationsProvider,
) => {
  return async (
    options: UpdateNamespaceAliasOptions,
  ): Promise<NamespaceAliasDescription> => {
    validateAliasName(options?.name, 'update');
    validateTargetNamespace(options.targetNamespace, 'update');

    const api = await apiProvider.provideAliases();
    const response = await api.repointNamespaceAliasRaw({
      aliasName: options.name,
      repointNamespaceAliasRequest: {
        targetNamespace: options.targetNamespace,
      },
      xPineconeApiVersion: X_PINECONE_API_VERSION,
    });
    return await decodeAliasDescription('namespaceAliases.update', response);
  };
};
