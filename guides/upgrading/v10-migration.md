# v10 Migration Guide

This guide covers changes in v10.x that can require code changes when upgrading
from v9.x. v10 targets the 2026-10 API version.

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

## Legacy `spec.*.readCapacity` can be `undefined`

The 2026-10 index response makes `read_capacity` optional. The deprecated
`spec.serverless.readCapacity` and `spec.byoc.readCapacity` views on an index
model now read `undefined` when the response omits it, instead of throwing
`PineconeIndexPropertyError`. Their types, `LegacyServerlessSpec.readCapacity`
and `LegacyByocSpec.readCapacity`, are optional to match.

Under strict TypeScript, code that read a property of the legacy view without a
guard no longer compiles. Optional chaining alone is not enough when the value
goes into a non-optional type: `readCapacity?.mode` is `string | undefined`, so
assigning it to a `string` still fails. Decide what an absent read capacity
means for your code, either with a default or a guard:

```typescript
import { Pinecone } from '@pinecone-database/pinecone';

const pc = new Pinecone();
const index = await pc.indexes.describe('my-index');

if ('serverless' in index.spec) {
  // v9: const mode: string = index.spec.serverless.readCapacity.mode;
  // Does not compile in v10: const mode: string = index.spec.serverless.readCapacity?.mode;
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

## An empty `readCapacity` is rejected

Passing `readCapacity: {}` to `pc.indexes.create`, `pc.indexes.createForModel`,
`pc.backups.createIndex`, `pc.indexes.configure`, or a legacy
`spec.serverless.readCapacity` used to send `{ mode: 'OnDemand' }`. Creating an
index or restoring a backup that way succeeded and quietly produced an
OnDemand index; configuring a Dedicated index that way asked to switch it to
OnDemand, which the API rejected with a 400. It now throws
`PineconeArgumentError` before any request is sent. Pass `{ mode: 'OnDemand' }`
explicitly, or omit `readCapacity` to get the default.

A `readCapacity` that has a `dedicated` block but no `mode`, possible from
JavaScript or through a type cast, also used to be sent as
`{ mode: 'OnDemand' }` with the `dedicated` block dropped. It is now sent as
`mode: 'Dedicated'` with the block intact.

## Creates add `scaling: 'Manual'` to a manual block

`pc.indexes.create`, `pc.indexes.createForModel`, and `pc.backups.createIndex`
now add `scaling: 'Manual'` to a `dedicated.manual` block that has no
`scaling`, as `pc.indexes.configure` already did. The API rejects a `manual`
block without `scaling`, so these creates used to fail.

## Waiting for an index raises on a failed state

`waitUntilReady` checks for `InitializationFailed` and `Failed` before it reads
`status.ready`, so a failed index always raises
`PineconeIndexInitializationFailedError`. A `Disabled` index that the server
reports as ready is still returned as reported; check `status.state` before
writing to it.

## `index.update` resolves to `UpdateResponse`

`index.update` now resolves to `UpdateResponse` (`{ matchedRecords?: number }`)
instead of `void`. Code that only awaits the call keeps working. A function
declared to return `Promise<void>` that returns the call's result no longer
compiles; change its return type to `Promise<UpdateResponse>`, or await the
call without returning it:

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

When an update selects records by `filter`, `matchedRecords` reports how many
matched. The new `dryRun: true` option returns that count without changing any
records. `dryRun` applies only to updates by `filter`; don't set it on an update
by `id`.

See [Update metadata by filter](../data-operations/working-with-vectors.md#update-metadata-by-filter).

## New: namespace aliases

v10 adds namespace aliases: a second name that resolves to an existing
namespace. Reads through an alias are served from its target namespace, so you
can load new data into a fresh namespace and switch every reader to it with one
call instead of changing the namespace name in each reader. No existing code
needs to change.

The alias operations live on a resource, `index.namespaceAliases`, rather than
as methods on `Index`: `create`, `describe`, `update`, `delete`, and `list`.
`list` returns one page; pass `pagination.next` as `paginationToken` for the
next one.

```typescript
import { Pinecone } from '@pinecone-database/pinecone';

const pc = new Pinecone();
const index = pc.index({ name: 'product-catalog' });

// v9: readers named the namespace directly, so switching data meant editing each reader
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

await index.namespaceAliases.update({
  name: 'products',
  targetNamespace: 'products-2026-11',
});
```

A namespace that an alias points at cannot be deleted: `index.namespaces.delete` raises
`PineconeBadRequestError` with `reason` `NAMESPACE_TARGETED_BY_ALIAS`.
See [Namespaces](../data-operations/namespaces.md#namespace-aliases).

## The legacy spec view reports a missing deployment

Reading the deprecated `index.spec` on a response that has no `deployment` used
to throw a `TypeError`. It now throws `PineconeIndexPropertyError` with
`property` set to `'spec'`, like the other legacy views. Read `deployment` and
`readCapacity` directly instead.

## Deprecated model modality prefers text

`modality` reads `'text'` when `modalities` lists it, otherwise the only entry,
and `undefined` when there are several and none is `text`. It used to read the
first entry, which for a multimodal model depended on the server's order.
Read `modalities` instead.

## Bulk import accepts any error mode

`startImport({ errorMode })` no longer refuses a mode other than `continue` or
`abort`; any non-empty string is sent for the server to judge. `continue` and
`abort` are still matched without regard to case.

## Legacy configure accepts any pod type

The legacy `configure({ podType })` no longer refuses a pod type outside its
old list; any non-empty string is sent for the server to judge, as
`deployment.podType` already was.
