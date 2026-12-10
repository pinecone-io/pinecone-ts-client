import { Pinecone } from '../index';

const control = 'http://127.0.0.1:9';
const LOOPBACK = new Set(['127.0.0.1', 'localhost', '[::1]']);

const capture = () => {
  const sent: Array<Record<string, unknown>> = [];
  const fetchApi = jest.fn(
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      if (!LOOPBACK.has(url.hostname))
        throw new Error(`Test fetch refused a non-loopback host: ${url.host}`);
      sent.push(init?.body ? JSON.parse(String(init.body)) : {});
      return new Response(
        JSON.stringify({
          name: 'idx',
          host: 'idx.test.pinecone.io',
          deployment: {
            deployment_type: 'managed',
            cloud: 'aws',
            region: 'us-east-1',
          },
          schema: { fields: {} },
          deletion_protection: 'disabled',
          status: { ready: true, state: 'Ready' },
          tags: {},
        }),
        { status: 201, headers: { 'content-type': 'application/json' } },
      );
    },
  );
  const pc = new Pinecone({
    apiKey: 'mock-key',
    controllerHostUrl: control,
    maxRetries: 0,
    fetchApi,
  });
  return { pc, sent };
};

describe('read capacity on create', () => {
  test.each([
    [
      'indexes.create',
      (pc: Pinecone, readCapacity: unknown) =>
        pc.indexes.create({
          name: 'idx',
          schema: { fields: {} },
          deployment: {
            deploymentType: 'managed',
            cloud: 'aws',
            region: 'us-east-1',
          },
          readCapacity,
        } as never),
    ],
    [
      'indexes.createForModel',
      (pc: Pinecone, readCapacity: unknown) =>
        pc.indexes.createForModel({
          name: 'idx',
          cloud: 'aws',
          region: 'us-east-1',
          embed: { model: 'm', fieldMap: { text: 'chunk_text' } },
          readCapacity,
        } as never),
    ],
    [
      'backups.createIndex',
      (pc: Pinecone, readCapacity: unknown) =>
        pc.backups.createIndex('b1', { name: 'idx', readCapacity } as never),
    ],
  ])(
    '%s adds scaling Manual to a manual block without scaling',
    async (_name, call) => {
      const { pc, sent } = capture();
      await call(pc, {
        mode: 'Dedicated',
        dedicated: { nodeType: 'b1', manual: { shards: 2, replicas: 3 } },
      });
      expect(sent[0].read_capacity).toEqual({
        mode: 'Dedicated',
        dedicated: {
          node_type: 'b1',
          shards: 2,
          scaling: 'Manual',
          manual: { replicas: 3 },
        },
      });
    },
  );
});
