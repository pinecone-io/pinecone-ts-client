import {
  X_PINECONE_API_VERSION,
  OperationModel,
} from '../../pinecone-generated-ts-fetch/assistant_data';
import { AsstDataOperationsProvider } from './asstDataOperationsProvider';
import {
  handleApiError,
  PineconeArgumentError,
  PineconeNotFoundError,
} from '../../errors';

/**
 * Deletes a file uploaded to an Assistant by ID.
 *
 * @example
 * ```typescript
 * import { Pinecone } from '@pinecone-database/pinecone';
 * const pc = new Pinecone();
 * const assistantName = 'test1';
 * const assistant = pc.assistant({ name: assistantName });
 * const files = await assistant.listFiles();
 * if (files.files) {
 *    const fileId = files.files[0].id;
 *    await assistant.deleteFile(fileId);
 *  }
 * ```
 *
 * This is an asynchronous operation; the returned {@link OperationModel} can be
 * polled for completion via the assistant's `describeOperation` method.
 *
 * @param assistantName - The name of the Assistant to delete the file from.
 * @param api - The Pinecone API object.
 */
export const deleteFile = (
  assistantName: string,
  apiProvider: AsstDataOperationsProvider,
) => {
  return async (fileId: string): Promise<OperationModel> => {
    if (!fileId) {
      throw new PineconeArgumentError(
        'You must pass the fileId of a file to delete.',
      );
    }
    const api = await apiProvider.provideData();
    const response = await api.deleteFileRaw({
      assistantName: assistantName,
      assistantFileId: fileId,
      xPineconeApiVersion: X_PINECONE_API_VERSION,
    });
    // A file that's already gone can return 204 with no operation to decode.
    if (response.raw.status === 204) {
      throw new PineconeNotFoundError({
        status: response.raw.status,
        message: `File '${fileId}' does not exist in assistant '${assistantName}'.`,
      });
    }
    try {
      return await response.value();
    } catch (e) {
      const url =
        response.raw.url ||
        `${await apiProvider.provideHostUrl()}/files/${encodeURIComponent(assistantName)}/${encodeURIComponent(fileId)}`;
      throw await handleApiError(e, undefined, url);
    }
  };
};
