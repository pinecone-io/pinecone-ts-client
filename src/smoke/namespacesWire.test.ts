import { Index, Pinecone } from '../index';

const host = 'https://namespaces.test.pinecone.io';
const namespace = 'tenant / 東京';
const wireDescription = {
  name: namespace,
  record_count: '12',
  schema: { fields: { category: { filterable: true } } },
};
const description = {
  name: namespace,
  recordCount: '12',
  schema: { fields: { category: { filterable: true } } },
};
const operations: Array<{
  name: string;
  call: (index: Index) => Promise<unknown>;
  legacyCall: (index: Index) => Promise<unknown>;
  method: string;
  path: string;
  body?: object;
  response: object;
  expected: unknown;
}> = [
  {
    name: 'create',
    call: (index) =>
      index.namespaces.create({
        name: namespace,
        schema: { fields: { category: { filterable: true } } },
      }),
    legacyCall: (index) =>
      index.createNamespace({
        name: namespace,
        schema: { fields: { category: { filterable: true } } },
      }),
    method: 'POST',
    path: '/namespaces',
    body: {
      name: namespace,
      schema: { fields: { category: { filterable: true } } },
    },
    response: wireDescription,
    expected: description,
  },
  {
    name: 'describe',
    call: (index) => index.namespaces.describe(namespace),
    legacyCall: (index) => index.describeNamespace(namespace),
    method: 'GET',
    path: `/namespaces/${encodeURIComponent(namespace)}`,
    response: wireDescription,
    expected: description,
  },
  {
    name: 'delete',
    call: (index) => index.namespaces.delete(namespace),
    legacyCall: (index) => index.deleteNamespace(namespace),
    method: 'DELETE',
    path: `/namespaces/${encodeURIComponent(namespace)}`,
    response: {},
    expected: undefined,
  },
  {
    name: 'list',
    call: (index) =>
      index.namespaces.list({
        limit: 2,
        prefix: 'tenant',
        paginationToken: 'next/page',
      }),
    legacyCall: (index) =>
      index.listNamespaces({
        limit: 2,
        prefix: 'tenant',
        paginationToken: 'next/page',
      }),
    method: 'GET',
    path: '/namespaces?limit=2&paginationToken=next%2Fpage&prefix=tenant',
    response: {
      namespaces: [wireDescription],
      pagination: { next: 'another-page' },
    },
    expected: {
      namespaces: [description],
      pagination: { next: 'another-page' },
    },
  },
];

const scopedIndex = (transport: jest.Mock) =>
  new Pinecone({
    apiKey: 'mock-key',
    fetchApi: transport,
    maxRetries: 0,
  })
    .index({ host, additionalHeaders: { 'x-tenant': 'customer' } })
    .namespace('scoped');

const jsonTransport = (response: object) =>
  jest.fn().mockImplementation(
    async () =>
      new Response(JSON.stringify(response), {
        headers: { 'Content-Type': 'application/json' },
      }),
  );

const captured = (transport: jest.Mock) => {
  const [url, init] = transport.mock.calls[0];
  const headers = Object.fromEntries(
    [...new Headers(init.headers).entries()].filter(
      ([name]) => name !== 'user-agent',
    ),
  );
  return { url, method: init.method, headers, body: init.body };
};

test.each(operations)(
  'namespace $name uses the 2026-07 wire contract',
  async (operation) => {
    const transport = jsonTransport(operation.response);
    const index = scopedIndex(transport);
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

test.each(operations)(
  'deprecated flat namespace $name sends the same request as index.namespaces',
  async (operation) => {
    const current = jsonTransport(operation.response);
    const legacy = jsonTransport(operation.response);

    const currentResult = await operation.call(scopedIndex(current));
    const legacyResult = await operation.legacyCall(scopedIndex(legacy));

    expect(legacyResult).toEqual(currentResult);
    expect(legacy).toHaveBeenCalledTimes(1);
    expect(captured(legacy)).toEqual(captured(current));
  },
);
