import { inspect } from 'util';
import { Pinecone } from '../pinecone';

const API_KEY = 'sk-sentinel-never-print-0001';

const fetchApi = jest.fn(
  async () =>
    new Response('{}', {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    }),
);

const settle = async (call: () => Promise<unknown>) => {
  try {
    await call();
  } catch {
    // Only the side effect matters: the call makes the provider build its generated client.
  }
};

const clientObjects = async () => {
  const pc = new Pinecone({ apiKey: API_KEY, fetchApi, maxRetries: 0 });
  const index = pc.index({ name: 'idx', host: 'https://idx.example.io' });
  const namespaced = index.namespace('ns');
  const assistant = pc.assistant({
    name: 'asst',
    host: 'https://asst.example.io',
  });

  await settle(() => index.describeIndexStats());
  await settle(() => namespaced.fetch({ ids: ['a'] }));
  await settle(() => index.namespaces.list());
  await settle(() => index.documents.fetch({ ids: ['a'] }));
  await settle(() => pc.indexes.list());
  await settle(() => pc.inference.listModels());
  await settle(() => assistant.listFiles());

  return {
    pc,
    index,
    namespaced,
    assistant,
    indexes: pc.indexes,
    inference: pc.inference,
    config: pc.getConfig(),
  };
};

describe('client objects do not expose the API key', () => {
  test.each([
    ['util.inspect', (o: unknown) => inspect(o)],
    ['util.inspect at full depth', (o: unknown) => inspect(o, { depth: null })],
    ['JSON.stringify', (o: unknown) => JSON.stringify(o) ?? ''],
  ])('%s of every client object omits the key', async (_label, render) => {
    const objects = await clientObjects();
    for (const [name, object] of Object.entries(objects)) {
      expect({ name, text: render(object) }).not.toEqual({
        name,
        text: expect.stringContaining(API_KEY),
      });
    }
  });

  test('the configuration still carries the key for callers that read or copy it', async () => {
    const { pc } = await clientObjects();
    const config = pc.getConfig();

    expect(config.apiKey).toBe(API_KEY);
    expect({ ...config }.apiKey).toBe(API_KEY);
    expect(inspect(config)).toContain('***REDACTED***');
  });

  test('requests still send the key', async () => {
    fetchApi.mockClear();
    const { index } = await clientObjects();
    await settle(() => index.describeIndexStats());

    const headers = new Headers(
      (fetchApi.mock.calls.at(-1) as unknown as [string, RequestInit])[1]
        .headers,
    );
    expect(headers.get('Api-Key')).toBe(API_KEY);
  });
});
