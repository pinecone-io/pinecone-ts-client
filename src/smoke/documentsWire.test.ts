import {
  DocumentSearchFusion,
  Index,
  Pinecone,
  SearchDocumentsOptions,
} from '../index';
import {
  PineconeArgumentError,
  PineconeBadRequestError,
  PineconeMaxRetriesExceededError,
  PineconeUnmappedHttpError,
} from '../errors';

const host = 'https://documents.test.pinecone.io';
const namespace = 'wire smoke/東京';
const document = { _id: 'doc-1', title: 'Hello', embedding: [0.1, 0.2] };
const usage = { read_units: 2 };

type Operation = {
  name: string;
  call: (index: Index) => Promise<unknown>;
  body: object;
  response: object;
  expected: unknown;
};
const operations: Operation[] = [
  {
    name: 'upsert',
    call: (index) => index.upsertDocuments({ documents: [document] }),
    body: { documents: [document] },
    response: { upserted_count: 1 },
    expected: { upsertedCount: 1 },
  },
  {
    name: 'search',
    call: (index) =>
      index.searchDocuments({
        scoreBy: [{ type: 'text', fields: ['title'], query: 'Hello' }],
        topK: 2,
        includeFields: ['title'],
        filter: { category: 'news' },
      }),
    body: {
      score_by: [{ type: 'text', fields: ['title'], query: 'Hello' }],
      top_k: 2,
      include_fields: ['title'],
      filter: { category: 'news' },
    },
    response: { matches: [{ ...document, _score: 0.5 }], namespace, usage },
    expected: {
      matches: [{ ...document, _score: 0.5 }],
      namespace,
      usage: { readUnits: 2 },
    },
  },
  {
    name: 'fetch',
    call: (index) =>
      index.fetchDocuments({
        filter: { category: 'news' },
        paginationToken: 'fetch-cursor',
        includeFields: ['title'],
        limit: 1,
      }),
    body: {
      filter: { category: 'news' },
      pagination_token: 'fetch-cursor',
      include_fields: ['title'],
      limit: 1,
    },
    response: {
      documents: { 'doc-1': document },
      namespace,
      usage,
      pagination: { next: 'fetch-next' },
    },
    expected: {
      documents: { 'doc-1': document },
      namespace,
      usage: { readUnits: 2 },
      pagination: { next: 'fetch-next' },
    },
  },
  {
    name: 'list',
    call: (index) =>
      index.listDocuments({
        prefix: 'doc-',
        limit: 1,
        paginationToken: 'list-cursor',
      }),
    body: { prefix: 'doc-', limit: 1, pagination_token: 'list-cursor' },
    response: {
      documents: [{ _id: 'doc-1' }],
      namespace,
      usage,
      pagination: { next: 'list-next' },
    },
    expected: {
      documents: [{ _id: 'doc-1' }],
      namespace,
      usage: { readUnits: 2 },
      pagination: { next: 'list-next' },
    },
  },
  {
    name: 'update',
    call: (index) =>
      index.updateDocuments({
        filter: { category: 'news' },
        setFields: { title: 'Updated' },
        removeFields: ['oldTitle'],
      }),
    body: {
      filter: { category: 'news' },
      set_fields: { title: 'Updated' },
      remove_fields: ['oldTitle'],
    },
    response: { matched_records: 1 },
    expected: { matchedRecords: 1 },
  },
  {
    name: 'delete',
    call: (index) => index.deleteDocuments({ deleteAll: true }),
    body: { delete_all: true },
    response: { matched_records: 1 },
    expected: { matchedRecords: 1 },
  },
];

const json = (body: object, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
const client = (fetchApi: typeof fetch, maxRetries = 0) =>
  new Pinecone({ apiKey: 'mock-wire-key', fetchApi, maxRetries })
    .index({ host, additionalHeaders: { 'x-tenant': 'customer' } })
    .namespace(namespace);
const expectWire = (mock: jest.Mock, operation: Operation) => {
  for (const [url, init] of mock.mock.calls) {
    expect(url).toBe(
      `${host}/namespaces/${encodeURIComponent(namespace)}/documents/${operation.name}`,
    );
    expect(init.method).toBe('POST');
    expect(new Headers(init.headers).get('x-tenant')).toBe('customer');
    expect(new Headers(init.headers).get('X-Pinecone-Api-Version')).toBe(
      '2026-10',
    );
    expect(JSON.parse(init.body)).toEqual(operation.body);
  }
};

describe.each(operations)('$name documents wire contract', (operation) => {
  test('serializes the request and decodes the response through the public client', async () => {
    const transport = jest
      .fn()
      .mockImplementation(async () => json(operation.response));
    await expect(operation.call(client(transport))).resolves.toEqual(
      operation.expected,
    );
    expect(transport).toHaveBeenCalledTimes(1);
    expectWire(transport, operation);
  });

  test('replays the same body after a 503 and preserves decoded success', async () => {
    const transport = jest
      .fn()
      .mockImplementationOnce(async () =>
        json({ error: { code: 'UNAVAILABLE', message: 'Try again' } }, 503),
      )
      .mockImplementationOnce(async () => json(operation.response));
    await expect(operation.call(client(transport, 1))).resolves.toEqual(
      operation.expected,
    );
    expect(transport).toHaveBeenCalledTimes(2);
    expectWire(transport, operation);
  });

  test('stops at its retry budget on repeated nested 5xx errors', async () => {
    const transport = jest
      .fn()
      .mockImplementation(async () =>
        json(
          { status: 500, error: { code: 'INTERNAL', message: 'Unavailable' } },
          500,
        ),
      );
    await expect(operation.call(client(transport, 1))).rejects.toBeInstanceOf(
      PineconeMaxRetriesExceededError,
    );
    expect(transport).toHaveBeenCalledTimes(2);
    expectWire(transport, operation);
  });

  test('does not retry a nested 400 error and retains the API message', async () => {
    const transport = jest.fn().mockImplementation(async () =>
      json(
        {
          status: 400,
          error: {
            code: 'INVALID_ARGUMENT',
            message: 'Invalid document request',
          },
        },
        400,
      ),
    );
    const result = operation.call(client(transport, 3));
    await expect(result).rejects.toBeInstanceOf(PineconeBadRequestError);
    await expect(result).rejects.toHaveProperty(
      'message',
      expect.stringMatching(
        /returned HTTP status 400\. Invalid document request$/,
      ),
    );
    expect(transport).toHaveBeenCalledTimes(1);
  });

  test('preserves a nested 429 without retrying under the current 5xx-only policy', async () => {
    const transport = jest.fn().mockImplementation(async () =>
      json(
        {
          status: 429,
          error: { code: 'RESOURCE_EXHAUSTED', message: 'Too many requests' },
        },
        429,
      ),
    );
    const response = operation.call(client(transport, 3));
    await expect(response).rejects.toBeInstanceOf(PineconeUnmappedHttpError);
    await expect(response).rejects.toThrow('Too many requests');
    expect(transport).toHaveBeenCalledTimes(1);
    expectWire(transport, operation);
  });
});

test('preserves a null score in a decoded document search hit', async () => {
  const response = {
    matches: [{ ...document, _score: null }],
    namespace,
    usage,
  };
  const transport = jest.fn().mockImplementation(async () => json(response));
  const result = await client(transport).searchDocuments({
    scoreBy: [{ type: 'text', field: 'title', query: 'Hello' }],
    topK: 1,
  });
  expect(result.matches).toEqual(response.matches);
  expect(result.matches[0]._score).toBeNull();
});

const scoring: SearchDocumentsOptions['scoreBy'][] = [
  [{ type: 'dense_vector', fields: ['embedding'], values: [0.1, 0.2] }],
  [
    {
      type: 'sparse_vector',
      fields: ['sparse'],
      sparseValues: { indices: [1, 9], values: [0.5, 0.7] },
    },
  ],
  [{ type: 'text', fields: ['title'], query: 'Hello' }],
  [{ type: 'query_string', query: 'title:Hello' }],
  [
    { type: 'dense_vector', fields: ['embedding'], values: [0.1, 0.2] },
    { type: 'text', fields: ['title'], query: 'Hello' },
  ],
  [{ type: 'query_string', fields: ['title'], query: 'Hello' }],
  [{ type: 'future_scoring', fields: ['title'], query: 'Hello' }],
];
test.each(
  scoring.map((scoreBy, index) => ({
    scoreBy,
    wire:
      index === 1
        ? [
            {
              type: 'sparse_vector',
              fields: ['sparse'],
              sparse_values: { indices: [1, 9], values: [0.5, 0.7] },
            },
          ]
        : scoreBy,
  })),
)('preserves scoring clauses $scoreBy', async ({ scoreBy, wire }) => {
  const transport = jest
    .fn()
    .mockImplementation(async () => json({ matches: [], namespace, usage }));
  await client(transport).searchDocuments({ scoreBy, topK: 3 });
  expect(JSON.parse(transport.mock.calls[0][1].body)).toEqual({
    score_by: wire,
    top_k: 3,
  });
});

const searchBody = async (options: SearchDocumentsOptions) => {
  const transport = jest
    .fn()
    .mockImplementation(async () => json({ matches: [], namespace, usage }));
  await client(transport).searchDocuments(options);
  return JSON.parse(transport.mock.calls[0][1].body);
};

test('sends rank fusion settings and clause aliases in snake_case', async () => {
  const body = await searchBody({
    scoreBy: [
      { type: 'text', fields: ['title'], query: 'Hello', alias: 'lexical' },
      {
        type: 'dense_vector',
        field: 'embedding',
        values: [0.1, 0.2],
        alias: 'semantic',
      },
    ],
    fusion: {
      type: 'rrf',
      rankConstant: 30,
      clauses: {
        lexical: { weight: 2, window: 50 },
        semantic: { weight: 1, window: 300 },
      },
      includeScores: true,
    },
    topK: 3,
  });
  expect(body).toEqual({
    score_by: [
      { type: 'text', fields: ['title'], query: 'Hello', alias: 'lexical' },
      {
        type: 'dense_vector',
        field: 'embedding',
        values: [0.1, 0.2],
        alias: 'semantic',
      },
    ],
    fusion: {
      type: 'rrf',
      rank_constant: 30,
      clauses: {
        lexical: { weight: 2, window: 50 },
        semantic: { weight: 1, window: 300 },
      },
      include_scores: true,
    },
    top_k: 3,
  });
});

test('treats a null fusion.clauses as omitted', async () => {
  const scoreBy = [
    { type: 'text', fields: ['title'], query: 'Hello', alias: 'a' },
    { type: 'query_string', query: 'title:Hello', alias: 'b' },
  ];
  const body = await searchBody({
    scoreBy,
    fusion: { type: 'rrf', clauses: null } as unknown as DocumentSearchFusion,
    topK: 3,
  });
  expect(body.fusion).toEqual({ type: 'rrf' });
});

test('sends a fusion window and the minimal fusion block', async () => {
  const scoreBy = [
    { type: 'text', fields: ['title'], query: 'Hello' },
    { type: 'embed', field: 'body', query: 'Hello' },
  ];
  expect(
    await searchBody({
      scoreBy,
      fusion: { type: 'rrf', window: 200 },
      topK: 3,
    }),
  ).toEqual({
    score_by: scoreBy,
    fusion: { type: 'rrf', window: 200 },
    top_k: 3,
  });
  expect(
    await searchBody({ scoreBy, fusion: { type: 'rrf' }, topK: 3 }),
  ).toEqual({ score_by: scoreBy, fusion: { type: 'rrf' }, top_k: 3 });
});

// The API owns these rules, so the SDK sends them for the API to judge.
test.each<{ name: string; fusion: DocumentSearchFusion }>([
  {
    name: 'a zero weight',
    fusion: { type: 'rrf', clauses: { a: { weight: 0 }, b: { weight: 0 } } },
  },
  {
    name: 'an alias key that names no clause',
    fusion: { type: 'rrf', clauses: { missing: { weight: 1 } } },
  },
  { name: 'an unrecognized type', fusion: { type: 'future_fusion' } },
  { name: 'a window below topK', fusion: { type: 'rrf', window: 1 } },
])('sends $name unchanged', async ({ fusion }) => {
  const scoreBy = [
    { type: 'text', fields: ['title'], query: 'Hello', alias: 'a' },
    { type: 'query_string', query: 'title:Hello', alias: 'b' },
  ];
  const body = await searchBody({ scoreBy, fusion, topK: 3 });
  expect(body.fusion).toEqual(fusion);
  expect(body.score_by).toEqual(scoreBy);
});

test('sends an alias on an unfused search', async () => {
  const scoreBy = [
    { type: 'text', fields: ['title'], query: 'Hello', alias: 'only' },
  ];
  expect(await searchBody({ scoreBy, topK: 3 })).toEqual({
    score_by: scoreBy,
    top_k: 3,
  });
});

test.each([
  ['fusion.window', { type: 'rrf', window: NaN }],
  ['fusion.rankConstant', { type: 'rrf', rankConstant: Infinity }],
  [
    'fusion.clauses["my clause"].weight',
    { type: 'rrf', clauses: { 'my clause': { weight: -Infinity } } },
  ],
  [
    'fusion.clauses["a"].window',
    { type: 'rrf', clauses: { a: { window: NaN } } },
  ],
])(
  'rejects a non-finite %s without sending a request',
  async (argumentName, fusion) => {
    const transport = jest.fn();
    const result = client(transport).searchDocuments({
      scoreBy: [
        { type: 'text', fields: ['title'], query: 'Hello', alias: 'a' },
        { type: 'query_string', query: 'title:Hello', alias: 'b' },
      ],
      fusion,
      topK: 3,
    });
    await expect(result).rejects.toBeInstanceOf(PineconeArgumentError);
    await expect(result).rejects.toThrow(`\`${argumentName}\``);
    expect(transport).not.toHaveBeenCalled();
  },
);

test('decodes per-clause scores in a fused search, null entries included', async () => {
  const matches = [
    {
      _id: 'doc-7',
      _score: 0.0327,
      title: 'Hello',
      _clauses: [
        { rank: 1, score: 9.84 },
        { rank: 2, score: null },
      ],
    },
    {
      _id: 'doc-2',
      _score: 0.0161,
      _clauses: [null, { rank: 1, score: 0.89 }],
    },
  ];
  const transport = jest
    .fn()
    .mockImplementation(async () => json({ matches, namespace, usage }));
  const result = await client(transport).documents.search({
    scoreBy: [
      { type: 'text', fields: ['title'], query: 'Hello' },
      { type: 'embed', field: 'body', query: 'Hello' },
    ],
    fusion: { type: 'rrf', includeScores: true },
    topK: 2,
    includeFields: ['title'],
  });
  expect(result.matches).toEqual(matches);
  expect(result.matches[0]._clauses?.[1]?.score).toBeNull();
  expect(result.matches[1]._clauses?.[0]).toBeNull();
});

test('leaves _clauses absent when the response has none', async () => {
  const transport = jest
    .fn()
    .mockImplementation(async () =>
      json({ matches: [{ _id: 'doc-1', _score: 0.5 }], namespace, usage }),
    );
  const result = await client(transport).searchDocuments({
    scoreBy: [{ type: 'text', fields: ['title'], query: 'Hello' }],
    topK: 1,
  });
  expect(result.matches[0]).not.toHaveProperty('_clauses');
});
