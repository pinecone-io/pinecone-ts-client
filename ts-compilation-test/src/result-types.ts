import type {
  BackupList,
  BackupScheduleHistoryList,
  BackupScheduleList,
  CollectionList,
  ImportModel,
  ImportValidationResult,
  IncompatibleBackup,
  IncompatibleBackupSchedule,
  IncompatibleCollection,
  IncompatibleIndex,
  IncompatibleRestoreJob,
  IndexList,
  NamespaceDescription,
  NamespaceDescriptionSchema,
  NamespaceDescriptionSchemaField,
  RestoreJobList,
  User,
  UserAccount,
} from '@pinecone-database/pinecone';

// Each root export must be the type a public result actually carries, so a
// consumer can name an element without indexing into the result type.
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
const same = <A, B>(proof: Same<A, B>): Same<A, B> => proof;

export const resultTypeExports = [
  same<IndexList['incompatibleIndexes'][number], IncompatibleIndex>(true),
  same<
    CollectionList['incompatibleCollections'][number],
    IncompatibleCollection
  >(true),
  same<BackupList['incompatibleData'][number], IncompatibleBackup>(true),
  same<
    BackupScheduleHistoryList['incompatibleData'][number],
    IncompatibleBackup
  >(true),
  same<
    BackupScheduleList['incompatibleData'][number],
    IncompatibleBackupSchedule
  >(true),
  same<RestoreJobList['incompatibleData'][number], IncompatibleRestoreJob>(
    true,
  ),
  same<NonNullable<NamespaceDescription['schema']>, NamespaceDescriptionSchema>(
    true,
  ),
  same<
    NamespaceDescriptionSchema['fields'][string],
    NamespaceDescriptionSchemaField
  >(true),
  same<NonNullable<ImportModel['validationResult']>, ImportValidationResult>(
    true,
  ),
  same<NonNullable<User['accounts']>[number], UserAccount>(true),
];
