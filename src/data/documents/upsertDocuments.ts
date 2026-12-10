import type {
  DocumentOperationsApi,
  UpsertDocumentsRequest,
  UpsertDocumentsResult as UpsertDocumentsResponse,
} from '../../pinecone-generated-ts-fetch/db_data';
import { X_PINECONE_API_VERSION } from '../../pinecone-generated-ts-fetch/db_data';
import { PineconeArgumentError } from '../../errors';
import { handleApiError } from '../../errors/handling';
import { assertJsonFields } from '../jsonValues';

export type {
  DocumentRecord,
  UpsertDocumentsRequest as UpsertDocumentsOptions,
  UpsertDocumentsResult as UpsertDocumentsResponse,
  DocumentWriteUsage,
} from '../../pinecone-generated-ts-fetch/db_data';

export const upsertDocuments = async (
  api: DocumentOperationsApi,
  namespace: string,
  options: UpsertDocumentsRequest,
): Promise<UpsertDocumentsResponse> => {
  if (!options.documents || options.documents.length === 0) {
    throw new PineconeArgumentError(
      'You must pass a non-empty `documents` array to upsertDocuments.',
    );
  }
  assertJsonFields(options.documents, 'documents', 'upsertDocuments');
  try {
    return await api.upsertDocuments({
      namespace,
      upsertDocumentsRequest: options,
      xPineconeApiVersion: X_PINECONE_API_VERSION,
    });
  } catch (e) {
    throw await handleApiError(
      e,
      async (_, rawMessageText) =>
        `Error upserting documents into namespace ${namespace}: ${rawMessageText}`,
    );
  }
};
