import { Errors, Index, NamespaceAliases, Pinecone } from '../index';

const host = 'https://aliases.test.pinecone.io';
const wireDescription = {
  name: 'products',
  target_namespace: 'products-2026-10',
  created_at: '2026-10-01T00:00:00Z',
  updated_at: '2026-10-02T00:00:00Z',
};
const description = {
  name: 'products',
  targetNamespace: 'products-2026-10',
  createdAt: new Date('2026-10-01T00:00:00Z'),
  updatedAt: new Date('2026-10-02T00:00:00Z'),
};

// Any request that escapes the injected transport must fail, not reach a real
// Pinecone host.
const realFetch = globalThis.fetch;
beforeAll(() => {
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = new URL(typeof input === 'string' ? input : input.toString());
    if (!['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) {
      throw new Error(`network blocked in tests: ${url.href}`);
    }
    return realFetch(input);
  }) as typeof fetch;
});
afterAll(() => {
  globalThis.fetch = realFetch;
});

const indexWith = (
  status: number,
  body: unknown,
): { index: Index; transport: jest.Mock } => {
  const transport = jest.fn().mockImplementation(
    async () =>
      new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json' },
      }),
  );
  const index = new Pinecone({
    apiKey: 'mock-key',
    fetchApi: transport,
    maxRetries: 0,
  }).index({ host, additionalHeaders: { 'x-tenant': 'customer' } });
  return { index, transport };
};

const operations: Array<{
  name: string;
  call: (index: Index) => Promise<unknown>;
  method: string;
  path: string;
  body?: object;
  response: object;
  expected: unknown;
}> = [
  {
    name: 'create',
    call: (index) =>
      index.namespaceAliases.create({
        name: 'products',
        targetNamespace: 'products-2026-10',
      }),
    method: 'POST',
    path: '/namespace-aliases',
    body: { name: 'products', target_namespace: 'products-2026-10' },
    response: wireDescription,
    expected: description,
  },
  {
    name: 'describe',
    call: (index) => index.namespaceAliases.describe('tenant / 東京'),
    method: 'GET',
    path: `/namespace-aliases/${encodeURIComponent('tenant / 東京')}`,
    response: wireDescription,
    expected: description,
  },
  {
    name: 'update',
    call: (index) =>
      index.namespaceAliases.update({
        name: 'products',
        targetNamespace: 'products-2026-10',
      }),
    method: 'PATCH',
    path: '/namespace-aliases/products',
    body: { target_namespace: 'products-2026-10' },
    response: wireDescription,
    expected: description,
  },
  {
    name: 'delete',
    call: (index) => index.namespaceAliases.delete('products'),
    method: 'DELETE',
    path: '/namespace-aliases/products',
    response: {},
    expected: undefined,
  },
  {
    name: 'list',
    call: (index) =>
      index.namespaceAliases.list({
        limit: 2,
        prefix: 'prod',
        targetNamespace: 'products-2026-10',
        paginationToken: 'next/page',
      }),
    method: 'GET',
    path: '/namespace-aliases?limit=2&paginationToken=next%2Fpage&prefix=prod&target_namespace=products-2026-10',
    response: {
      namespace_aliases: [wireDescription],
      pagination: { next: 'another-page' },
      total_count: 3,
    },
    expected: {
      namespaceAliases: [description],
      pagination: { next: 'another-page' },
      totalCount: 3,
    },
  },
];

test.each(operations)(
  'namespace alias $name uses the wire contract',
  async (operation) => {
    const { index, transport } = indexWith(200, operation.response);
    await expect(operation.call(index)).resolves.toEqual(operation.expected);
    expect(transport).toHaveBeenCalledTimes(1);
    const [url, init] = transport.mock.calls[0];
    expect(url).toBe(`${host}${operation.path}`);
    expect(init.method).toBe(operation.method);
    expect(new Headers(init.headers).get('x-tenant')).toBe('customer');
    expect(new Headers(init.headers).get('X-Pinecone-Api-Version')).toBe(
      '2026-10',
    );
    expect(init.body === undefined ? undefined : JSON.parse(init.body)).toEqual(
      operation.body,
    );
  },
);

test('namespaceAliases.list follows pagination.next until it is absent', async () => {
  const pages = [
    {
      namespace_aliases: [wireDescription],
      pagination: { next: 'page-2' },
      total_count: 2,
    },
    {
      namespace_aliases: [{ ...wireDescription, name: 'products-archive' }],
      total_count: 2,
    },
  ];
  const transport = jest.fn().mockImplementation(
    async () =>
      new Response(JSON.stringify(pages.shift()), {
        headers: { 'Content-Type': 'application/json' },
      }),
  );
  const index = new Pinecone({
    apiKey: 'mock-key',
    fetchApi: transport,
    maxRetries: 0,
  }).index({ host });

  const names: string[] = [];
  let paginationToken: string | undefined;
  do {
    const page = await index.namespaceAliases.list({ paginationToken });
    names.push(...(page.namespaceAliases ?? []).map((alias) => alias.name));
    paginationToken = page.pagination?.next;
  } while (paginationToken);

  expect(names).toEqual(['products', 'products-archive']);
  expect(transport.mock.calls.map(([url]) => url)).toEqual([
    `${host}/namespace-aliases`,
    `${host}/namespace-aliases?paginationToken=page-2`,
  ]);
});

const caught = async (call: () => Promise<unknown>): Promise<unknown> => {
  try {
    await call();
  } catch (error) {
    return error;
  }
  throw new Error('expected the call to throw');
};

describe('namespace alias errors', () => {
  test('describe of a missing alias surfaces ALIAS_NOT_FOUND', async () => {
    const { index } = indexWith(404, {
      code: 5,
      message: "Namespace alias 'products' not found",
      details: [
        {
          '@type': 'type.googleapis.com/google.rpc.ErrorInfo',
          reason: 'ALIAS_NOT_FOUND',
          domain: 'pinecone.io',
          metadata: { alias_name: 'products' },
        },
      ],
    });
    const error = await caught(() =>
      index.namespaceAliases.describe('products'),
    );
    expect(error).toBeInstanceOf(Errors.PineconeNotFoundError);
    const apiError = error as Errors.PineconeApiError;
    expect(apiError.code).toBe('NOT_FOUND');
    expect(apiError.reason).toBe('ALIAS_NOT_FOUND');
    expect(apiError.details).toEqual({ alias_name: 'products' });
  });

  test('deleting a namespace an alias targets surfaces NAMESPACE_TARGETED_BY_ALIAS', async () => {
    const { index } = indexWith(400, {
      code: 9,
      message: "Namespace 'products-2026-10' is targeted by alias 'products'",
      details: [
        {
          '@type': 'type.googleapis.com/google.rpc.ErrorInfo',
          reason: 'NAMESPACE_TARGETED_BY_ALIAS',
          domain: 'pinecone.io',
          metadata: {
            aliases: 'products',
            namespace: 'products-2026-10',
            alias_count: '1',
          },
        },
      ],
    });
    const error = await caught(() =>
      index.namespaces.delete('products-2026-10'),
    );
    expect(error).toBeInstanceOf(Errors.PineconeBadRequestError);
    expect(error).not.toBeInstanceOf(Errors.PineconeFailedPreconditionError);
    const apiError = error as Errors.PineconeApiError;
    expect(apiError.code).toBe('FAILED_PRECONDITION');
    expect(apiError.reason).toBe('NAMESPACE_TARGETED_BY_ALIAS');
    expect(apiError.status).toBe(400);
    expect(apiError.details).toEqual({
      aliases: 'products',
      namespace: 'products-2026-10',
      alias_count: '1',
    });
  });

  test('describing a namespace by an alias name surfaces NAMESPACE_OPERATION_ON_ALIAS', async () => {
    const { index } = indexWith(400, {
      code: 9,
      message:
        "'products' is a namespace alias, not a namespace. Use the namespace alias operations instead.",
      details: [
        {
          '@type': 'type.googleapis.com/google.rpc.ErrorInfo',
          reason: 'NAMESPACE_OPERATION_ON_ALIAS',
          domain: 'pinecone.io',
          metadata: { alias_name: 'products' },
        },
      ],
    });
    const error = await caught(() => index.namespaces.describe('products'));
    expect(error).toBeInstanceOf(Errors.PineconeBadRequestError);
    expect(error).not.toBeInstanceOf(Errors.PineconeFailedPreconditionError);
    const apiError = error as Errors.PineconeApiError;
    expect(apiError.status).toBe(400);
    expect(apiError.code).toBe('FAILED_PRECONDITION');
    expect(apiError.reason).toBe('NAMESPACE_OPERATION_ON_ALIAS');
    expect(apiError.details).toEqual({ alias_name: 'products' });
  });

  test('a vector delete through an alias surfaces WRITE_TO_ALIAS', async () => {
    const { index } = indexWith(400, {
      code: 9,
      message:
        "'products' is a namespace alias. Writes must target a namespace directly.",
      details: [
        {
          '@type': 'type.googleapis.com/google.rpc.ErrorInfo',
          reason: 'WRITE_TO_ALIAS',
          domain: 'pinecone.io',
          metadata: {
            alias_name: 'products',
            target_namespace: 'products-2026-10',
          },
        },
      ],
    });
    const error = await caught(() =>
      index.namespace('products').deleteOne({ id: 'trail-shoe-42' }),
    );
    expect(error).toBeInstanceOf(Errors.PineconeBadRequestError);
    expect(error).not.toBeInstanceOf(Errors.PineconeFailedPreconditionError);
    const apiError = error as Errors.PineconeApiError;
    expect(apiError.code).toBe('FAILED_PRECONDITION');
    expect(apiError.reason).toBe('WRITE_TO_ALIAS');
    expect(apiError.details).toEqual({
      alias_name: 'products',
      target_namespace: 'products-2026-10',
    });
  });

  test('a 501 when aliases are not enabled raises PineconeNotImplementedError', async () => {
    const transport = jest.fn().mockImplementation(
      async () =>
        new Response(
          JSON.stringify({
            code: 12,
            message: 'Namespace aliases are not enabled for this project.',
            details: [
              {
                '@type': 'type.googleapis.com/google.rpc.ErrorInfo',
                reason: 'NAMESPACE_ALIASES_NOT_ENABLED',
                domain: 'pinecone.io',
                metadata: {},
              },
            ],
          }),
          { status: 501, headers: { 'Content-Type': 'application/json' } },
        ),
    );
    const index = new Pinecone({
      apiKey: 'mock-key',
      fetchApi: transport,
      maxRetries: 0,
    }).index({ host });

    const error = await caught(() =>
      index.namespaceAliases.create({
        name: 'products',
        targetNamespace: 'products-2026-10',
      }),
    );
    expect(error).toBeInstanceOf(Errors.PineconeNotImplementedError);
    const apiError = error as Errors.PineconeApiError;
    expect(apiError.status).toBe(501);
    expect(apiError.code).toBe('UNIMPLEMENTED');
    expect(apiError.reason).toBe('NAMESPACE_ALIASES_NOT_ENABLED');
  });

  test('a list limit that is not a positive integer sends no request', async () => {
    const { index, transport } = indexWith(200, {});
    await expect(
      index.namespaceAliases.list({ limit: -1 }),
    ).rejects.toBeInstanceOf(Errors.PineconeArgumentError);
    expect(transport).not.toHaveBeenCalled();
  });

  test('a description with a null timestamp raises PineconeResponseParsingError', async () => {
    const { index } = indexWith(200, { ...wireDescription, created_at: null });
    await expect(
      index.namespaceAliases.describe('products'),
    ).rejects.toBeInstanceOf(Errors.PineconeResponseParsingError);
  });

  test('a client-side validation error sends no request', async () => {
    const { index, transport } = indexWith(200, {});
    await expect(index.namespaceAliases.delete('')).rejects.toBeInstanceOf(
      Errors.PineconeArgumentError,
    );
    expect(transport).not.toHaveBeenCalled();
  });
});

test('Index exposes aliases only through namespaceAliases', () => {
  const index = new Pinecone({ apiKey: 'mock-key', fetchApi: jest.fn() }).index(
    { host },
  );
  expect(index.namespaceAliases).toBeInstanceOf(NamespaceAliases);
  expect(index.namespace('other').namespaceAliases).toBeInstanceOf(
    NamespaceAliases,
  );
  for (const flat of [
    'createNamespaceAlias',
    'describeNamespaceAlias',
    'repointNamespaceAlias',
    'deleteNamespaceAlias',
    'listNamespaceAliases',
  ]) {
    expect(flat in index).toBe(false);
  }
});
