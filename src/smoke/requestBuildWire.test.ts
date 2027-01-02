import { AdminClient, Errors, Pinecone } from '../index';

const control = 'https://api.build.test.pinecone.io';
const host = 'https://build-idx.svc.test.pinecone.io';

const setup = () => {
  const fetchApi = jest.fn<ReturnType<typeof fetch>, Parameters<typeof fetch>>(
    async () =>
      new Response('{}', {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
  );
  const pc = new Pinecone({
    apiKey: 'mock-key',
    controllerHostUrl: control,
    maxRetries: 0,
    fetchApi,
  });
  return { pc, index: pc.index({ host }), fetchApi };
};

const circular = (): Record<string, unknown> => {
  const o: Record<string, unknown> = {};
  o.self = o;
  return o;
};

type Setup = ReturnType<typeof setup>;
const cases: Array<[string, (s: Setup) => Promise<unknown>, RegExp]> = [
  [
    'upsert with BigInt metadata',
    ({ index }) =>
      index.upsert({
        records: [
          { id: '1', values: [1], metadata: { a: BigInt(1) } as never },
        ],
      }),
    /BigInt/,
  ],
  [
    'upsert with circular metadata',
    ({ index }) =>
      index.upsert({
        records: [{ id: '1', values: [1], metadata: circular() as never }],
      }),
    /circular/i,
  ],
  [
    'embed with circular parameters',
    ({ pc }) =>
      pc.inference.embed({
        model: 'm',
        inputs: ['a'],
        parameters: circular() as never,
      }),
    /circular/i,
  ],
];

describe('request construction failures', () => {
  test.each(cases)(
    '%s raises PineconeArgumentError without calling fetch',
    async (_name, call, message) => {
      const s = setup();
      const error = await call(s).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(Errors.PineconeArgumentError);
      expect((error as Error).message).toMatch(
        /^The SDK could not build the request: /,
      );
      expect((error as Error).message).toMatch(message);
      expect((error as Error).cause).toBeInstanceOf(TypeError);
      expect(s.fetchApi).not.toHaveBeenCalled();
    },
  );
});

test('a circular filter is refused by the filter check, naming the path, without calling fetch', async () => {
  const s = setup();
  const error = await s.index
    .query({ vector: [1], topK: 1, filter: circular() as never })
    .catch((e: unknown) => e);
  expect(error).toBeInstanceOf(Errors.PineconeArgumentError);
  expect((error as Error).message).toMatch(
    /^`filter\.self` is a circular reference in query/,
  );
  expect(s.fetchApi).not.toHaveBeenCalled();
});

describe('metadata filters for stats and deletes', () => {
  test.each([{ published: false }, { revision: 0 }])(
    'sends shorthand equality %j unchanged for counts and deletes',
    async (filter) => {
      const { index, fetchApi } = setup();
      await index.describeIndexStats({ filter });
      await index.deleteMany({ filter, namespace: 'items' });
      const requests = fetchApi.mock.calls.map(([url, init]) => [
        url,
        JSON.parse(String(init?.body)),
      ]);
      expect(requests).toEqual([
        [`${host}/describe_index_stats`, { filter }],
        [`${host}/vectors/delete`, { filter, namespace: 'items' }],
      ]);
    },
  );

  test('rejects an undefined range bound before it disappears from the request', async () => {
    const { index, fetchApi } = setup();
    await expect(
      index.describeIndexStats({
        filter: { price: { $gte: 1, $lt: undefined } },
      }),
    ).rejects.toThrow('`filter.price.$lt` is undefined in describeIndexStats');
    expect(fetchApi).not.toHaveBeenCalled();
  });
});

describe('transport failures before the URL is captured', () => {
  test('a token-exchange fetch failure raises PineconeConnectionError', async () => {
    const fetchApi = jest.fn(async () => {
      throw new TypeError('fetch failed');
    });
    const admin = new AdminClient({
      clientId: 'id',
      clientSecret: 'secret',
      controllerHostUrl: control,
      fetchApi,
    });
    const error = await admin.projects.list().catch((e: unknown) => e);
    expect(error).toBeInstanceOf(Errors.PineconeConnectionError);
    expect(error).not.toBeInstanceOf(Errors.PineconeArgumentError);
    expect(fetchApi).toHaveBeenCalled();
  });
});
