import { AdminClient, Errors, Pinecone } from '../index';

const control = 'https://api.build.test.pinecone.io';
const host = 'https://build-idx.svc.test.pinecone.io';

const setup = () => {
  const fetchApi = jest.fn(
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
