import type { ManageIndexesApi } from '../../pinecone-generated-ts-fetch/db_control';
import type { BackupList } from './listIndexBackups';
import { X_PINECONE_API_VERSION } from '../../pinecone-generated-ts-fetch/db_control';
import { handleApiError } from '../../errors/handling';
import { withIncompatibleResources } from '../incompatibleResources';

/**
 * Options for listing all backups in a project.
 *
 */
export interface ListProjectBackupsOptions {
  /** Maximum number of results per page. Omit to use the service default. */
  limit?: number;
  /** Pagination token from a prior response to retrieve the next page. */
  paginationToken?: string;
}

/**
 * Lists all backups across every index in the project.
 *
 * @see [Backups](https://docs.pinecone.io/guides/indexes/backups-overview)
 */
export async function listProjectBackups(
  api: ManageIndexesApi,
  options: ListProjectBackupsOptions = {},
): Promise<BackupList> {
  try {
    return withIncompatibleResources(
      (await api.listProjectBackups({
        limit: options.limit,
        paginationToken: options.paginationToken,
        xPineconeApiVersion: X_PINECONE_API_VERSION,
      })) as BackupList,
      {
        label: 'BackupList',
        kind: 'backups',
        itemsField: 'data',
        incompatibleField: 'incompatibleData',
        idField: 'backupId',
      },
    );
  } catch (e) {
    throw await handleApiError(
      e,
      async (_, rawMessageText) =>
        `Error listing project backups: ${rawMessageText}`,
    );
  }
}
