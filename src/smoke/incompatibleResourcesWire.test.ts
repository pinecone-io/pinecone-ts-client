import { inspect } from 'node:util';
import { Pinecone, Errors } from '../index';
import { resetIncompatibleResourceWarnings } from '../control/incompatibleResources';

const control = 'https://incompatible.test.pinecone.io';

const incompatible = (id: string, idKey = 'name') => ({
  [idKey]: id,
  minimum_api_version: '2027-01',
  preview_api_version: null,
  message: `${id} needs 2027-01`,
  added_in_a_later_release: true,
});

const clientFor = (routes: Record<string, unknown>) => {
  const fetchApi = jest.fn(async (input: RequestInfo | URL) => {
    const url = new URL(String(input));
    const key = url.pathname;
    if (!(key in routes)) throw new Error(`Unexpected request: ${key}`);
    const body = routes[key];
    return new Response(
      typeof body === 'string' ? body : JSON.stringify(body),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  });
  return new Pinecone({
    apiKey: 'mock-key',
    controllerHostUrl: control,
    fetchApi,
    maxRetries: 0,
  });
};

const index = {
  name: 'ok',
  host: 'ok.test.pinecone.io',
  deployment: { deployment_type: 'managed', cloud: 'aws', region: 'us-east-1' },
  schema: { fields: {} },
  deletion_protection: 'disabled',
  status: { ready: true, state: 'Ready' },
  tags: {},
};

describe('incompatible resources through the public client', () => {
  let warn: jest.SpyInstance;
  beforeEach(() => {
    resetIncompatibleResourceWarnings();
    warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  });
  afterEach(() => warn.mockRestore());

  test('every list exposes incompatible entries and warns once per kind', async () => {
    const pc = clientFor({
      '/indexes': {
        indexes: [index],
        incompatible_indexes: [incompatible('new-idx')],
      },
      '/collections': {
        collections: [],
        incompatible_collections: [incompatible('new-coll')],
      },
      '/backups': {
        data: [],
        incompatible_data: [incompatible('b1', 'backup_id')],
      },
      '/indexes/ok/backups': {
        data: [],
        incompatible_data: [incompatible('b2', 'backup_id')],
      },
      '/restore-jobs': {
        data: [],
        incompatible_data: [incompatible('r1', 'restore_job_id')],
      },
      '/indexes/ok/backup-schedules': {
        data: [],
        incompatible_data: [incompatible('s1', 'schedule_id')],
      },
      '/backup-schedules/s0/history': {
        data: [],
        incompatible_data: [incompatible('b3', 'backup_id')],
      },
    });

    const indexes = await pc.indexes.list();
    expect(indexes.indexes?.map((i) => i.name)).toEqual(['ok']);
    expect(indexes.incompatibleIndexes).toEqual([
      expect.objectContaining({
        name: 'new-idx',
        minimumApiVersion: '2027-01',
        previewApiVersion: null,
        message: 'new-idx needs 2027-01',
      }),
    ]);
    expect(String(indexes)).toBe(
      'IndexList(1 indexes, +1 incompatible: "new-idx")',
    );
    expect(inspect(indexes)).toContain('+1 incompatible: "new-idx"');

    expect((await pc.indexes.list()).incompatibleIndexes).toHaveLength(1);
    expect((await pc.collections.list()).incompatibleCollections[0].name).toBe(
      'new-coll',
    );
    expect((await pc.backups.list()).incompatibleData[0].backupId).toBe('b1');
    expect(
      (await pc.backups.listByIndex('ok')).incompatibleData[0].backupId,
    ).toBe('b2');
    expect((await pc.restoreJobs.list()).incompatibleData[0].restoreJobId).toBe(
      'r1',
    );
    expect(
      (await pc.backupSchedules.list('ok')).incompatibleData[0].scheduleId,
    ).toBe('s1');
    expect(
      (await pc.backupSchedules.history('s0')).incompatibleData[0].backupId,
    ).toBe('b3');

    const warned = warn.mock.calls.map(
      ([message]) =>
        String(message).match(/this project has ([a-z ]+) that/)?.[1],
    );
    expect(warned).toEqual([
      'indexes',
      'collections',
      'backups',
      'restore jobs',
      'backup schedules',
    ]);
  });

  test('unknown extra fields on an entry are tolerated, not kept', async () => {
    const pc = clientFor({
      '/indexes': { indexes: [], incompatible_indexes: [incompatible('x')] },
    });
    const list = await pc.indexes.list();
    expect(list.incompatibleIndexes).toEqual([
      {
        name: 'x',
        minimumApiVersion: '2027-01',
        previewApiVersion: null,
        message: 'x needs 2027-01',
      },
    ]);
  });

  test('the deprecated flat listIndexes carries the same field', async () => {
    const pc = clientFor({
      '/indexes': {
        indexes: [index],
        incompatible_indexes: [incompatible('new-idx')],
      },
    });
    const list = await pc.listIndexes();
    expect(list.incompatibleIndexes?.[0]?.name).toBe('new-idx');
    expect(warn).toHaveBeenCalledTimes(1);
  });

  test('a response without incompatible lists (2026-07 shape) decodes to []', async () => {
    const pc = clientFor({
      '/indexes': { indexes: [index] },
      '/collections': { collections: [] },
      '/backups': { data: [] },
      '/restore-jobs': { data: [] },
    });
    const indexes = await pc.indexes.list();
    expect(indexes.incompatibleIndexes).toEqual([]);
    expect(String(indexes)).toBe('IndexList(1 indexes)');
    expect((await pc.collections.list()).incompatibleCollections).toEqual([]);
    expect((await pc.backups.list()).incompatibleData).toEqual([]);
    expect((await pc.restoreJobs.list()).incompatibleData).toEqual([]);
    expect(warn).not.toHaveBeenCalled();
  });

  test('backup and restore job lists read the legacy incompatible keys', async () => {
    const pc = clientFor({
      '/backups': {
        data: [],
        incompatible_backups: [incompatible('old-b', 'backup_id')],
      },
      '/restore-jobs': {
        data: [],
        incompatible_restore_jobs: [incompatible('old-r', 'restore_job_id')],
      },
    });
    const backups = await pc.backups.list();
    expect(backups.incompatibleData.map((e) => e.backupId)).toEqual(['old-b']);
    expect(String(backups)).toContain('+1 incompatible: "old-b"');
    const jobs = await pc.restoreJobs.list();
    expect(jobs.incompatibleData.map((e) => e.restoreJobId)).toEqual(['old-r']);
    expect(warn).toHaveBeenCalledTimes(2);
  });

  test('an unknown deployment type or read capacity mode still lists', async () => {
    const pc = clientFor({
      '/indexes': {
        indexes: [
          {
            ...index,
            deployment: { deployment_type: 'edge', site: 'x' },
            read_capacity: { mode: 'Burst', status: { state: 'Ready' } },
          },
        ],
        incompatible_indexes: [],
      },
    });
    const list = await pc.indexes.list();
    expect(list.indexes?.[0].deployment.deploymentType).toBe('edge');
    expect(list.indexes?.[0].readCapacity?.mode).toBe('Burst');
  });

  test('embed accepts an unknown vector type and listModels an absent list', async () => {
    const pc = clientFor({
      '/embed': {
        model: 'm',
        vector_type: 'binary',
        data: [{ vector_type: 'binary', bits: 'AQ==' }],
        usage: { total_tokens: 1 },
      },
      '/models': {},
    });
    const result = await pc.inference.embed({ model: 'm', inputs: ['a'] });
    expect(result.data[0].vectorType).toBe('binary');
    expect((await pc.inference.listModels()).models).toEqual([]);
  });

  test('a success response that fails to decode is not a connection error', async () => {
    const pc = clientFor({ '/indexes': '{"indexes": [' });
    const error = await pc.indexes.list().catch((e: unknown) => e);
    expect(error).toBeInstanceOf(Errors.PineconeResponseParsingError);
    expect(error).not.toBeInstanceOf(Errors.PineconeConnectionError);
    expect((error as Error).message).toMatch(
      /^Error listing indexes: Pinecone returned a response that the SDK could not decode: /,
    );
  });

  test('a connection dropped while reading the body is a connection error', async () => {
    const pc = new Pinecone({
      apiKey: 'mock-key',
      controllerHostUrl: control,
      maxRetries: 0,
      fetchApi: async () => {
        // Mirrors undici: a socket closed mid-body surfaces as
        // TypeError('terminated') with the transport code on its cause.
        const body = new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(new TextEncoder().encode('{"indexes": ['));
            controller.error(
              Object.assign(new TypeError('terminated'), {
                cause: Object.assign(new Error('other side closed'), {
                  code: 'UND_ERR_SOCKET',
                }),
              }),
            );
          },
        });
        return new Response(body, {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      },
    });
    const error = await pc.indexes.list().catch((e: unknown) => e);
    expect(error).toBeInstanceOf(Errors.PineconeConnectionError);
  });

  test('a fetch failure is still a connection error', async () => {
    const pc = new Pinecone({
      apiKey: 'mock-key',
      controllerHostUrl: control,
      maxRetries: 0,
      fetchApi: async () => {
        throw new TypeError('fetch failed');
      },
    });
    await expect(pc.indexes.list()).rejects.toBeInstanceOf(
      Errors.PineconeConnectionError,
    );
  });
});
