# v10 Migration Guide

v10 moves the SDK to Pinecone API version `2026-10`. Every request it sends carries
`X-Pinecone-Api-Version: 2026-10`, including Assistant, inference, and `AdminClient`
requests. The version adds replica autoscaling for dedicated read
capacity, and list responses now report the indexes, collections, backups, restore jobs, and
backup schedules that use features `2026-10` can't represent.

Most code upgrades without edits. Nothing was removed from the package root, and the v9
compatibility delegates (`pc.createIndex`, `pc.Index`, the flat vector methods) are still
there. What can break:

- Strict TypeScript that assigns a few response fields to non-null types, or builds them as
  fixtures: some fields became nullable or required. See
  [Some response fields are now nullable or required](#some-response-fields-are-now-nullable-or-required).
- Code that catches errors by class or compares error messages as strings, because some
  failures raise a different class. See [5xx errors with retries off](#5xx-errors-with-retries-off),
  [Server errors follow 2026-10](#server-errors-follow-2026-10),
  [List calls can leave items out](#list-calls-can-leave-items-out),
  [Values this SDK version doesn't know are kept, not thrown](#values-this-sdk-version-doesnt-know-are-kept-not-thrown),
  and [Error text changes](#error-text-changes).
- Deep imports from the generated client can break because v10 renames models and removes
  helpers. This includes document responses (`*Response` to `*Result`),
  `ConvertIndexResponse`, namespace and full-text search response models, the Assistant list
  and update responses, the index schema field models, and the inference embedding and model
  parameter models. Import types from the package root, which keeps the v9 names.
- Strict TypeScript that reads `readCapacity.dedicated.manual.shards` or the deprecated
  `spec.serverless.readCapacity` without a guard: both can now be `undefined`. See
  [Shards moved out of the manual scaling block](#shards-moved-out-of-the-manual-scaling-block)
  and [Legacy `spec.*.readCapacity` can be `undefined`](#legacy-spec-read-capacity-can-be-undefined).
- Code that passes an empty `readCapacity: {}`, which now throws. See
  [An empty `readCapacity` is rejected](#an-empty-read-capacity-is-rejected).
- Code that puts a value JSON can't carry, such as `undefined` in a filter, `NaN` in vector
  values, or a `Date` in a document field: these now throw before the request is sent. See
  [Values that cannot be sent as JSON are rejected](#values-that-cannot-be-sent-as-json-are-rejected).
- Functions typed `Promise<void>` that return `index.update(...)`: it now resolves to
  `UpdateResponse`. See
  [`index.update` resolves to `UpdateResponse`](#index-update-resolves-to-update-response).
- Code that compares a query result's `namespace` to `'__default__'` or to an alias name:
  `index.query` now reports the namespace the server says served it. See
  [`index.query` reports the namespace that served it](#index-query-reports-the-namespace-that-served-it).

Most of the [Behavior changes](#behavior-changes) compile unchanged, so the compiler won't
point you to them. Error handling is the part most likely to need a look, because some
failures now raise a different class.

To upgrade the package before your code is ready for
`2026-10`, see
[Staying on API version 2026-07 for now](#staying-on-api-version-2026-07-for-now).

If you use dedicated read capacity, read
[Describing an autoscaled index](#describing-an-autoscaled-index) and
[Server errors follow 2026-10](#server-errors-follow-2026-10) first. If you count or
inventory indexes, collections, backups, restore jobs, or backup schedules, read
[List calls can leave items out](#list-calls-can-leave-items-out).

## Upgrade the package

```sh
npm install @pinecone-database/pinecone@^10
```

v10 needs Node.js 22 or later, as v9 did.

### Staying on API version 2026-07 for now

To move to v10 now and keep some calls on `2026-07` while you update code, pin the version on
a client through `additionalHeaders`. Every request that client sends carries the pinned
version:

```typescript
import { Pinecone } from '@pinecone-database/pinecone';

const pc2026_07 = new Pinecone({
  apiKey: process.env.PINECONE_API_KEY ?? '',
  additionalHeaders: { 'X-Pinecone-Api-Version': '2026-07' },
});

const index = await pc2026_07.indexes.describe('my-index');
console.log(index.name);
```

Passing options turns off reading `PINECONE_API_KEY` from the environment, so pass `apiKey`
too. The header name must match exactly; see
[`additionalHeaders` can now pin the API version](./v9-migration.md#can-now-pin-the-api-version)
in the v9 guide for the matching rules.

v10 builds requests and reads responses for
`2026-10`. For example, it sends the shard count as `dedicated.shards`, the `2026-10` field.
Keep a pinned client scoped to the calls that need the older version.

## What's new: replica autoscaling

Dedicated read capacity can now scale its replicas automatically. Set `scaling: 'Auto'` with
`auto: { minReplicas, maxReplicas }`, and Pinecone keeps the number of replicas per shard
between those bounds as load changes. It works with `pc.indexes.create`,
`pc.indexes.createForModel`, `pc.backups.createIndex`, and `pc.indexes.configure`:

```typescript
import { Pinecone } from '@pinecone-database/pinecone';

const pc = new Pinecone();

await pc.indexes.configure('dedicated-index', {
  readCapacity: {
    mode: 'Dedicated',
    dedicated: { scaling: 'Auto', auto: { minReplicas: 1, maxReplicas: 4 } },
  },
});
```

Replica autoscaling is in private preview, available on request: ask
[Pinecone support](https://docs.pinecone.io/troubleshooting/contact-support) to enable it for
your organization. For other organizations, a request with `scaling: 'Auto'` raises
`PineconeBadRequestError`. See
[Autoscale replicas](../index-management/serverless-indexes.md#autoscale-replicas) in the
serverless indexes guide.

Also new in v10:

- Each HTTP error class has a numeric `status` from the response. Use it to distinguish a
  400 from a 403, since both raise `PineconeBadRequestError`.
- `PineconeMaxRetriesExceededError` has `status` when the last attempt received a response.
- `Errors.PineconeResponseParsingError`, a subclass of `PineconeUnexpectedResponseError`, for a
  success response the SDK can't decode. See
  [Values this SDK version doesn't know are kept, not thrown](#values-this-sdk-version-doesnt-know-are-kept-not-thrown).
- **Incompatible resources in list results.** `incompatibleIndexes`,
  `incompatibleCollections`, and `incompatibleData` name what a list left out. See
  [List calls can leave items out](#list-calls-can-leave-items-out).
- **Shard count on the dedicated block.** Read capacity responses report the shard count as
  `readCapacity.dedicated.shards`. See
  [Shards moved out of the manual scaling block](#shards-moved-out-of-the-manual-scaling-block).
- **`modalities` on hosted model info.** It lists the input kinds a model accepts, such as
  `"text"` and `"image"`. `pc.inference.listModels({ modality: 'image' })` lists only the
  models that accept that kind of input.
- `admin.users.describe` and `admin.users.list` include login accounts under `accounts`.
  API keys include `createdAt`, and `AdminErrorResponseError` includes `reason`.
- Every HTTP error class extends `Errors.PineconeApiError`, which adds `code`, `reason`,
  and `details` from the response body. Each field is `undefined` if the response omits it.
  - The class follows the HTTP status and `code` follows the API. A 400 with `code`
    `FAILED_PRECONDITION` is a `PineconeBadRequestError`, and a 412 is a
    `PineconeFailedPreconditionError`. Branch on `code` or `reason` when the cause matters.
  - `code` is the API error code, such as `NOT_FOUND` or `ABORTED`. For vector, namespace,
    and bulk import errors, it names the gRPC status code, such as `INVALID_ARGUMENT`.
  - Pinecone sets `reason` and `details` on some errors. Fall back to `code` if the response
    omits them.
  - `Errors.ErrorReason` lists the reasons this SDK version knows:
    `RESOURCE_INCOMPATIBLE_WITH_API_VERSION`, `TOO_MANY_DOCUMENTS`, `RATE_LIMIT_EXCEEDED`, and
    `MONTHLY_LIMIT_EXCEEDED`, plus the namespace alias reasons `NAME_IN_USE_BY_ALIAS`,
    `NAMESPACE_TARGETED_BY_ALIAS`, `NAMESPACE_OPERATION_ON_ALIAS`, `WRITE_TO_ALIAS`,
    `ALIAS_ALREADY_EXISTS`, and `ALIAS_NAME_INVALID`.

## Behavior changes

Most of these change only what happens at run time, so the compiler won't flag code that
relies on the old behavior. The sections on shards, `modality`, nullable or required fields,
`index.update`, and the legacy `spec.*.readCapacity` also change types, and say which code
stops compiling.

### List calls can leave items out

An index that uses a feature `2026-10` can't represent isn't in the `indexes` array of
`pc.indexes.list()`, and nothing throws. The same goes for collections. Backup, restore-job,
and backup-schedule lists leave such an item out of `data`. Each list result reports what it
left out:

| Call                                            | Left-out items in                            |
| ----------------------------------------------- | -------------------------------------------- |
| `pc.indexes.list()`                             | `incompatibleIndexes` (each has `name`)      |
| `pc.collections.list()`                         | `incompatibleCollections` (each has `name`)  |
| `pc.backups.list()`, `pc.backups.listByIndex()` | `incompatibleData` (each has `backupId`)     |
| `pc.restoreJobs.list()`                         | `incompatibleData` (each has `restoreJobId`) |
| `pc.backupSchedules.list()`                     | `incompatibleData` (each has `scheduleId`)   |
| `pc.backupSchedules.history()`                  | `incompatibleData` (each has `backupId`)     |

Each entry also carries `minimumApiVersion` and `previewApiVersion`, the API versions that can
represent it (`null` when there is none), and the server's `message`. The entry types are
exported from the package root. You can also name one by indexing the list type, as in
`IndexList['incompatibleIndexes'][number]`. Code that counts or inventories resources should
read both arrays:

```typescript
import { Pinecone } from '@pinecone-database/pinecone';

const pc = new Pinecone();

const result = await pc.indexes.list();
// v9: console.log(`${result.indexes.length} indexes`);
const names = (result.indexes ?? []).map((index) => index.name);
for (const entry of result.incompatibleIndexes) {
  console.warn(
    `${entry.name} needs API version ${entry.minimumApiVersion ?? 'unknown'}: ${entry.message}`,
  );
}
console.log(`${names.length + result.incompatibleIndexes.length} indexes`);
```

Paginated lists count left-out items toward `limit`. A page's `data` can hold fewer than
`limit` items, or none, while `pagination.next` is still set, so keep paging until there is
no `next` token rather than stopping on a short or empty page. `incompatibleData` holds only
the current page's left-out items, so collect it from every page.

You can still delete such a resource. These calls refuse it with
`PineconeFailedPreconditionError`; read the API versions that can act on it from the error's
`details`:

- For an index: `pc.indexes.describe`, `pc.indexes.configure`, `pc.backups.create`,
  `pc.collections.create`, and `pc.backupSchedules.create`.
- For a backup: `pc.backups.describe` and `pc.backups.createIndex`.
- For a backup schedule: `pc.backupSchedules.describe` and `pc.backupSchedules.update`.
- For a collection or restore job: `pc.collections.describe` and `pc.restoreJobs.describe`.

`pc.index({ name })` without `host` looks the host up by describing the index, so data
operations on such an index fail the same way, and the message says to pass `host`. Pass the
index's `host` to skip the lookup.

The error's `code` is `FAILED_PRECONDITION` and its `reason` is
`RESOURCE_INCOMPATIBLE_WITH_API_VERSION`. Its `details` carry `minimum_api_version` and
`preview_api_version`, the API versions that can act on the resource, when there are any.
These keys are snake_case as the API sends them, unlike the camelCase list entries:

```typescript
import { Pinecone, Errors } from '@pinecone-database/pinecone';

const pc = new Pinecone();

try {
  await pc.indexes.describe('my-index');
} catch (error) {
  if (
    error instanceof Errors.PineconeFailedPreconditionError &&
    error.reason === Errors.ErrorReason.RESOURCE_INCOMPATIBLE_WITH_API_VERSION
  ) {
    const version = error.details?.minimum_api_version ?? 'a later API version';
    console.warn(`my-index needs ${String(version)}`);
  } else {
    throw error;
  }
}
```

The first list response in a process that leaves out resources of a kind logs one warning for
that kind:

```text
Pinecone: this project has indexes that API version 2026-10 cannot represent. They are not included in list results; their names are in the `incompatibleIndexes` field of the result. Upgrade @pinecone-database/pinecone to work with them. Set PINECONE_SUPPRESS_INCOMPATIBLE_WARNING=1 to silence this warning.
```

Set `PINECONE_SUPPRESS_INCOMPATIBLE_WARNING` to any non-empty value to silence it. The
`incompatible*` arrays are always present, and empty when nothing was left out.
`String(result)` and `console.log(result)` show the count and up to ten left-out names or IDs,
such as
`IndexList(1 indexes, +1 incompatible: "new-idx")`.

### Describing an autoscaled index

An index can now scale its read replicas automatically, and one created from the console or
another SDK may already do so. When you describe or list an autoscaled index,
`readCapacity.dedicated.scaling` is `'Auto'`, `dedicated.auto` holds the replica bounds, and
`dedicated.manual` is `undefined`. Code that reads `dedicated.manual.replicas` without a check
throws a `TypeError` on such an index. Check which block is present, and read the live
replica count from `readCapacity.status`:

```typescript
import { Pinecone } from '@pinecone-database/pinecone';

const pc = new Pinecone();

const index = await pc.indexes.describe('my-index');
// v9: console.log(`${index.readCapacity.dedicated.manual.replicas} replicas`);
const readCapacity = index.readCapacity;
if (readCapacity?.mode === 'Dedicated') {
  const { dedicated, status } = readCapacity;
  if (dedicated.auto) {
    console.log(
      `${dedicated.auto.minReplicas} to ${dedicated.auto.maxReplicas} replicas`,
    );
  } else if (dedicated.manual) {
    console.log(`${dedicated.manual.replicas} replicas`);
  }
  console.log(`now running ${status.currentReplicas ?? 'unknown'} replicas`);
}
```

A `scaling` value this SDK version doesn't know comes through as given, with neither `auto`
nor `manual` set.

v9-style configure calls still work on an autoscaled index, but a `manual` block with
`replicas` switches it to Manual scaling. See the configure table in
[Shards moved out of the manual scaling block](#shards-moved-out-of-the-manual-scaling-block).

### Shards moved out of the manual scaling block

`2026-10` keeps the shard count next to the scaling strategy, not inside the `manual` block,
because autoscaled indexes have shards too. Responses report it as
`readCapacity.dedicated.shards`.

Requests written for v9 keep working. The SDK moves `dedicated.manual.shards` to
`dedicated.shards` on `pc.indexes.create`, `pc.indexes.createForModel`,
`pc.backups.createIndex`, and `pc.indexes.configure`. If both are set,
`dedicated.shards` wins. On configure, with `scaling` left out or set to `'Manual'`:

| `dedicated` you pass                     | Sent as                                                     | Result                                                           |
| ---------------------------------------- | ----------------------------------------------------------- | ---------------------------------------------------------------- |
| `{ manual: { shards: 3 } }`              | `{ shards: 3 }`                                             | Shard count changes; the index keeps Manual or Auto scaling      |
| `{ manual: { shards: 3, replicas: 2 } }` | `{ shards: 3, scaling: 'Manual', manual: { replicas: 2 } }` | Shard count changes; the index uses Manual scaling at 2 replicas |

```typescript
import { Pinecone } from '@pinecone-database/pinecone';

const pc = new Pinecone();

// v9: dedicated: { nodeType: 't1', scaling: 'Manual', manual: { shards: 3 } }
await pc.indexes.configure('dedicated-index', {
  readCapacity: { mode: 'Dedicated', dedicated: { shards: 3 } },
});
```

<a id="creates-add-to-a-manual-block"></a>

On create and restore, a `manual` block without `scaling` is sent with `scaling: 'Manual'`.

On responses, `dedicated.manual.shards` still reads the shard count on a Manual index, through
a deprecated getter that `JSON.stringify` and `toEqual` don't see. An autoscaled index has no
`manual` block to read it from. On a client pinned to `2026-07`, whose responses carry the
count only in `manual.shards`, `dedicated.shards` reads it from there.

On requests, `manual.shards` is still accepted, and it is
`@deprecated` on `ScalingConfigManualInput` and `ScalingConfigManualPatchInput`. On responses,
`ScalingConfigManual.shards` is `@deprecated`. In the request types,
`ReadCapacityDedicatedSettings.manual` and `ScalingConfigManualInput.shards` are now optional,
so strict code that reads them back from its own request objects needs a guard too.

Strict code that reads `dedicated.manual.shards` as a `number` no longer compiles, because
`manual` and `manual.shards` are both optional. Adding `?.` or `!` isn't enough on its own,
since the value can still be `undefined`. Read `dedicated.shards` instead:

```typescript
import { Pinecone } from '@pinecone-database/pinecone';

const pc = new Pinecone();

const index = await pc.indexes.describe('dedicated-index');
if (index.readCapacity?.mode === 'Dedicated') {
  // v9: const shards: number = index.readCapacity.dedicated.manual.shards;
  const shards: number | undefined = index.readCapacity.dedicated.shards;
  console.log(`${shards ?? 'unknown'} shards`);
}
```

### `modality` on hosted models is deprecated

`2026-10` reports a list, `modalities`, instead of a single `modality`. Read the list
instead:

```typescript
import { Pinecone } from '@pinecone-database/pinecone';

const pc = new Pinecone();

const model = await pc.inference.getModel('multilingual-e5-large');
// v9: const acceptsText = model.modality === 'text';
const acceptsText = model.modalities.includes('text');
console.log(acceptsText);
```

<a id="deprecated-model-modality-prefers-text"></a>

`modality` still works. It reads `'text'` when `modalities` lists it, otherwise the only
entry. It reads `undefined` when the list is empty, or when it has several entries and none
is `'text'`.

### Some response fields are now nullable or required

These response fields follow the `2026-10` API. Reading them works as before, but strict code
that assigns one to a narrower type, or builds the object as a test fixture, needs an update.

| Now nullable                                                                       | Now required                                                                                                                                                                                         |
| ---------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `BackupModel`: `name`, `description`, `recordCount`, `namespaceCount`, `sizeBytes` | `IndexModel.tags` (also on `IndexModelData`); `BackupModel.createdAt`                                                                                                                                |
| `APIKey.name`; `Project.createdAt`                                                 | `APIKey.createdAt` (new); `Project.createdAt`, which was optional                                                                                                                                    |
| `ResponseStringFieldFullTextSearch.language`                                       | `ReadCapacityStatus`: `currentReplicas`, `currentShards`                                                                                                                                             |
|                                                                                    | `NamespaceDescription`: `name`, `recordCount`, `sizeBytes`, `schema.fields`                                                                                                                          |
|                                                                                    | `ModelInfo`: `modalities` (new), `maxBatchSize`, `maxSequenceLength`, `providerName`; `ModelInfoList.models`                                                                                         |
|                                                                                    | List results (new): `IndexList.incompatibleIndexes`, `CollectionList.incompatibleCollections`, and `incompatibleData` on the backup, restore job, backup schedule, and backup schedule history lists |
|                                                                                    | `EmbeddingsListUsage.totalTokens`; `RerankResultUsage.rerankUnits`                                                                                                                                   |
|                                                                                    | `readParameters` and `writeParameters` on `ResponseEmbedConfig` and `ResponseSparseEmbedConfig`; `Invite.expiresAt`                                                                                  |

A required field is always present, but it can still be `null` where its type says so
(`IndexModel.tags`, `APIKey.createdAt`, `Project.createdAt`, `Invite.expiresAt`,
`ReadCapacityStatus.currentReplicas` and `currentShards`). Fields marked new didn't exist in
v9, so a v9 fixture leaves them out.

```typescript
import { AdminClient } from '@pinecone-database/pinecone';
import type { NamespaceDescription } from '@pinecone-database/pinecone';

const admin = new AdminClient();
const apiKey = await admin.apiKeys.describe('api-key-id');
// v9: const label: string = apiKey.name;
const label: string = apiKey.name ?? apiKey.id;
console.log(label);

// v9 fixtures could leave out name
const namespace: NamespaceDescription = {
  name: 'example-namespace',
  recordCount: '0',
  sizeBytes: '0',
};
console.log(namespace.name);
```

Some fields now take any JSON value, so the compiler no longer checks them:
`UpdateDocumentsOptions.setFields` (per field), and `ModelInfoSupportedParameter.allowedValues`
and `_default`. The `ModelInfoSupportedParameterAllowedValuesInner` and
`ModelInfoSupportedParameterDefault` types are now `any` to match.

<a id="index-update-resolves-to-update-response"></a>

### `index.update` resolves to `UpdateResponse`

`index.update` now resolves to `UpdateResponse` (`{ matchedRecords?: number }`) instead of
`void`. Code that only awaits the call keeps working. A function declared to return
`Promise<void>` that returns the call's result no longer compiles. Change its return type to
`Promise<UpdateResponse>`, or await the call without returning it:

```typescript
import { Pinecone, type UpdateResponse } from '@pinecone-database/pinecone';

const pc = new Pinecone();
const index = pc.index({ name: 'my-index' });

// v9: async function markReviewed(): Promise<void>
async function markReviewed(): Promise<UpdateResponse> {
  return index.update({
    filter: { genre: { $eq: 'drama' } },
    metadata: { reviewed: true },
  });
}

const result = await markReviewed();
console.log(result.matchedRecords);
```

When an update selects records by `filter`, `matchedRecords` reports how many matched. The
new `dryRun: true` option returns that count without changing any records.

`dryRun` applies only to updates by `filter`; don't set it on an update by `id`. See
[Update metadata by filter](../data-operations/working-with-vectors.md#update-metadata-by-filter).

<a id="index-query-reports-the-namespace-that-served-it"></a>

### `index.query` reports the namespace that served it

`QueryResponse.namespace` is now the namespace the server reports, the same value `index.fetch`
returns. v9 copied the namespace from the request. Two cases differ:

- A query through a [namespace alias](#new-namespace-aliases) reports the alias's target
  namespace, not the alias.
- A query against the default namespace reports `''`. v9 reported `'__default__'`, the name
  the SDK sends for it.

If the server's response has no namespace, the SDK still reports the request's. Code that
compares `namespace` to `'__default__'`, or to an alias name, needs an update:

```typescript
import { Pinecone } from '@pinecone-database/pinecone';

const pc = new Pinecone();
const index = pc.index({ name: 'my-index' });

const result = await index.query({ vector: [0.1, 0.2, 0.3, 0.4], topK: 3 });
// v9: const isDefault = result.namespace === '__default__';
const isDefault = result.namespace === '' || result.namespace === '__default__';
console.log(isDefault);
```

### 5xx errors with retries off

The client retries 5xx responses (three retries by default). With `maxRetries: 0`, v9 still
threw `PineconeMaxRetriesExceededError` for a 5xx response. v10 throws the error class for the
status instead: `PineconeInternalServerError` for 500, `PineconeNotImplementedError` for 501,
`PineconeUnavailableError` for 503, and `PineconeUnmappedHttpError` for other 5xx statuses,
each with the status, the request URL, and the server's message.

When retries run out, the client still throws `PineconeMaxRetriesExceededError`. Its message
now names the last status and the server's message, `status` holds that status, and `cause`
holds the error class for the last response. Its `code`, `reason`, and `details` repeat the
last response's, so a handler can read them whatever `maxRetries` is. Code that catches 5xx errors should handle both:

```typescript
import { Pinecone, Errors } from '@pinecone-database/pinecone';

const pc = new Pinecone({ apiKey: 'YOUR_API_KEY', maxRetries: 0 });

function isServerError(error: unknown): boolean {
  return (
    error instanceof Errors.PineconeInternalServerError ||
    error instanceof Errors.PineconeNotImplementedError ||
    error instanceof Errors.PineconeUnavailableError ||
    (error instanceof Errors.PineconeUnmappedHttpError && error.status >= 500)
  );
}

try {
  await pc.indexes.describe('my-index');
} catch (error) {
  // v9: error instanceof Errors.PineconeMaxRetriesExceededError
  if (
    isServerError(error) ||
    (error instanceof Errors.PineconeMaxRetriesExceededError &&
      isServerError(error.cause))
  ) {
    console.error('Pinecone returned a server error; try again later.');
  } else {
    throw error;
  }
}
```

### Error text changes

Some error messages changed. Code that matches on message text should branch on the error
class and its `status` instead.

| Error                                                      | v9 message                                                                 | v10 message                                                                                           |
| ---------------------------------------------------------- | -------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `PineconeBadRequestError` (400, 403)                       | the server's message                                                       | `A call to <url> returned HTTP status <status>. <server message>`                                     |
| `PineconeBadRequestError` (400, 403) without a request URL | the server's message                                                       | `The request was rejected with HTTP status <status>. <server message>`                                |
| `PineconeNotFoundError` (404)                              | `A call to <url> returned HTTP status 404.`                                | the same, followed by the server's message; without a request URL, the server's message is added too  |
| `PineconeConflictError` (409) without a request URL        | `The resource you are attempting to create already exists.`                | the same, followed by the server's message                                                            |
| `PineconeAuthorizationError` (401)                         | `The API key you provided was rejected while calling <url>. Please check…` | the server's message after `…while calling <url>.`                                                    |
| `PineconeInternalServerError`, `PineconeUnavailableError`  | intro, `Status Code: <status>.`, help text                                 | the server's message after `Status Code: <status>.`                                                   |
| `PineconeUnmappedHttpError`                                | `An unexpected error occured while calling the <url> endpoint.` …          | `occurred` spelled correctly, and one space between parts                                             |
| `PineconeNotImplementedError` (501) without a request URL  | empty                                                                      | the server's message                                                                                  |
| `PineconeMaxRetriesExceededError` after a 5xx              | `You have exceeded the max configured retries (<n>).` and help text        | adds `The last attempt to <url> returned HTTP status <status>. <server message>` before the help text |

Where the SDK adds its own sentences after the server's message (401, 402, 500, 503, other
unmapped statuses, and `PineconeMaxRetriesExceededError`), it now ends the server's message
with a period if it has no closing punctuation.

When the server's message is a JSON object, the error message prints it as JSON, where v9
printed `[object Object]`. The 500, 503, and unmapped-status messages end with `Body:` and the
raw response body when the body holds more than the server's message.

`PineconeConnectionError` messages now name the request URL:
`Request failed to reach Pinecone while calling <url>. This can occur…`, where v9 wrote
`Request failed to reach Pinecone. This can occur…`. `PineconeArgumentError` messages about
v9-style index options changed wording too.

For HTTP errors, `String(error)` now ends with whichever of `code`, `reason`, and `details` are
set, as in `(code: NOT_FOUND)`. `JSON.stringify(error)` gave only `{"name": …}` in v9. v10
gives `name`, `message`, `status`, and whichever of `code`, `reason`, and `details` are set.

### Values this SDK version doesn't know are kept, not thrown

In v9, a response value the SDK didn't know made the whole call throw. That covers a new
deployment type or read capacity mode on an index, and a new snippet type in
`assistant.context()` results. One index with a new deployment type failed all of
`pc.indexes.list()` with `PineconeConnectionError`.

v10 keeps such a value as the server sent
it: the index is listed, and `deployment.deploymentType` holds the new value. Code that
branches on these values should have a fallback for ones it doesn't know.

The deprecated `dimension`, `metric`, and `vectorType` getters on an index model read
`undefined` when a vector field has a type this SDK version doesn't know. v9 could report a
wrong known value instead, such as `vectorType` `'sparse'` and `metric` `'dotproduct'` for a
dense index, or throw `PineconeIndexPropertyError`.

The field's type is still in
`index.schema`. A field this SDK version doesn't know that isn't a vector field, such as one of
type `date`, doesn't affect these getters, but when one of them throws, its message names that
field.

<a id="the-legacy-spec-view-reports-a-missing-deployment"></a>

Reading the deprecated `index.spec` on a response that has no `deployment` threw a
`TypeError` in v9. It now throws `PineconeIndexPropertyError` with `property` set to `'spec'`,
like the other legacy views. Read `deployment` and `readCapacity` directly instead.

Some error classes changed with this:

- A success response the SDK can't decode throws `Errors.PineconeResponseParsingError`. A
  retry loop keyed on `PineconeConnectionError` no longer retries these responses. The class
  extends `PineconeUnexpectedResponseError`, so a handler for that class now catches it too.
  - For control-plane and document calls, v9 threw `PineconeConnectionError`.
  - For vector, namespace, bulk import, inference, Assistant, and `AdminClient` calls, v9
    threw `SyntaxError` or `TypeError`.
- On the vector, namespace, bulk import, inference, Assistant, and `AdminClient` calls, a
  connection that drops while the response body is being read now throws
  `PineconeConnectionError`. v9 threw a bare `TypeError('terminated')`.
- On those same calls, a request the SDK can't build, such as one whose values include a
  `BigInt`, throws `PineconeArgumentError` without sending anything. v9 threw `TypeError`.
  - Document calls check filters and document fields before building the request, and throw
    `PineconeArgumentError` that names the value. See
    [Values that cannot be sent as JSON are rejected](#values-that-cannot-be-sent-as-json-are-rejected).
  - These still throw `TypeError`: `index.upsertRecords`, the streaming chat calls, a
    `filter` passed to `assistant.listFiles`, and `metadata` passed to `assistant.uploadFile`
    or `assistant.upsertFile`.
- On control-plane calls, a request the SDK can't build raises `PineconeResponseParsingError`
  before anything is sent. v9 threw `PineconeConnectionError`.
- A required argument that is missing, possible from JavaScript or through a type cast, throws
  `PineconeArgumentError` from the generated client's check. v9 threw
  `PineconeConnectionError` for it on control-plane calls.
- <a id="bulk-import-accepts-any-error-mode"></a><a id="legacy-configure-accepts-any-pod-type"></a>The
  SDK no longer checks `metric`, `readCapacity.mode`, the flat `readCapacity.nodeType`, a
  restore `deployment.deploymentType`, the legacy `configure({ podType })`, or
  `startImport({ errorMode })` against a fixed list. It sends the value as given, and if the
  server rejects it you get `PineconeBadRequestError` with the server's message. v9 threw
  `PineconeArgumentError` without sending anything.
  - An empty `nodeType` or `podType` is still refused before sending.
  - `errorMode` still matches `continue` and `abort` without regard to case.

```typescript
import { Pinecone, Errors } from '@pinecone-database/pinecone';

const pc = new Pinecone();

try {
  const result = await pc.indexes.list();
  for (const index of result.indexes ?? []) {
    console.log(`${index.name}: ${index.deployment.deploymentType}`);
  }
} catch (error) {
  // v9: a response it couldn't decode was also a PineconeConnectionError
  if (error instanceof Errors.PineconeConnectionError) {
    console.error('Could not reach Pinecone. Check the network and try again.');
  } else if (error instanceof Errors.PineconeResponseParsingError) {
    console.error(
      'Pinecone answered, but this SDK version could not read the response.',
    );
  } else {
    throw error;
  }
}
```

<a id="an-empty-read-capacity-is-rejected"></a>

### An empty `readCapacity` is rejected

`readCapacity: {}` on `pc.indexes.create`, `pc.indexes.createForModel`,
`pc.backups.createIndex`, `pc.indexes.configure`, or a legacy `spec.serverless.readCapacity`
now throws `PineconeArgumentError` without sending anything. In v9 it depended on the call:

- `pc.indexes.create` with the `schema` shape sent nothing and threw
  `PineconeConnectionError`.
- `pc.indexes.createForModel`, `pc.backups.createIndex`, and the legacy
  `spec.serverless.readCapacity` shape sent `{ mode: 'OnDemand' }`, which quietly made an
  on-demand index.
- `pc.indexes.configure` sent `{ mode: 'OnDemand' }` too. On a Dedicated index the API
  returned an error that the SDK raised as `PineconeBadRequestError`.

On create and restore, pass `{ mode: 'OnDemand' }` explicitly, or leave `readCapacity` out to
get the default. On configure, leave `readCapacity` out unless you are changing it:

```typescript
import { Pinecone } from '@pinecone-database/pinecone';

const pc = new Pinecone();

// v9: await pc.indexes.configure('my-index', { readCapacity: {}, tags: { team: 'search' } });
await pc.indexes.configure('my-index', { tags: { team: 'search' } });
```

A `readCapacity` that has a `dedicated` block but no `mode`, possible from JavaScript or
through a type cast, is now sent as `mode: 'Dedicated'` with the block intact. In v9,
`pc.indexes.create` with the `schema` shape threw `PineconeConnectionError` for it, and the
other calls sent `{ mode: 'OnDemand' }` with the `dedicated` block dropped.

### Values that cannot be sent as JSON are rejected

Requests are sent with `JSON.stringify`, which changes some JavaScript values without saying
so:

- It drops an `undefined` property, a function, or a Symbol.
- It sends an `undefined` array entry, `NaN`, or `±Infinity` as `null`.
- It sends a `Map`, `Set`, `WeakMap`, `WeakSet`, `RegExp`, `Error`, `Promise`, `ArrayBuffer`,
  typed array, or `DataView` as `{}` or as an object keyed by index.
- It can't send a value that contains itself at all.

In a filter, a dropped operand removes its condition.
`{ $and: [{ genre: { $eq: undefined } }, { year: { $gte: 2020 } }] }` was sent as
`{ $and: [{ genre: {} }, { year: { $gte: 2020 } }] }`, so `index.documents.delete` and
`index.deleteMany` removed records whatever their `genre`.

These values now throw `PineconeArgumentError`, naming the path to the value, before any
request is sent:

- Anywhere in a `filter` passed to `index.documents.search`, `fetch`, `update`, or `delete`,
  or to `index.query`, `deleteMany`, `update`, `fetchByMetadata`, or `searchRecords`,
  including an `undefined` property.
- In document fields passed to `index.documents.upsert` or `update` (`documents` and
  `setFields`).
  - A property set to `undefined` is still allowed and left out, the same as omitting it.
  - A `Date` is also refused here. It used to be stored as an ISO string, which range filters
    can't compare. Convert it yourself, for example with `toISOString()` or `getTime()`.
- `NaN`, `±Infinity`, an `undefined` entry, or a hole in dense or sparse vector values passed
  to `index.upsert`, `index.query`, `index.update`, `index.searchRecords`, and dense or sparse
  search clauses in `index.documents.search`. These used to reach the API as `null` and fail
  with a misleading dimension-mismatch error.

To leave a filter condition out, build the filter without it:

```typescript
import { Pinecone } from '@pinecone-database/pinecone';

const pc = new Pinecone();
const index = pc.index({ name: 'my-index', namespace: 'example-namespace' });
const genre: string | undefined = undefined;

// v9: filter: { $and: [{ genre: { $eq: genre } }, { year: { $gte: 2020 } }] }
await index.documents.delete({
  filter: {
    $and: [
      ...(genre === undefined ? [] : [{ genre: { $eq: genre } }]),
      { year: { $gte: 2020 } },
    ],
  },
});
```

### Waiting for an index raises on a failed state

`waitUntilReady` on `pc.indexes.create` and `pc.indexes.createForModel` now checks for
`InitializationFailed` and `Failed` before it reads `status.ready`. In v9, an index in one of
those states that the server also reported as ready was returned as if it had succeeded. v10
raises `PineconeIndexInitializationFailedError` for it, so code that already catches that
error needs no change. A `Disabled` index that the server reports as ready is still returned
as reported; check `status.state` before writing to it.

<a id="legacy-spec-read-capacity-can-be-undefined"></a>

### Legacy `spec.*.readCapacity` can be `undefined`

The deprecated `spec.serverless.readCapacity` and `spec.byoc.readCapacity` views read
`undefined` when the index response has no read capacity, in v9 as in v10, but their v9 types
said the value was always present. v10 makes `LegacyServerlessSpec.readCapacity` and
`LegacyByocSpec.readCapacity` optional to match.

Under strict TypeScript, code that reads a property of the legacy view without a guard no
longer compiles. Optional chaining alone isn't enough when the value goes into a non-optional
type: `readCapacity?.mode` is `string | undefined`, so assigning it to a `string` still fails.
Decide what an absent read capacity means for your code, with a default or a guard:

```typescript
import { Pinecone } from '@pinecone-database/pinecone';

const pc = new Pinecone();
const index = await pc.indexes.describe('my-index');

if ('serverless' in index.spec) {
  // v9: const mode: string = index.spec.serverless.readCapacity.mode;
  const mode: string = index.spec.serverless.readCapacity?.mode ?? 'OnDemand';
  console.log(mode);

  const capacity = index.spec.serverless.readCapacity;
  if (capacity !== undefined) {
    const guardedMode: string = capacity.mode;
    console.log(guardedMode);
  }
}

// Preferred: the top-level property, which is also optional
const topLevelMode: string = index.readCapacity?.mode ?? 'OnDemand';
console.log(topLevelMode);
```

### Debug output no longer prints your API key

With `PINECONE_DEBUG_CURL` set, v9 printed each request as a curl command that contained your
API key. v10 prints a reference to the shell variable instead:

```sh
# v9: curl -X GET https://api.pinecone.io/indexes -H "Api-Key: <your API key>"
curl -X GET https://api.pinecone.io/indexes -H "Api-Key: $PINECONE_API_KEY"
```

A pasted command runs in any shell where `PINECONE_API_KEY` is exported. `AdminClient`
requests print `-H "Authorization: Bearer $PINECONE_API_KEY"`, so export an access token under
that name before you run one. Request bodies are still printed as they are.

### Server errors follow 2026-10

If you request a read capacity change during initial provisioning or while another change
is in progress, v10 raises `PineconeConflictError` with `code` set to `ABORTED`. In v9, the
same request raised `PineconeBadRequestError`.

The SDK doesn't retry this error. Wait for the change in progress to finish, then try again:

```typescript
import { Pinecone, Errors } from '@pinecone-database/pinecone';

const pc = new Pinecone();

for (let attempt = 1; ; attempt++) {
  try {
    await pc.indexes.configure('dedicated-index', {
      readCapacity: { mode: 'Dedicated', dedicated: { shards: 2 } },
    });
    break;
  } catch (error) {
    // v9: error instanceof Errors.PineconeBadRequestError
    const inProgress =
      error instanceof Errors.PineconeConflictError && error.code === 'ABORTED';
    if (!inProgress || attempt === 5) {
      throw error;
    }
    await new Promise((resolve) => setTimeout(resolve, 30_000));
  }
}
```

## Namespace operations moved to `index.namespaces`

Creating, listing, describing, and deleting namespaces now lives on the
`index.namespaces` resource. The flat `Index` methods are deprecated and still
work: each one calls the matching `index.namespaces` method with the same
arguments and returns its result, so requests and responses are unchanged.

| Deprecated, still works          | Replacement                        |
| -------------------------------- | ---------------------------------- |
| `index.createNamespace(options)` | `index.namespaces.create(options)` |
| `index.listNamespaces(options?)` | `index.namespaces.list(options?)`  |
| `index.describeNamespace(name)`  | `index.namespaces.describe(name)`  |
| `index.deleteNamespace(name)`    | `index.namespaces.delete(name)`    |

```typescript
import { Pinecone } from '@pinecone-database/pinecone';

const pc = new Pinecone();
const index = pc.index({ name: 'my-index' });

// v9: await index.createNamespace({ name: 'tenant-a' });
await index.namespaces.create({ name: 'tenant-a' });

// v9: const page = await index.listNamespaces({ prefix: 'tenant-' });
const page = await index.namespaces.list({ prefix: 'tenant-' });
console.log(page.namespaces);

// v9: const details = await index.describeNamespace('tenant-a');
const details = await index.namespaces.describe('tenant-a');
console.log(details.recordCount);

// v9: await index.deleteNamespace('tenant-a');
await index.namespaces.delete('tenant-a');
```

`index.namespace('tenant-a')`, which returns a client scoped to one namespace,
is unchanged.

## New: namespace aliases

v10 adds namespace aliases: a second name that resolves to an existing
namespace. Reads through an alias are served from its target namespace. Load new
data into a fresh namespace, then switch every reader to it with one call instead
of changing the namespace name in each reader.

The alias operations live on a resource, `index.namespaceAliases`, rather than
as methods on `Index`: `create`, `describe`, `update`, `delete`, and `list`.
`list` returns one page; pass `pagination.next` as `paginationToken` for the
next one.

```typescript
import { Pinecone } from '@pinecone-database/pinecone';

const pc = new Pinecone();
const index = pc.index({ name: 'product-catalog' });

// v9: readers named the namespace directly
const before = await index
  .namespace('products-2026-10')
  .query({ vector: [0.1, 0.2, 0.3, 0.4], topK: 10 });
console.log(before.matches);

// v10: readers name an alias, and one call moves all of them
await index.namespaceAliases.create({
  name: 'products',
  targetNamespace: 'products-2026-10',
});
const after = await index
  .namespace('products')
  .query({ vector: [0.1, 0.2, 0.3, 0.4], topK: 10 });
console.log(after.matches);
console.log(after.namespace); // 'products-2026-10', the target, not the alias

await index.namespaceAliases.update({
  name: 'products',
  targetNamespace: 'products-2026-11',
});
```

A namespace that an alias points at cannot be deleted: `index.namespaces.delete` raises
`PineconeBadRequestError` with `code` `FAILED_PRECONDITION` and `reason`
`NAMESPACE_TARGETED_BY_ALIAS`.
See [Namespaces](../data-operations/namespaces.md#namespace-aliases).

## Deprecated in v10

Everything here still works in v10, and removing any of it would take a new major version.
The only warning is your editor's: it strikes through each use and shows the replacement from
the `@deprecated` tag. Nothing is logged at compile or run time.

| Old symbol                                         | New symbol                         | Status                                                                                                  | First version that warned |
| -------------------------------------------------- | ---------------------------------- | ------------------------------------------------------------------------------------------------------- | ------------------------- |
| `index.createNamespace(options)`                   | `index.namespaces.create(options)` | Works, deprecated: calls the new method                                                                 | 10.0.0                    |
| `index.listNamespaces(options?)`                   | `index.namespaces.list(options?)`  | Works, deprecated: calls the new method                                                                 | 10.0.0                    |
| `index.describeNamespace(name)`                    | `index.namespaces.describe(name)`  | Works, deprecated: calls the new method                                                                 | 10.0.0                    |
| `index.deleteNamespace(name)`                      | `index.namespaces.delete(name)`    | Works, deprecated: calls the new method                                                                 | 10.0.0                    |
| `manual.shards` in a `readCapacity.dedicated` call | `readCapacity.dedicated.shards`    | Works, deprecated: sent as `dedicated.shards`                                                           | 10.0.0                    |
| `readCapacity.dedicated.manual.shards` on a result | `readCapacity.dedicated.shards`    | Works on a Manual index, deprecated; an autoscaled index has no `manual` block                          | 10.0.0                    |
| `modality` on hosted model info                    | `modalities`                       | Works, deprecated: `'text'` when `modalities` lists it, otherwise the only entry, otherwise `undefined` | 10.0.0                    |
