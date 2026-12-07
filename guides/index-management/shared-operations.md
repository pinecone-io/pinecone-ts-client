# Common Index Operations

This guide covers operations that are common to both serverless and pod-based indexes.

## List indexes

The `pc.indexes.list` command returns an object with an array of index models:

```typescript
import { Pinecone } from '@pinecone-database/pinecone';

const pc = new Pinecone({ apiKey: 'YOUR_API_KEY' });

const list = await pc.indexes.list();
console.log(list);
```

### Incompatible resources

A project can hold indexes that this SDK's API version cannot represent, for example ones that use a feature added in a later API version. `list()` leaves them out of `indexes` and reports them in `incompatibleIndexes`, so iterating over `indexes` does not visit every index in the project. `incompatibleIndexes` is always an array, empty when there are none. Each entry carries the index `name`, the earliest API versions that can describe it (`minimumApiVersion` and `previewApiVersion`, either may be `null`), and the server's `message`.

Check it before treating a list as complete, for example before cleaning up every index:

```typescript
import { Pinecone } from '@pinecone-database/pinecone';

const pc = new Pinecone({ apiKey: 'YOUR_API_KEY' });

const list = await pc.indexes.list();
if (list.incompatibleIndexes.length > 0) {
  const names = list.incompatibleIndexes.map((entry) => entry.name);
  console.warn(`Not visible to this SDK version: ${names.join(', ')}`);
}
for (const index of list.indexes ?? []) {
  await pc.indexes.delete(index.name);
}
```

Printing the result with `String(list)` or `console.log(list)` in Node shows the count and names, as in `IndexList(1 indexes, +2 incompatible: "a", "b")`.

The same applies to every list call: `pc.collections.list()` reports `incompatibleCollections`; `pc.backups.list()`, `pc.backups.listByIndex()`, `pc.restoreJobs.list()`, `pc.backupSchedules.list()` and `pc.backupSchedules.history()` report `incompatibleData`. Backups, restore jobs and schedules are identified by `backupId`, `restoreJobId` and `scheduleId` instead of `name`.

The first time in a process that a list response includes incompatible resources of a kind (indexes, collections, backups, restore jobs or backup schedules), the SDK logs one `console.warn` for that kind. To silence it, set the `PINECONE_SUPPRESS_INCOMPATIBLE_WARNING` environment variable to any non-empty value before the list call. To work with these resources, upgrade the SDK, or describe them with the API version they name.

To use an incompatible index for data operations, pass its host with `pc.index({ name, host })`. Looking up the host by name raises `PineconeFailedPreconditionError` with the reason `RESOURCE_INCOMPATIBLE_WITH_API_VERSION` and a message that tells you to pass the host.

## Describe an index

You can fetch the description of any index by name using `pc.indexes.describe`. The 2026-07 response carries field definitions under `schema` and hosting settings under `deployment`:

```typescript
import { Pinecone } from '@pinecone-database/pinecone';

const pc = new Pinecone({ apiKey: 'YOUR_API_KEY' });

const indexDescription = await pc.indexes.describe('serverless-index');
console.log(indexDescription.schema);
console.log(indexDescription.deployment);
console.log(indexDescription.status);
```

## Delete an index

Indexes are deleted by name:

```typescript
import { Pinecone } from '@pinecone-database/pinecone';

const pc = new Pinecone({ apiKey: 'YOUR_API_KEY' });

await pc.indexes.delete('sample-index');
```

## Configure an index

### Configure serverless indexes

For serverless indexes, you can configure deletion protection, tags:

```typescript
import { Pinecone } from '@pinecone-database/pinecone';

const pc = new Pinecone({ apiKey: 'YOUR_API_KEY' });

// Enable deletion protection
await pc.indexes.configure('serverless-index', {
  deletionProtection: 'enabled',
});

// Update tags
await pc.indexes.configure('serverless-index', {
  tags: { environment: 'production' },
});

// Delete a tag by setting it to empty string
await pc.indexes.configure('serverless-index', {
  tags: { environment: '' },
});
```

### Configure pod-based indexes

> **Note:** This section applies to [pod-based indexes](https://docs.pinecone.io/guides/indexes/pods/understanding-pod-based-indexes) only. With serverless indexes, you don't configure any compute or storage resources.

You can adjust the number of replicas or scale to a larger pod size with `deployment: { replicas, podType }`. The deprecated top-level `podReplicas` and `podType` options send the same request.

You cannot downgrade pod size or change the base pod type. See [Scale pod-based indexes](https://docs.pinecone.io/guides/indexes/pods/scale-pod-based-indexes).

```typescript
import { Pinecone } from '@pinecone-database/pinecone';

const pc = new Pinecone({ apiKey: 'YOUR_API_KEY' });

await pc.indexes.configure('pod-index', {
  deployment: { replicas: 2, podType: 'p1.x4' },
});

const config = await pc.indexes.describe('pod-index');
console.log(config);
```

## Deletion protection

You can configure both serverless and pod indexes with `deletionProtection`. Any index with this property set to `'enabled'` will be unable to be deleted. By default, `deletionProtection` will be set to `'disabled'` if not provided as part of the `pc.indexes.create` request.

To enable `deletionProtection` you can pass the value while calling `pc.indexes.create`:

```typescript
import { Pinecone } from '@pinecone-database/pinecone';

const pc = new Pinecone({ apiKey: 'YOUR_API_KEY' });

await pc.indexes.create({
  name: 'deletion-protected-index',
  dimension: 1536,
  metric: 'cosine',
  deletionProtection: 'enabled',
  spec: {
    serverless: {
      cloud: 'aws',
      region: 'us-west-2',
    },
  },
});
```

To disable deletion protection, you can use the `pc.indexes.configure` operation:

```typescript
import { Pinecone } from '@pinecone-database/pinecone';

const pc = new Pinecone({ apiKey: 'YOUR_API_KEY' });

await pc.indexes.configure('deletion-protected-index', {
  deletionProtection: 'disabled',
});
```

## Index tags

You can create or configure serverless and pod indexes with [tags](https://docs.pinecone.io/guides/indexes/tag-an-index). Indexes can hold an arbitrary number of tags outlining metadata you would like attached to the index object itself, such as team ownership, project, or any other relevant information.

```typescript
import { Pinecone } from '@pinecone-database/pinecone';

const pc = new Pinecone({ apiKey: 'YOUR_API_KEY' });

// Create index with tag
await pc.indexes.create({
  name: 'tag-index',
  dimension: 1536,
  metric: 'cosine',
  spec: {
    serverless: {
      cloud: 'aws',
      region: 'us-west-2',
    },
  },
  tags: { team: 'data-science' },
});

// Configure index with a new tag
await pc.indexes.configure('tag-index', {
  tags: { project: 'recommendation' },
});

// Delete an existing tag (pass empty string to delete)
await pc.indexes.configure('tag-index', {
  tags: { project: '' },
});
```
