import { Errors, Pinecone } from '../index';
import type { CreateIndexOptions } from '../control/indexes/createIndex';

const control = 'https://open-request.test.pinecone.io';

const createdIndex = {
  name: 'idx',
  host: 'idx.test.pinecone.io',
  deployment: { deployment_type: 'flex' },
  schema: { fields: {} },
  deletion_protection: 'disabled',
  status: { ready: true, state: 'Ready' },
  tags: {},
};

const sentBody = async (options: CreateIndexOptions) => {
  const bodies: unknown[] = [];
  const pc = new Pinecone({
    apiKey: 'mock-key',
    controllerHostUrl: control,
    maxRetries: 0,
    fetchApi: async (_input: RequestInfo | URL, init?: RequestInit) => {
      bodies.push(JSON.parse(String(init?.body)));
      return new Response(JSON.stringify(createdIndex), {
        status: 201,
        headers: { 'content-type': 'application/json' },
      });
    },
  });
  await pc.indexes.create(options);
  expect(bodies).toHaveLength(1);
  return bodies[0] as Record<string, unknown>;
};

describe('indexes.create sends values the SDK does not list as written', () => {
  test('a schema field type', async () => {
    const body = await sentBody({
      name: 'idx',
      schema: {
        fields: { location: { type: 'geo_point', precision: 6 } },
      },
    } as unknown as CreateIndexOptions);
    expect(body.schema).toEqual({
      fields: { location: { type: 'geo_point', precision: 6 } },
    });
  });

  test('a deployment type, under its wire name', async () => {
    const body = await sentBody({
      name: 'idx',
      schema: { fields: {} },
      deployment: { deploymentType: 'flex', zone: 'z1' },
    } as unknown as CreateIndexOptions);
    expect(body.deployment).toEqual({ deployment_type: 'flex', zone: 'z1' });
  });

  test('a read capacity mode', async () => {
    const body = await sentBody({
      name: 'idx',
      schema: { fields: {} },
      readCapacity: { mode: 'Burst', burst: { ceiling: 4 } },
    } as unknown as CreateIndexOptions);
    expect(body.read_capacity).toEqual({
      mode: 'Burst',
      burst: { ceiling: 4 },
    });
  });

  test('a read capacity with a dedicated block and no mode, as Dedicated', async () => {
    const body = await sentBody({
      name: 'idx',
      schema: { fields: {} },
      readCapacity: { dedicated: { nodeType: 'b9', shards: 1 } },
    } as unknown as CreateIndexOptions);
    expect(body.read_capacity).toEqual({
      mode: 'Dedicated',
      dedicated: { node_type: 'b9', shards: 1 },
    });
  });

  test('not an empty read capacity, which is rejected before sending', async () => {
    const fetchApi = jest.fn();
    const pc = new Pinecone({
      apiKey: 'mock-key',
      controllerHostUrl: control,
      maxRetries: 0,
      fetchApi,
    });
    await expect(
      pc.indexes.create({
        name: 'idx',
        schema: { fields: {} },
        readCapacity: {},
      } as unknown as CreateIndexOptions),
    ).rejects.toThrow(Errors.PineconeArgumentError);
    expect(fetchApi).not.toHaveBeenCalled();
  });
});

describe('values the SDK used to refuse reach the server', () => {
  const capture = (status = 200, response: unknown = createdIndex) => {
    const sent: Array<{ path: string; body: Record<string, unknown> }> = [];
    const pc = new Pinecone({
      apiKey: 'mock-key',
      controllerHostUrl: control,
      maxRetries: 0,
      fetchApi: async (input: RequestInfo | URL, init?: RequestInit) => {
        sent.push({
          path: new URL(String(input)).pathname,
          body: JSON.parse(String(init?.body)),
        });
        return new Response(JSON.stringify(response), {
          status,
          headers: { 'content-type': 'application/json' },
        });
      },
    });
    return { pc, sent };
  };

  test('a legacy create metric', async () => {
    const { pc, sent } = capture(201);
    await pc.createIndex({
      name: 'idx',
      dimension: 8,
      metric: 'manhattan',
      spec: { serverless: { cloud: 'aws', region: 'us-east-1' } },
    } as never);
    expect(sent[0].body.schema).toEqual({
      fields: {
        _values: { type: 'dense_vector', dimension: 8, metric: 'manhattan' },
      },
    });
  });

  test('a configure read capacity mode', async () => {
    const { pc, sent } = capture();
    await pc.indexes.configure('idx', {
      readCapacity: { mode: 'Burst' },
    } as never);
    expect(sent[0].body.read_capacity).toEqual({ mode: 'Burst' });
  });

  test('an integrated index metric', async () => {
    const { pc, sent } = capture(201);
    await pc.indexes.createForModel({
      name: 'idx',
      cloud: 'aws',
      region: 'us-east-1',
      embed: {
        model: 'multilingual-e5-large',
        fieldMap: { text: 'chunk_text' },
        metric: 'manhattan',
      },
    } as never);
    expect(sent[0].body.embed).toMatchObject({ metric: 'manhattan' });
  });

  test('a restore deployment type', async () => {
    const { pc, sent } = capture(202, {
      restore_job_id: 'r1',
      index_id: 'i1',
    });
    await pc.backups.createIndex('b1', {
      name: 'restored',
      deployment: { deploymentType: 'pod', environment: 'us-east-1-aws' },
    } as never);
    expect(sent[0].body.deployment).toEqual({
      deployment_type: 'pod',
      environment: 'us-east-1-aws',
    });
  });

  test("the server's 400 reaches the caller", async () => {
    const { pc, sent } = capture(400, {
      error: { code: 'INVALID_ARGUMENT', message: 'Invalid metric' },
      status: 400,
    });
    await expect(
      pc.indexes.createForModel({
        name: 'idx',
        cloud: 'aws',
        region: 'us-east-1',
        embed: {
          model: 'multilingual-e5-large',
          fieldMap: { text: 'chunk_text' },
          metric: 'manhattan',
        },
      } as never),
    ).rejects.toBeInstanceOf(Errors.PineconeBadRequestError);
    expect(sent).toHaveLength(1);
  });
});
