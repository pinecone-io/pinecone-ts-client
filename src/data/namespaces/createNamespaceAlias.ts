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

/** Options for creating a namespace alias. */
export interface CreateNamespaceAliasOptions {
  /** The name of the alias to create, such as `products`. */
  name: string;
  /**
   * The namespace the alias resolves to, such as `products-2026-10`. Use `__default__` for the
   * default namespace.
   */
  targetNamespace: string;
}

export const createNamespaceAlias = (
  apiProvider: NamespaceOperationsProvider,
) => {
  return async (
    options: CreateNamespaceAliasOptions,
  ): Promise<NamespaceAliasDescription> => {
    validateAliasName(options?.name, 'create');
    validateTargetNamespace(options.targetNamespace, 'create');

    const api = await apiProvider.provideAliases();
    const response = await api.createNamespaceAliasRaw({
      createNamespaceAliasRequest: {
        name: options.name,
        targetNamespace: options.targetNamespace,
      },
      xPineconeApiVersion: X_PINECONE_API_VERSION,
    });
    return await decodeAliasDescription('namespaceAliases.create', response);
  };
};
