import {
  NamespaceAliasDescription,
  X_PINECONE_API_VERSION,
} from '../../pinecone-generated-ts-fetch/db_data';
import { NamespaceOperationsProvider } from './namespacesOperationsProvider';
import { validateAliasName } from './namespaceAliasValidation';
import { decodeAliasDescription } from './namespaceAliasDecode';

export const describeNamespaceAlias = (
  apiProvider: NamespaceOperationsProvider,
) => {
  return async (name: string): Promise<NamespaceAliasDescription> => {
    validateAliasName(name, 'describe');

    const api = await apiProvider.provideAliases();
    const response = await api.describeNamespaceAliasRaw({
      aliasName: name,
      xPineconeApiVersion: X_PINECONE_API_VERSION,
    });
    return await decodeAliasDescription('namespaceAliases.describe', response);
  };
};
