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
