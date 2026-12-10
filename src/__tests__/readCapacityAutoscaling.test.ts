import { Pinecone, Errors } from '../index';
import type {
  ConfigureIndexResourceOptions,
  ReadCapacity,
  ReadCapacityDedicatedConfig,
  ReadCapacityPatch,
  ScalingConfigManual,
} from '../index';
import { hoistManualShards } from '../control/indexes/legacyTranslation';

const indexResponse = (readCapacity?: unknown) => ({
  name: 'drn',
  schema: { fields: {} },
  deployment: { deployment_type: 'managed', cloud: 'aws', region: 'us-east-1' },
  status: { ready: true, state: 'Ready' },
  host: 'example.test',
  deletion_protection: 'disabled',
  tags: null,
  index_id: 'idx',
  ...(readCapacity ? { read_capacity: readCapacity } : {}),
});

const status = {
  state: 'Ready',
  current_replicas: 2,
  current_shards: 3,
};

const jsonResponse = (body: unknown, code = 200) =>
  new Response(JSON.stringify(body), {
    status: code,
    headers: { 'content-type': 'application/json' },
  });

const client = (body: unknown, code = 200) => {
  const fetchApi = jest
    .fn()
    .mockImplementation(async () => jsonResponse(body, code));
  return { pc: new Pinecone({ apiKey: 'placeholder', fetchApi }), fetchApi };
};

type Path =
  | 'create'
  | 'createForModel'
  | 'createFromBackup'
  | 'configure'
  | 'legacyConfigure'
  | 'legacyCreateForModel';

const send = async (path: Path, readCapacity: unknown) => {
  const { pc, fetchApi } = client(indexResponse());
  const capacity = readCapacity as ReadCapacity;
  const original = structuredClone(capacity);
  const embed = {
    model: 'multilingual-e5-large',
    fieldMap: { text: 'text' },
  };
  if (path === 'create')
    await pc.indexes.create({
      name: 'drn',
      schema: {
        fields: { v: { type: 'dense_vector', dimension: 2, metric: 'cosine' } },
      },
      readCapacity: capacity,
    });
  else if (path === 'createForModel')
    await pc.indexes.createForModel({
      name: 'drn',
      cloud: 'aws',
      region: 'us-east-1',
      embed,
      readCapacity: capacity,
    });
  else if (path === 'legacyCreateForModel')
    await pc.createIndexForModel({
      name: 'drn',
      cloud: 'aws',
      region: 'us-east-1',
      embed,
      readCapacity: capacity,
    });
  else if (path === 'createFromBackup')
    await pc.backups.createIndex('backup', {
      name: 'drn',
      readCapacity: capacity,
    });
  else if (path === 'configure')
    await pc.indexes.configure('drn', { readCapacity: capacity });
  else await pc.configureIndex({ name: 'drn', readCapacity: capacity });
  expect(capacity).toEqual(original);
  expect(fetchApi).toHaveBeenCalledTimes(1);
  return JSON.parse(fetchApi.mock.calls[0][1].body).read_capacity;
};

const autoCapacity: ReadCapacity = {
  mode: 'Dedicated',
  dedicated: {
    nodeType: 'b1',
    shards: 2,
    scaling: 'Auto',
    auto: { minReplicas: 1, maxReplicas: 3 },
  },
};

describe.each([
  'create',
  'createForModel',
  'legacyCreateForModel',
  'createFromBackup',
  'configure',
  'legacyConfigure',
] as const)('%s sends Auto read capacity', (path) => {
  test('as scaling Auto with snake_case bounds', async () => {
    expect(await send(path, autoCapacity)).toEqual({
      mode: 'Dedicated',
      dedicated: {
        node_type: 'b1',
        shards: 2,
        scaling: 'Auto',
        auto: { min_replicas: 1, max_replicas: 3 },
      },
    });
  });

  test('without the manual block a 9.x manual.shards leaves behind', async () => {
    const wire = await send(path, {
      mode: 'Dedicated',
      dedicated: {
        nodeType: 'b1',
        scaling: 'Auto',
        manual: { shards: 4 },
        auto: { minReplicas: 2, maxReplicas: 2 },
      },
    });
    expect(wire.dedicated).toEqual({
      node_type: 'b1',
      shards: 4,
      scaling: 'Auto',
      auto: { min_replicas: 2, max_replicas: 2 },
    });
  });

  test('sends a scaling value this SDK does not know as given', async () => {
    const wire = await send(path, {
      mode: 'Dedicated',
      dedicated: { nodeType: 'b1', shards: 1, scaling: 'Elastic' },
    });
    expect(wire.dedicated).toEqual({
      node_type: 'b1',
      shards: 1,
      scaling: 'Elastic',
    });
  });
});

describe.each(['configure', 'legacyConfigure'] as const)(
  '%s Auto patches',
  (path) => {
    test('sends Auto bounds with their scaling', async () => {
      const patch: ReadCapacityPatch = {
        mode: 'Dedicated',
        dedicated: {
          scaling: 'Auto',
          auto: { minReplicas: 1, maxReplicas: 5 },
        },
      };
      expect(await send(path, patch)).toEqual({
        mode: 'Dedicated',
        dedicated: {
          scaling: 'Auto',
          auto: { min_replicas: 1, max_replicas: 5 },
        },
      });
    });

    test('leaves an auto block without scaling for the API to reject', async () => {
      expect(
        await send(path, {
          mode: 'Dedicated',
          dedicated: { auto: { minReplicas: 1, maxReplicas: 5 } },
        }),
      ).toEqual({
        mode: 'Dedicated',
        dedicated: { auto: { min_replicas: 1, max_replicas: 5 } },
      });
    });

    test('adds scaling Manual to a 9.x manual block sent without it', async () => {
      expect(
        await send(path, {
          mode: 'Dedicated',
          dedicated: { manual: { replicas: 3, shards: 2 } },
        }),
      ).toEqual({
        mode: 'Dedicated',
        dedicated: { shards: 2, scaling: 'Manual', manual: { replicas: 3 } },
      });
    });

    test('a shards-only manual block without scaling sends only shards', async () => {
      expect(
        await send(path, {
          mode: 'Dedicated',
          dedicated: { manual: { shards: 2 } },
        }),
      ).toEqual({ mode: 'Dedicated', dedicated: { shards: 2 } });
    });

    test('a shards-only manual block with scaling Manual is a shard resize', async () => {
      expect(
        await send(path, {
          mode: 'Dedicated',
          dedicated: { scaling: 'Manual', manual: { shards: 2 } },
        }),
      ).toEqual({ mode: 'Dedicated', dedicated: { shards: 2 } });
    });

    test('keeps Auto when a shards-only manual block rides along', async () => {
      expect(
        await send(path, {
          mode: 'Dedicated',
          dedicated: {
            scaling: 'Auto',
            auto: { minReplicas: 1, maxReplicas: 5 },
            manual: { shards: 2 },
          },
        }),
      ).toEqual({
        mode: 'Dedicated',
        dedicated: {
          scaling: 'Auto',
          shards: 2,
          auto: { min_replicas: 1, max_replicas: 5 },
        },
      });
    });

    test('switches back to Manual with replicas', async () => {
      const patch: ReadCapacityPatch = {
        mode: 'Dedicated',
        dedicated: { scaling: 'Manual', manual: { replicas: 2 } },
      };
      expect(await send(path, patch)).toEqual({
        mode: 'Dedicated',
        dedicated: { scaling: 'Manual', manual: { replicas: 2 } },
      });
    });
  },
);

const EMPTY_CAPACITY_MESSAGE =
  "readCapacity must set a mode. Pass { mode: 'OnDemand' } or { mode: 'Dedicated', dedicated: { ... } }, or omit readCapacity.";

describe.each([
  'create',
  'createForModel',
  'legacyCreateForModel',
  'createFromBackup',
  'configure',
  'legacyConfigure',
] as const)('%s with an empty readCapacity', (path) => {
  test('throws PineconeArgumentError before any request', async () => {
    const { pc, fetchApi } = client(indexResponse());
    const promise = (async () => {
      const capacity = {} as ReadCapacity;
      if (path === 'create')
        await pc.indexes.create({
          name: 'drn',
          schema: {
            fields: {
              v: { type: 'dense_vector', dimension: 2, metric: 'cosine' },
            },
          },
          readCapacity: capacity,
        });
      else if (path === 'createForModel')
        await pc.indexes.createForModel({
          name: 'drn',
          cloud: 'aws',
          region: 'us-east-1',
          embed: { model: 'multilingual-e5-large', fieldMap: { text: 'text' } },
          readCapacity: capacity,
        });
      else if (path === 'legacyCreateForModel')
        await pc.createIndexForModel({
          name: 'drn',
          cloud: 'aws',
          region: 'us-east-1',
          embed: { model: 'multilingual-e5-large', fieldMap: { text: 'text' } },
          readCapacity: capacity,
        });
      else if (path === 'createFromBackup')
        await pc.backups.createIndex('backup', {
          name: 'drn',
          readCapacity: capacity,
        });
      else if (path === 'configure')
        await pc.indexes.configure('drn', { readCapacity: capacity });
      else await pc.configureIndex({ name: 'drn', readCapacity: capacity });
    })();
    await expect(promise).rejects.toThrow(
      new Errors.PineconeArgumentError(EMPTY_CAPACITY_MESSAGE),
    );
    expect(fetchApi).not.toHaveBeenCalled();
  });

  test('sends a dedicated block without mode as Dedicated, block intact', async () => {
    expect(
      await send(path, {
        dedicated: {
          nodeType: 'b1',
          shards: 2,
          scaling: 'Auto',
          auto: { minReplicas: 1, maxReplicas: 3 },
        },
      }),
    ).toEqual({
      mode: 'Dedicated',
      dedicated: {
        node_type: 'b1',
        shards: 2,
        scaling: 'Auto',
        auto: { min_replicas: 1, max_replicas: 3 },
      },
    });
  });

  test('still sends an explicit OnDemand mode', async () => {
    expect(await send(path, { mode: 'OnDemand' })).toEqual({
      mode: 'OnDemand',
    });
  });
});

describe('legacy spec readCapacity', () => {
  test.each([
    ['pc.createIndex', 'legacy'],
    ['pc.indexes.create', 'namespaced'],
  ] as const)(
    '%s rejects an empty spec.serverless.readCapacity before any request',
    async (_label, entry) => {
      const { pc, fetchApi } = client(indexResponse());
      const options = {
        name: 'drn',
        dimension: 2,
        metric: 'cosine' as const,
        spec: {
          serverless: {
            cloud: 'aws',
            region: 'us-east-1',
            readCapacity: {} as ReadCapacity,
          },
        },
      };
      const promise =
        entry === 'legacy'
          ? pc.createIndex(options)
          : pc.indexes.create(options);
      await expect(promise).rejects.toThrow(
        new Errors.PineconeArgumentError(EMPTY_CAPACITY_MESSAGE),
      );
      expect(fetchApi).not.toHaveBeenCalled();
    },
  );

  test('stays optional: a spec without readCapacity sends none', async () => {
    const { pc, fetchApi } = client(indexResponse());
    await pc.createIndex({
      name: 'drn',
      dimension: 2,
      metric: 'cosine',
      spec: { serverless: { cloud: 'aws', region: 'us-east-1' } },
    });
    expect(fetchApi).toHaveBeenCalledTimes(1);
    expect(JSON.parse(fetchApi.mock.calls[0][1].body)).not.toHaveProperty(
      'read_capacity',
    );
  });

  test('sends a flat legacy Dedicated capacity unchanged', async () => {
    const { pc, fetchApi } = client(indexResponse());
    await pc.createIndex({
      name: 'drn',
      dimension: 2,
      metric: 'cosine',
      spec: {
        serverless: {
          cloud: 'aws',
          region: 'us-east-1',
          readCapacity: {
            mode: 'Dedicated',
            nodeType: 'b1',
            manual: { replicas: 1, shards: 2 },
          } as unknown as ReadCapacity,
        },
      },
    });
    expect(JSON.parse(fetchApi.mock.calls[0][1].body).read_capacity).toEqual({
      mode: 'Dedicated',
      dedicated: {
        node_type: 'b1',
        scaling: 'Manual',
        shards: 2,
        manual: { replicas: 1 },
      },
    });
  });
});

describe('hoistManualShards', () => {
  test('keeps an empty manual beside Manual so the API names the missing replicas', () => {
    expect(
      hoistManualShards({
        mode: 'Dedicated',
        dedicated: { scaling: 'Manual', manual: { shards: 2 } },
      }),
    ).toEqual({
      mode: 'Dedicated',
      dedicated: { scaling: 'Manual', shards: 2, manual: {} },
    });
  });

  test('keeps replicas beside Auto for the API to reject', () => {
    expect(
      hoistManualShards({
        mode: 'Dedicated',
        dedicated: { scaling: 'Auto', manual: { replicas: 1, shards: 2 } },
      }),
    ).toEqual({
      mode: 'Dedicated',
      dedicated: { scaling: 'Auto', shards: 2, manual: { replicas: 1 } },
    });
  });
});

describe('decoding read capacity', () => {
  const describeWith = async (readCapacity: unknown) => {
    const { pc } = client(indexResponse(readCapacity));
    return pc.indexes.describe('drn');
  };

  test('decodes Auto bounds and the live replica count', async () => {
    const index = await describeWith({
      mode: 'Dedicated',
      dedicated: {
        node_type: 'b1',
        shards: 3,
        scaling: 'Auto',
        auto: { min_replicas: 1, max_replicas: 4 },
      },
      status,
    });
    expect(index.readCapacity).toEqual({
      mode: 'Dedicated',
      dedicated: {
        nodeType: 'b1',
        shards: 3,
        scaling: 'Auto',
        auto: { minReplicas: 1, maxReplicas: 4 },
      },
      status: {
        state: 'Ready',
        currentReplicas: 2,
        currentShards: 3,
      },
    });
  });

  test('passes an unknown scaling value through', async () => {
    const index = await describeWith({
      mode: 'Dedicated',
      dedicated: { node_type: 'x9', shards: 1, scaling: 'Elastic' },
      status,
    });
    if (index.readCapacity?.mode !== 'Dedicated') throw new Error('mode');
    expect(index.readCapacity.dedicated.scaling).toBe('Elastic');
    expect(index.readCapacity.dedicated.nodeType).toBe('x9');
  });

  describe('deprecated manual.shards', () => {
    const manualCapacity = {
      mode: 'Dedicated',
      dedicated: {
        node_type: 'b1',
        shards: 3,
        scaling: 'Manual',
        manual: { replicas: 2 },
      },
      status,
    };

    test('reads dedicated.shards', async () => {
      const index = await describeWith(manualCapacity);
      if (index.readCapacity?.mode !== 'Dedicated') throw new Error('mode');
      const manual = index.readCapacity.dedicated.manual!;
      expect(manual.shards).toBe(3);
      index.readCapacity.dedicated.shards = 5;
      expect(manual.shards).toBe(5);
    });

    test('stays out of serialization and equality', async () => {
      const index = await describeWith(manualCapacity);
      if (index.readCapacity?.mode !== 'Dedicated') throw new Error('mode');
      expect(index.readCapacity.dedicated.manual).toEqual({ replicas: 2 });
      expect(JSON.stringify(index.readCapacity.dedicated.manual)).toBe(
        '{"replicas":2}',
      );
    });

    test('reaches the legacy spec.serverless.readCapacity accessor', async () => {
      const index = await describeWith(manualCapacity);
      if (!('serverless' in index.spec)) throw new Error('serverless');
      const legacy = index.spec.serverless.readCapacity;
      if (legacy?.mode !== 'Dedicated') throw new Error('mode');
      expect(legacy.dedicated.manual?.shards).toBe(3);
    });

    test('is set on every listed index, legacy spec included', async () => {
      const { pc } = client({
        indexes: [indexResponse(manualCapacity)],
        incompatible_indexes: [],
      });
      const { indexes } = await pc.indexes.list();
      const capacity = indexes?.[0].readCapacity;
      if (capacity?.mode !== 'Dedicated') throw new Error('mode');
      expect(capacity.dedicated.manual?.shards).toBe(3);
      const spec = indexes![0].spec;
      if (!('serverless' in spec)) throw new Error('serverless');
      const legacy = spec.serverless.readCapacity;
      if (legacy?.mode !== 'Dedicated') throw new Error('mode');
      expect(legacy.dedicated.manual?.shards).toBe(3);
    });

    test('reaches the legacy spec.byoc.readCapacity accessor', async () => {
      const { pc } = client({
        ...indexResponse(manualCapacity),
        deployment: { deployment_type: 'byoc', environment: 'aws-byoc-1' },
      });
      const index = await pc.indexes.describe('drn');
      if (!('byoc' in index.spec)) throw new Error('byoc');
      const legacy = index.spec.byoc.readCapacity;
      if (legacy?.mode !== 'Dedicated') throw new Error('mode');
      expect(legacy.dedicated.manual?.shards).toBe(3);
    });

    test('is not invented for Auto scaling', async () => {
      const index = await describeWith({
        mode: 'Dedicated',
        dedicated: {
          node_type: 'b1',
          shards: 3,
          scaling: 'Auto',
          auto: { min_replicas: 1, max_replicas: 4 },
        },
        status,
      });
      if (index.readCapacity?.mode !== 'Dedicated') throw new Error('mode');
      expect(index.readCapacity.dedicated.manual).toBeUndefined();
    });
  });
});

describe.each([
  ['omitted', undefined],
  ['null', null],
] as const)('a response with read_capacity %s', (_, readCapacity) => {
  const body = (deployment?: unknown) => {
    const response: Record<string, unknown> = { ...indexResponse() };
    if (readCapacity === null) response.read_capacity = null;
    if (deployment) response.deployment = deployment;
    return response;
  };

  test('reads spec.serverless.readCapacity as undefined on describe', async () => {
    const { pc } = client(body());
    const index = await pc.indexes.describe('drn');
    if (!('serverless' in index.spec)) throw new Error('serverless');
    expect(index.spec.serverless.readCapacity).toBeUndefined();
    expect(index.spec.serverless.readCapacity?.mode).toBeUndefined();
    expect(index.spec.serverless.cloud).toBe('aws');
  });

  test('reads spec.byoc.readCapacity as undefined', async () => {
    const { pc } = client(
      body({ deployment_type: 'byoc', environment: 'aws-byoc-1' }),
    );
    const index = await pc.indexes.describe('drn');
    if (!('byoc' in index.spec)) throw new Error('byoc');
    expect(index.spec.byoc.readCapacity).toBeUndefined();
  });

  test('reads spec.serverless.readCapacity as undefined on list', async () => {
    const { pc } = client({ indexes: [body()], incompatible_indexes: [] });
    const { indexes } = await pc.indexes.list();
    const spec = indexes![0].spec;
    if (!('serverless' in spec)) throw new Error('serverless');
    expect(spec.serverless.readCapacity).toBeUndefined();
  });
});

test('a configure refused for an organization without autoscaling throws PineconeBadRequestError', async () => {
  const { pc } = client(
    {
      error: {
        code: 'PERMISSION_DENIED',
        message: 'Replica autoscaling is not yet generally available.',
      },
      status: 403,
    },
    403,
  );
  await expect(
    pc.indexes.configure('drn', { readCapacity: autoCapacity }),
  ).rejects.toBeInstanceOf(Errors.PineconeBadRequestError);
});

describe('9.x read capacity type shapes still compile', () => {
  test('ScalingConfigManual and ReadCapacityDedicatedConfig accept manual.shards', () => {
    const manual: ScalingConfigManual = { replicas: 1, shards: 2 };
    const dedicated: ReadCapacityDedicatedConfig = {
      nodeType: 'b1',
      scaling: 'Manual',
      manual,
    };
    expect(dedicated.manual?.shards).toBe(2);
  });

  test('a shards-only manual patch is a valid configure option', () => {
    const options: ConfigureIndexResourceOptions = {
      readCapacity: {
        mode: 'Dedicated',
        dedicated: { scaling: 'Manual', manual: { shards: 4 } },
      },
    };
    expect(options.readCapacity).toBeDefined();
  });
});
