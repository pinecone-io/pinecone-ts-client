import { Errors, Pinecone } from '../index';

const control = 'http://127.0.0.1:9';
const LOOPBACK = new Set(['127.0.0.1', 'localhost', '[::1]']);

describe('legacy spec view', () => {
  test('a response without deployment throws PineconeIndexPropertyError', async () => {
    const fetchApi = jest.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      if (!LOOPBACK.has(url.hostname))
        throw new Error(`Test fetch refused a non-loopback host: ${url.host}`);
      return new Response(
        JSON.stringify({
          name: 'idx',
          host: 'idx.test.pinecone.io',
          schema: { fields: {} },
          deletion_protection: 'disabled',
          status: { ready: true, state: 'Ready' },
          tags: {},
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    });
    const pc = new Pinecone({
      apiKey: 'mock-key',
      controllerHostUrl: control,
      maxRetries: 0,
      fetchApi,
    });
    const index = await pc.indexes.describe('idx');
    let error: unknown;
    try {
      void index.spec;
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(Errors.PineconeIndexPropertyError);
    expect(error).toMatchObject({ property: 'spec', indexName: 'idx' });
    expect((error as Error).message).toMatch(/has no `deployment`/);
  });
});
