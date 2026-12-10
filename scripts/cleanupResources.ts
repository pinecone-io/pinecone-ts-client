import dotenv from 'dotenv';
import { Pinecone } from '../dist';

dotenv.config();

for (const envVar of ['PINECONE_API_KEY']) {
  if (!process.env[envVar]) {
    console.warn(`WARNING Missing environment variable ${envVar} in .env file`);
  } else {
    console.log(`INFO Found environment variable ${envVar} in .env file`);
  }
}

// Helper function to safely delete a resource with error handling
async function safeDelete(
  deleteOperation: () => Promise<any>,
  resourceType: string,
  resourceName: string,
): Promise<void> {
  try {
    await deleteOperation();
    console.log(`✓ Successfully deleted ${resourceType} ${resourceName}`);
  } catch (error) {
    console.error(
      `✗ Failed to delete ${resourceType} ${resourceName}:`,
      error instanceof Error ? error.message : String(error),
    );
  }
}

(async () => {
  const p = new Pinecone();

  // Delete collections
  console.log('\n--- Cleaning up collections ---');
  const collectionList = await p.collections.list();
  // Collections this API version can't represent still block a project
  // delete, and deleting them by name works.
  const collectionNames = [
    ...(collectionList.collections ?? []).map((c) => c.name),
    ...collectionList.incompatibleCollections.map((c) => c.name),
  ];
  if (collectionNames.length > 0) {
    for (const name of collectionNames) {
      console.log(`Attempting to delete collection ${name}...`);
      await safeDelete(() => p.collections.delete(name), 'collection', name);
    }
  } else {
    console.log('No collections found to delete');
  }

  // Delete indexes
  console.log('\n--- Cleaning up indexes ---');
  const response = await p.indexes.list();
  if (response.indexes) {
    for (const index of response.indexes) {
      console.log(`Processing index ${index.name}...`);

      if (index.deletionProtection === 'enabled') {
        console.log(
          `Changing deletionProtection status for index ${index.name}...`,
        );
        try {
          await p.indexes.configure(index.name, {
            deletionProtection: 'disabled',
          });
          console.log(
            `✓ Successfully disabled deletion protection for index ${index.name}`,
          );

          // Wait for the configuration change to take effect
          console.log(
            'Waiting 5 seconds for deletion protection change to take effect...',
          );
          await new Promise((resolve) => setTimeout(resolve, 5000));
        } catch (error) {
          console.error(
            `✗ Failed to disable deletion protection for index ${index.name}:`,
            error instanceof Error ? error.message : String(error),
          );
          continue; // Skip this index if we can't disable deletion protection
        }
      }

      await safeDelete(() => p.indexes.delete(index.name), 'index', index.name);
    }
  }
  for (const entry of response.incompatibleIndexes) {
    console.log(`Attempting to delete incompatible index ${entry.name}...`);
    await safeDelete(() => p.indexes.delete(entry.name), 'index', entry.name);
  }
  if (!response.indexes?.length && !response.incompatibleIndexes.length) {
    console.log('No indexes found to delete');
  }

  // Delete assistants
  console.log('\n--- Cleaning up assistants ---');
  const assistants = await p.assistants.list();
  if (assistants.assistants && assistants.assistants.length > 0) {
    for (const assistant of assistants.assistants) {
      console.log(`Attempting to delete assistant ${assistant.name}...`);
      await safeDelete(
        () => p.assistants.delete(assistant.name),
        'assistant',
        assistant.name,
      );
    }
  } else {
    console.log('No assistants found to delete');
  }

  // Delete backups
  console.log('\n--- Cleaning up backups ---');
  // A page can be short or empty while `pagination.next` is set, so read
  // every page before deleting anything.
  const backupIds: string[] = [];
  let paginationToken: string | undefined;
  do {
    const page = await p.backups.list({ paginationToken });
    backupIds.push(
      ...(page.data ?? []).map((backup) => backup.backupId),
      ...page.incompatibleData.map((entry) => entry.backupId),
    );
    paginationToken = page.pagination?.next;
  } while (paginationToken);
  if (backupIds.length > 0) {
    for (const backupId of backupIds) {
      console.log(`Attempting to delete backup ${backupId}...`);
      await safeDelete(() => p.backups.delete(backupId), 'backup', backupId);
    }
  } else {
    console.log('No backups found to delete');
  }

  console.log('\n--- Cleanup process completed ---');
  process.exit(0);
})().catch((error) => {
  console.error(
    'Fatal error during cleanup process:',
    error instanceof Error ? error.message : String(error),
  );
  process.exit(1);
});
