# Working with Documents

Use documents to store searchable text, vector fields, and filterable metadata together in a serverless index.

Document operations use `_id` and ordinary top-level fields. For example, `category` is a document field, not a property inside a `metadata` object. Use `index.documents` for named searchable text or vector fields. Indexes with reserved `_values` or `_sparse_values` fields use the [vector API](./working-with-vectors.md).

## Create an index and target a namespace

Declare the fields you want to search in the index schema. A string field with `fullTextSearch: {}` supports full-text search without generating embeddings. To have Pinecone embed a string field's text for semantic search, see [Integrated embedding](#integrated-embedding).

```typescript
import { Pinecone } from '@pinecone-database/pinecone';

// Reads PINECONE_API_KEY from the environment.
const pc = new Pinecone();

const model = await pc.indexes.create({
  name: 'document-search',
  deployment: {
    deploymentType: 'managed',
    cloud: 'aws',
    region: 'us-west-2',
  },
  schema: {
    fields: {
      title: { type: 'string', fullTextSearch: {} },
      body: { type: 'string', fullTextSearch: {} },
    },
  },
  waitUntilReady: true,
  timeout: 180_000,
});

const index = pc.index({ host: model.host, namespace: 'articles' });
```

The text and document management examples below use this `index` client. The vector search section creates a separate index. Targeting by host avoids a host lookup on the first data operation. You can also target an existing index by name with `pc.index({ name: 'document-search', namespace: 'articles' })` or change namespaces with `index.namespace('another-namespace')`. Every document operation is scoped to the selected namespace; omitting the namespace selects `__default__`.

See [Serverless Indexes](../index-management/serverless-indexes.md) for index configuration and [Namespaces](./namespaces.md) for namespace management.

## Upsert documents

Each document needs a unique `_id` within its namespace and at least one field declared in the schema, plus any schema fields marked required. Fields outside the schema are stored as filterable metadata. A document containing only `_id` and metadata is rejected.

```typescript
const result = await index.documents.upsert({
  documents: [
    {
      _id: 'article-1',
      title: 'Growing apples',
      body: 'Plant apple trees in a sunny orchard with well-drained soil.',
      category: 'gardening',
      draft: false,
    },
    {
      _id: 'article-2',
      title: 'Growing pears',
      body: 'Pear trees thrive in an orchard with plenty of sunlight.',
      category: 'gardening',
      draft: true,
    },
  ],
});

console.log(result.upsertedCount);
```

Use upsert to write documents and `index.documents.update` for partial changes. Keep requests within the Documents API's document and request size limits; each full-text-search field value also has size and token limits. An index with [integrated embedding](#integrated-embedding) accepts fewer documents per request than other indexes.

Field values and filters are sent as JSON:

- A `Date` in a document field throws `PineconeArgumentError`, so convert it yourself.
- Store a time you want to compare with `$gt`, `$gte`, `$lt`, or `$lte` as a number, such as `date.getTime()`, because those operators take numbers only. `date.toISOString()` stores a string you can match with `$eq` or `$in`.
- A `Date` in a filter is sent as its ISO 8601 string, such as `"2026-01-02T03:04:05.000Z"`.
- `NaN`, `±Infinity`, functions, Symbols, `Map`, and `Set` throw `PineconeArgumentError`, as does an `undefined` anywhere in a filter.

Writes become visible to reads and search asynchronously. `waitUntilReady` waits for index creation, not for later writes to become searchable. If your workflow needs to search immediately after a write, poll the intended search with a bounded timeout until the expected document appears. A successful fetch alone does not establish search readiness.

## Search text and filter results

Use `text` scoring for BM25 text similarity. Specify one or more searchable fields and a non-empty query, then choose `topK` and the fields to return.

```typescript
const results = await index.documents.search({
  scoreBy: [
    { type: 'text', fields: ['title', 'body'], query: 'apple orchard' },
  ],
  topK: 5,
  filter: { category: { $eq: 'gardening' } },
  includeFields: ['title', 'body', 'category'],
});

for (const match of results.matches) {
  console.log(match._id, match._score, match.title, match.body);
}
```

Filters restrict the candidate documents; scoring ranks them. Filter on top-level document fields using expressions such as `{ category: { $eq: 'gardening' } }`. See [Metadata Filtering](./metadata-filtering.md) for comparison and logical operators.

Search always returns `_id` and `_score`. Omitting `includeFields`, or passing an empty array, returns no additional fields. Use `includeFields: ['*']` to return every document field.

Search, fetch, and list responses include `usage.readUnits`, the read units the request consumed, and `usage.egressBytes`, the billed size of the response in bytes. `egressBytes` is omitted when the server doesn't report it.

### Query-string scoring

Use `query_string` when you want Lucene query-string syntax. Field qualifiers belong in the query itself; this scoring type must not specify `field` or `fields`.

```typescript
const results = await index.documents.search({
  scoreBy: [{ type: 'query_string', query: 'body:orchard' }],
  topK: 5,
  includeFields: ['title', 'body'],
});

console.log(results.matches);
```

An unqualified query, such as `query: 'orchard'`, searches all text-searchable fields. Both `text` and `query_string` require a query that is non-empty after trimming whitespace. You may combine multiple scoring clauses only when all are `text` or `query_string`.

## Fetch documents

Fetch by ID when you know which documents you need. The response's `documents` property is a map keyed by `_id`.

```typescript
const result = await index.documents.fetch({
  ids: ['article-1', 'article-2'],
  includeFields: ['title', 'category'],
});

console.log(result.documents['article-1']);
```

Fetch returns all fields when `includeFields` is omitted or empty; `['*']` also returns every field. A projection returns `_id` alongside the requested fields. These defaults differ from search, which returns only `_id` and `_score` unless you request fields.

To fetch by metadata, supply a non-empty `filter` instead of `ids`. Follow `pagination.next` to retrieve subsequent pages, keeping the filter and projection consistent:

```typescript
let paginationToken: string | undefined;

do {
  const page = await index.documents.fetch({
    filter: { category: { $eq: 'gardening' } },
    includeFields: ['title', 'category'],
    limit: 100,
    paginationToken,
  });

  for (const document of Object.values(page.documents)) {
    console.log(document._id, document.title);
  }
  paginationToken = page.pagination?.next;
} while (paginationToken);
```

`ids` and `filter` are mutually exclusive. Pagination tokens are valid only for filtered fetches; `limit` controls filtered page size.

## List document IDs

`index.documents.list` returns IDs in sorted order, with optional prefix filtering and pagination. Fetch the listed IDs when you also need their fields.

```typescript
let paginationToken: string | undefined;

do {
  const page = await index.documents.list({
    prefix: 'article-',
    limit: 100,
    paginationToken,
  });

  console.log(page.documents.map((document) => document._id));
  paginationToken = page.pagination?.next;
} while (paginationToken);
```

## Update document fields

For updates by ID, pass partial documents. Ordinary fields set new values; `_remove_fields` removes named fields.

```typescript
await index.documents.update({
  documents: [
    {
      _id: 'article-2',
      title: 'Growing pears in your orchard',
      _remove_fields: ['draft'],
    },
  ],
});
```

For a filtered update, use top-level `setFields` and/or `removeFields` instead of `documents`:

```typescript
const result = await index.documents.update({
  filter: { category: { $eq: 'gardening' } },
  setFields: { reviewed: true },
  removeFields: ['draft'],
});

console.log(result.matchedRecords);
```

`matchedRecords` is the count matching the filter when the update was accepted. The patch applies asynchronously; the count does not guarantee how many documents ultimately receive the changes. Updates by ID do not return this count. Search-only text-match operators, such as `$match_phrase`, cannot be used in update or delete filters.

## Delete documents

Choose exactly one of `ids`, `filter`, or `deleteAll` per request:

```typescript
await index.documents.delete({ ids: ['article-1'] });
```

```typescript
await index.documents.delete({ filter: { draft: { $eq: true } } });
```

```typescript
// Deletes every document in the namespace selected by this client.
await index.documents.delete({ deleteAll: true });
```

Deletion is asynchronous. Other namespaces are unaffected, including documents with the same IDs.

## Search vector fields in documents

A document schema can also declare `dense_vector` and `sparse_vector` fields alongside searchable text. Create a separate index for this example; vector fields cannot be added to the text-only index created above. These small vectors illustrate the request shape. In your application, supply vectors generated by your embedding model, with the dense vector length matching the schema dimension.

```typescript
import { Pinecone } from '@pinecone-database/pinecone';

const pc = new Pinecone();
const model = await pc.indexes.create({
  name: 'document-vector-search',
  schema: {
    fields: {
      body: { type: 'string', fullTextSearch: {} },
      embedding: { type: 'dense_vector', dimension: 3, metric: 'cosine' },
      terms: { type: 'sparse_vector' },
    },
  },
  deployment: { deploymentType: 'managed', cloud: 'aws', region: 'us-west-2' },
  waitUntilReady: true,
  timeout: 180_000,
});
const vectorDocumentIndex = pc.index({
  host: model.host,
  namespace: 'articles',
});
await vectorDocumentIndex.documents.upsert({
  documents: [
    {
      _id: 'article-1',
      title: 'Growing apples',
      body: 'Plant apple trees in a sunny orchard.',
      embedding: [0.1, 0.2, 0.3],
      terms: { indices: [1, 8], values: [0.5, 0.9] },
    },
  ],
});
```

Once the document becomes searchable, search either vector field:

```typescript
import { Pinecone } from '@pinecone-database/pinecone';

const pc = new Pinecone();
const vectorDocumentIndex = pc.index({
  name: 'document-vector-search',
  namespace: 'articles',
});
const results = await vectorDocumentIndex.documents.search({
  scoreBy: [
    { type: 'dense_vector', fields: ['embedding'], values: [0.1, 0.2, 0.3] },
  ],
  topK: 5,
  includeFields: ['title', 'body'],
});
```

```typescript
import { Pinecone } from '@pinecone-database/pinecone';

const pc = new Pinecone();
const vectorDocumentIndex = pc.index({
  name: 'document-vector-search',
  namespace: 'articles',
});
const results = await vectorDocumentIndex.documents.search({
  scoreBy: [
    {
      type: 'sparse_vector',
      fields: ['terms'],
      sparseValues: { indices: [1, 8], values: [0.5, 0.9] },
    },
  ],
  topK: 5,
  includeFields: ['title', 'body'],
});
```

Each vector scoring clause targets exactly one field. Without [rank fusion](#combine-rankings-with-rank-fusion), a vector clause must be the only clause in `scoreBy`, so an unfused search can't combine vector and text clauses, or dense and sparse clauses.

Document search accepts query vector values; it has no query-by-ID form. A clause can name its field as `field: 'embedding'` or as the one-element `fields: ['embedding']`; the two are equivalent.

## Integrated embedding

With integrated embedding, Pinecone embeds a field's text for you. Declare `embed` (a dense embedding) or `sparseEmbed` (a sparse embedding) on a `string` field, upsert plain text, and search with query text. Pinecone embeds document text with a hosted model on upsert and update, and embeds the query with the same model on search. You never handle the vectors.

```typescript
import { Pinecone } from '@pinecone-database/pinecone';

const pc = new Pinecone();
const model = await pc.indexes.create({
  name: 'document-embed-search',
  schema: {
    fields: {
      body: {
        type: 'string',
        embed: { model: 'llama-text-embed-v2', dimension: 1024 },
        sparseEmbed: {},
      },
    },
  },
  deployment: { deploymentType: 'managed', cloud: 'aws', region: 'us-west-2' },
  waitUntilReady: true,
  timeout: 180_000,
});
const embedIndex = pc.index({ host: model.host, namespace: 'articles' });
await embedIndex.documents.upsert({
  documents: [
    {
      _id: 'article-1',
      body: 'Plant apple trees in a sunny orchard with well-drained soil.',
      category: 'gardening',
    },
  ],
});
```

Every key of `embed` and `sparseEmbed` is optional; `{}` selects the default model, at its default dimension and metric for `embed`. The configuration is fixed at creation, and `pc.indexes.describe` reports it resolved, with every omitted key filled in from the model. `writeParameters` and `readParameters` set the model parameters used to embed document text and query text; the model's defaults rarely need changing.

`embed.processingLocation` sets where the model processes your data, such as `'us'`. It defaults to the model's default processing location, and the locations you can choose depend on the model and your plan; see [Processing locations](https://docs.pinecone.io/guides/index-data/processing-locations). Like the rest of the configuration, it is fixed at creation and reported by `pc.indexes.describe`:

```typescript
import { Pinecone } from '@pinecone-database/pinecone';

const pc = new Pinecone();
const usIndex = await pc.indexes.create({
  name: 'embed-us-index',
  schema: {
    fields: {
      body: {
        type: 'string',
        embed: { model: 'text-embedding-3-large', processingLocation: 'us' },
      },
    },
  },
  deployment: { deploymentType: 'managed', cloud: 'aws', region: 'us-east-1' },
});
const body = usIndex.schema.fields.body;
if ('type' in body && body.type === 'string') {
  console.log(body.embed?.processingLocation); // 'us'
}
```

On a document index with integrated embedding, upsert and update responses include `usage.embedTotalTokens`, the tokens Pinecone embedded for the write. `usage` is omitted when the request embedded nothing, which is always the case on an index without integrated embedding.

Search with an `embed` or `sparse_embed` clause that names the field and passes the query as text:

```typescript
import { Pinecone } from '@pinecone-database/pinecone';

const pc = new Pinecone();
const embedIndex = pc.index({
  name: 'document-embed-search',
  namespace: 'articles',
});
const results = await embedIndex.documents.search({
  scoreBy: [
    { type: 'embed', field: 'body', query: 'how do I grow fruit trees' },
  ],
  topK: 5,
  includeFields: ['body'],
});

console.log(results.usage.embedTotalTokens);
```

Like a vector clause, an `embed` or `sparse_embed` clause must be the only clause in `scoreBy` unless the search uses [rank fusion](#combine-rankings-with-rank-fusion). `usage.embedTotalTokens` counts the query tokens Pinecone embedded, when the server reports it.

An `embed` clause can set `parameters` to override the field's `readParameters` for one search. Today only `task_type` can be set, and only on models that accept it; `pc.inference.listModels()` lists each model's `supportedParameters`. For example, on an index whose `body` field embeds with `gemini-embedding-2`:

```typescript
import { Pinecone } from '@pinecone-database/pinecone';

const pc = new Pinecone();
const factIndex = pc.index({ name: 'fact-checks', namespace: 'claims' });
const results = await factIndex.documents.search({
  scoreBy: [
    {
      type: 'embed',
      field: 'body',
      query: 'Is the Eiffel Tower taller than 300 m?',
      parameters: { task_type: 'fact_verification' },
    },
  ],
  topK: 5,
});
```

The SDK sends `parameters` as given, and the API validates its keys and values. `parameters` is rejected on every other clause type, `sparse_embed` included.

An index has one dense slot and one sparse slot: at most one field can be a `dense_vector` field or declare `embed`, and at most one can be a `sparse_vector` field or declare `sparseEmbed`. A single field can declare `embed` and `sparseEmbed` together, and full-text search as well.

### Stored text

By default the field's text is stored, and stored text is always indexed for full-text search. A field that declares only `embed` therefore also supports `text` and `query_string` clauses, and describe reports `fullTextSearch` with default settings. Each value has a size limit, and stored text is also subject to the full-text limit of 10,000 tokens per value.

Set `storeText: false` to embed the text without storing it, for example to save space on a field you only search by similarity, or to keep sensitive text out of Pinecone:

```typescript
import { Pinecone } from '@pinecone-database/pinecone';

const pc = new Pinecone();
await pc.indexes.create({
  name: 'document-embed-unstored',
  schema: {
    fields: {
      notes: { type: 'string', embed: {}, storeText: false },
    },
  },
  deployment: { deploymentType: 'managed', cloud: 'aws', region: 'us-west-2' },
});
```

An unstored field needs `embed` or `sparseEmbed` and cannot declare `fullTextSearch`. It can only be searched with an `embed` or `sparse_embed` clause: `text` and `query_string` clauses and `$match_*` filters cannot use it. Its text cannot be returned either: a fetch or search whose `includeFields` names it is rejected with a `400`, and `['*']` leaves it out. Keep text stored if you may need full-text search on the field later; the setting is fixed at creation.

### Request limits

An upsert or update request against an index with integrated embedding carries at most 96 documents, rather than the usual 1,000. Split larger writes into requests of 96 documents or fewer.

## Combine rankings with rank fusion

Rank fusion combines clauses of any type in one search, such as a keyword `text` clause and a semantic `embed` clause. Each clause ranks documents on its own, and Pinecone merges the rankings with reciprocal rank fusion (RRF): a document's fused score is the sum, over the clauses that ranked it, of `weight / (rankConstant + rank)`. Set `fusion` to turn it on:

```typescript
import { Pinecone } from '@pinecone-database/pinecone';

const pc = new Pinecone();
const articles = pc.index({ name: 'articles', namespace: 'articles-en' });
const results = await articles.documents.search({
  scoreBy: [
    { type: 'text', fields: ['title', 'body'], query: 'roman aqueduct' },
    { type: 'embed', field: 'body', query: 'how did Rome move water' },
  ],
  fusion: { type: 'rrf' },
  topK: 10,
  includeFields: ['title'],
});
```

`fusion` takes at least 2 clauses and, unless Pinecone Support has raised the limit for the index, at most 5 on an on-demand index or 10 on a dedicated (DRN) index.

Each match's `_score` is its fused score, not a BM25 score or a vector similarity, so compare it only with other scores from the same search.

### Tune clauses and inspect per-clause scores

To weight a clause or give it its own window, set a distinct `alias` on every clause and key its settings by that alias in `fusion.clauses`. A setting given for one clause must be given for every clause. Set `includeScores` to see how each clause ranked each match:

```typescript
import { Pinecone } from '@pinecone-database/pinecone';

const pc = new Pinecone();
const articles = pc.index({ name: 'articles', namespace: 'articles-en' });
const results = await articles.documents.search({
  scoreBy: [
    {
      type: 'text',
      fields: ['body'],
      query: 'roman aqueduct',
      alias: 'lexical',
    },
    {
      type: 'embed',
      field: 'body',
      query: 'how did Rome move water',
      alias: 'semantic',
    },
  ],
  fusion: {
    type: 'rrf',
    clauses: {
      lexical: { weight: 1, window: 50 },
      semantic: { weight: 2, window: 300 },
    },
    includeScores: true,
  },
  topK: 10,
});

for (const match of results.matches) {
  const [lexical, semantic] = match._clauses ?? [];
  console.log(match._id, match._score, lexical?.rank, semantic?.rank);
}
```

`_clauses` has one entry per `scoreBy` clause, in `scoreBy` order. An entry is `null` when that clause didn't rank the match.

| Setting                        | Default                                  | Meaning                                                                                                                                               |
| ------------------------------ | ---------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `fusion.type`                  | (required)                               | The fusion method: `'rrf'`.                                                                                                                           |
| `fusion.rankConstant`          | `60`                                     | Added to each rank before taking its reciprocal: a positive integer. Larger values flatten the gap between ranks.                                     |
| `fusion.window`                | 100 to 1,000, raised to `topK` if larger | How many top-ranked documents each clause contributes: an integer from `topK` to 10,000.                                                              |
| `fusion.clauses[alias].weight` | `1`                                      | A multiplier on the clause's contribution to the fused score: a finite number greater than 0.                                                         |
| `fusion.clauses[alias].window` | Same as `fusion.window`                  | How many of this clause's top-ranked documents it contributes: an integer from `topK` to 10,000. Set per-clause windows or `fusion.window`, not both. |
| `fusion.includeScores`         | `false`                                  | Return each match's per-clause rank and score in `_clauses`.                                                                                          |
