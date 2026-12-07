import { X_PINECONE_API_VERSION } from '../../pinecone-generated-ts-fetch/db_data';
import { NamespaceOperationsProvider } from './namespacesOperationsProvider';
import { validateAliasName } from './namespaceAliasValidation';

export const deleteNamespaceAlias = (
  apiProvider: NamespaceOperationsProvider,
) => {
  return async (name: string): Promise<void> => {
    validateAliasName(name, 'delete');

    const api = await apiProvider.provideAliases();
    await api.deleteNamespaceAlias({
      aliasName: name,
      xPineconeApiVersion: X_PINECONE_API_VERSION,
    });
  };
};
