import { Pinecone } from '../index';
import type { ReadCapacity } from '../index';
import {
  hoistManualShards,
  hoistManualShardsForPatch,
} from '../control/indexes/legacyTranslation';

const indexResponse = {
  name: 'shards',
  schema: { fields: {} },
  deployment: { deployment_type: 'managed', cloud: 'aws', region: 'us-east-1' },
  status: { ready: true, state: 'Ready' },
  host: 'example.test',
  deletion_protection: 'disabled',
  tags: null,
  restore_job_id: 'job',
  index_id: 'idx',
};

const send = async (
  path:
    | 'create'
    | 'createForModel'
    | 'createFromBackup'
    | 'configure'
    | 'legacyConfigure',
  readCapacity: unknown,
) => {
  const fetchApi = jest.fn().mockResolvedValue(
    new Response(JSON.stringify(indexResponse), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    }),
  );
  const pc = new Pinecone({ apiKey: 'placeholder', fetchApi });
  const capacity = readCapacity as ReadCapacity;
  const original = structuredClone(capacity);
  if (path === 'create')
    await pc.indexes.create({
      name: 'shards',
      schema: {
        fields: { v: { type: 'dense_vector', dimension: 2, metric: 'cosine' } },
      },
      readCapacity: capacity,
    });
  else if (path === 'createForModel')
    await pc.indexes.createForModel({
      name: 'shards',
      cloud: 'aws',
      region: 'us-east-1',
      embed: { model: 'multilingual-e5-large', fieldMap: { text: 'text' } },
      readCapacity: capacity,
    });
  else if (path === 'createFromBackup')
    await pc.backups.createIndex('backup', {
      name: 'shards',
      readCapacity: capacity,
    });
  else if (path === 'configure')
    await pc.indexes.configure('shards', { readCapacity: capacity });
  else await pc.configureIndex({ name: 'shards', readCapacity: capacity });
  expect(capacity).toEqual(original);
  expect(fetchApi).toHaveBeenCalledTimes(1);
  return JSON.parse(fetchApi.mock.calls[0][1].body).read_capacity;
};

const dedicated = (settings: Record<string, unknown>) => ({
  mode: 'Dedicated',
  dedicated: { nodeType: 'b1', scaling: 'Manual', ...settings },
});

describe.each([
  'create',
  'createForModel',
  'createFromBackup',
  'configure',
] as const)('%s read capacity shards on the wire', (path) => {
  test('sends manual.shards as dedicated.shards', async () => {
    const wire = await send(
      path,
      dedicated({ manual: { replicas: 2, shards: 3 } }),
    );
    expect(wire.dedicated).toEqual({
      node_type: 'b1',
      scaling: 'Manual',
      shards: 3,
      manual: { replicas: 2 },
    });
  });

  test('dedicated.shards wins over manual.shards', async () => {
    const wire = await send(
      path,
      dedicated({ shards: 4, manual: { replicas: 2, shards: 3 } }),
    );
    expect(wire.dedicated.shards).toBe(4);
    expect(wire.dedicated.manual).toEqual({ replicas: 2 });
  });

  test('an undefined dedicated.shards does not hide manual.shards', async () => {
    const wire = await send(
      path,
      dedicated({ shards: undefined, manual: { replicas: 2, shards: 3 } }),
    );
    expect(wire.dedicated.shards).toBe(3);
  });

  test('sends dedicated.shards alone unchanged', async () => {
    const wire = await send(
      path,
      dedicated({ shards: 5, manual: { replicas: 1 } }),
    );
    expect(wire.dedicated).toEqual({
      node_type: 'b1',
      scaling: 'Manual',
      shards: 5,
      manual: { replicas: 1 },
    });
  });
});

describe.each(['configure', 'legacyConfigure'] as const)(
  '%s read capacity patch on the wire',
  (path) => {
    const patch = (settings: Record<string, unknown>) =>
      send(path, { mode: 'Dedicated', dedicated: settings });

    test('a replicas-only manual without scaling gets scaling Manual', async () => {
      expect(await patch({ manual: { replicas: 2 } })).toEqual({
        mode: 'Dedicated',
        dedicated: { scaling: 'Manual', manual: { replicas: 2 } },
      });
    });

    test('a shards and replicas manual without scaling gets scaling Manual', async () => {
      expect(await patch({ manual: { shards: 3, replicas: 2 } })).toEqual({
        mode: 'Dedicated',
        dedicated: { shards: 3, scaling: 'Manual', manual: { replicas: 2 } },
      });
    });

    test('a shards-only manual without scaling sends only dedicated.shards', async () => {
      expect(await patch({ manual: { shards: 3 } })).toEqual({
        mode: 'Dedicated',
        dedicated: { shards: 3 },
      });
    });

    test('keeps node_type on a shards-only patch without scaling', async () => {
      expect(await patch({ nodeType: 'b1', manual: { shards: 2 } })).toEqual({
        mode: 'Dedicated',
        dedicated: { node_type: 'b1', shards: 2 },
      });
    });

    test('a shards-only manual with scaling Manual sends only dedicated.shards', async () => {
      expect(
        await patch({
          nodeType: 'b1',
          scaling: 'Manual',
          manual: { shards: 2 },
        }),
      ).toEqual({
        mode: 'Dedicated',
        dedicated: { node_type: 'b1', shards: 2 },
      });
    });

    test('a switch to Manual with shards and replicas keeps scaling Manual', async () => {
      expect(
        await patch({ scaling: 'Manual', manual: { shards: 2, replicas: 3 } }),
      ).toEqual({
        mode: 'Dedicated',
        dedicated: { shards: 2, scaling: 'Manual', manual: { replicas: 3 } },
      });
    });

    test('scaling Auto with its block is sent unchanged', async () => {
      expect(
        await patch({
          scaling: 'Auto',
          auto: { minReplicas: 1, maxReplicas: 4 },
        }),
      ).toEqual({
        mode: 'Dedicated',
        dedicated: {
          scaling: 'Auto',
          auto: { min_replicas: 1, max_replicas: 4 },
        },
      });
    });

    test('a manual with scaling Manual is sent unchanged', async () => {
      expect(
        await patch({ scaling: 'Manual', manual: { replicas: 3 } }),
      ).toEqual({
        mode: 'Dedicated',
        dedicated: { scaling: 'Manual', manual: { replicas: 3 } },
      });
    });

    test('a patch without manual is sent unchanged', async () => {
      expect(await patch({ shards: 5 })).toEqual({
        mode: 'Dedicated',
        dedicated: { shards: 5 },
      });
    });
  },
);

test.each(['create', 'createForModel', 'createFromBackup'] as const)(
  '%s keeps scaling and manual when manual holds only shards',
  async (path) => {
    const wire = await send(path, dedicated({ manual: { shards: 4 } }));
    expect(wire.dedicated).toEqual({
      node_type: 'b1',
      scaling: 'Manual',
      shards: 4,
      manual: {},
    });
  },
);

describe('hoistManualShardsForPatch', () => {
  test('adds scaling Manual to a caller-supplied empty manual', () => {
    expect(
      hoistManualShardsForPatch({
        mode: 'Dedicated',
        dedicated: { manual: {} },
      }),
    ).toEqual({
      mode: 'Dedicated',
      dedicated: { scaling: 'Manual', manual: {} },
    });
  });

  test('treats an explicit undefined scaling as unset', () => {
    expect(
      hoistManualShardsForPatch({
        mode: 'Dedicated',
        dedicated: { scaling: undefined, manual: { replicas: 1 } },
      }),
    ).toEqual({
      mode: 'Dedicated',
      dedicated: { scaling: 'Manual', manual: { replicas: 1 } },
    });
  });

  test('leaves the input unchanged', () => {
    const input = { mode: 'Dedicated', dedicated: { manual: { replicas: 1 } } };
    const original = structuredClone(input);
    hoistManualShardsForPatch(input);
    expect(input).toEqual(original);
  });

  test('sends a scaling other than Manual as given', () => {
    const input = {
      mode: 'Dedicated',
      dedicated: { scaling: 'Auto', manual: { shards: 2 } },
    };
    expect(hoistManualShardsForPatch(input)).toEqual({
      mode: 'Dedicated',
      dedicated: { scaling: 'Auto', shards: 2 },
    });
  });
});

describe('hoistManualShards', () => {
  test('treats an explicit undefined dedicated.shards as unset', () => {
    expect(
      hoistManualShards(
        dedicated({ shards: undefined, manual: { replicas: 2, shards: 3 } }),
      ),
    ).toEqual(dedicated({ shards: 3, manual: { replicas: 2 } }));
  });

  test('returns a copy and leaves the input unchanged', () => {
    const input = dedicated({ manual: { replicas: 2, shards: 3 } });
    const original = structuredClone(input);
    expect(hoistManualShards(input)).not.toBe(input);
    expect(input).toEqual(original);
  });

  test.each([
    undefined,
    { mode: 'OnDemand' },
    dedicated({ manual: { replicas: 2 } }),
  ])('returns %p unchanged', (input) => {
    expect(hoistManualShards(input)).toBe(input);
  });
});

describe('a Dedicated shard count reported only as manual.shards', () => {
  // API 2026-07 puts the shard count in `manual`; 2026-10 hoists it.
  const describeWith = async (dedicatedWire: Record<string, unknown>) => {
    const fetchApi = jest.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          ...indexResponse,
          read_capacity: { mode: 'Dedicated', dedicated: dedicatedWire },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      ),
    );
    const pc = new Pinecone({ apiKey: 'placeholder', fetchApi });
    return pc.indexes.describe('shards');
  };

  test('reads as dedicated.shards and manual.shards', async () => {
    const index = await describeWith({
      node_type: 'b1',
      scaling: 'Manual',
      manual: { replicas: 1, shards: 2 },
    });
    const capacity = index.readCapacity;
    if (capacity?.mode !== 'Dedicated') throw new Error('expected Dedicated');
    expect(capacity.dedicated.shards).toBe(2);
    expect(capacity.dedicated.manual?.shards).toBe(2);
  });

  test('dedicated.shards wins when the response has both', async () => {
    const index = await describeWith({
      node_type: 'b1',
      scaling: 'Manual',
      shards: 3,
      manual: { replicas: 1, shards: 2 },
    });
    const capacity = index.readCapacity;
    if (capacity?.mode !== 'Dedicated') throw new Error('expected Dedicated');
    expect(capacity.dedicated.shards).toBe(3);
  });
});
