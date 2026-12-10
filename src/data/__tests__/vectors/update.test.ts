import { UpdateCommand } from '../../vectors/update';
import { VectorOperationsApi } from '../../../pinecone-generated-ts-fetch/db_data';
import { VectorOperationsProvider } from '../../vectors/vectorOperationsProvider';
import type { UpdateVectorRequest } from '../../../pinecone-generated-ts-fetch/db_data';
import { X_PINECONE_API_VERSION } from '../../../pinecone-generated-ts-fetch/db_data/api_version';

const setupResponse = (response, isSuccess) => {
  const fakeUpdate: (req: UpdateVectorRequest) => Promise<object> = jest
    .fn()
    .mockImplementation(() =>
      isSuccess ? Promise.resolve(response) : Promise.reject(response),
    );
  const VOA = { updateVector: fakeUpdate } as VectorOperationsApi;
  const VectorProvider = {
    provide: async () => VOA,
  } as VectorOperationsProvider;
  const cmd = new UpdateCommand(VectorProvider, 'namespace');
  return { fakeUpdate, VOA, VectorProvider, cmd };
};
const setupSuccess = (response) => {
  return setupResponse(response, true);
};

describe('update', () => {
  test('calls the openapi update endpoint, passing target namespace', async () => {
    const { fakeUpdate, cmd } = setupSuccess('');

    const returned = await cmd.run({
      id: 'fake-vector',
      values: [1, 2, 3, 4, 5],
      sparseValues: {
        indices: [15, 30, 25],
        values: [0.5, 0.5, 0.2],
      },
      metadata: { genre: 'ambient' },
    });

    expect(returned).toStrictEqual({});
    expect(fakeUpdate).toHaveBeenCalledWith({
      updateRequest: {
        namespace: 'namespace',
        id: 'fake-vector',
        values: [1, 2, 3, 4, 5],
        sparseValues: {
          indices: [15, 30, 25],
          values: [0.5, 0.5, 0.2],
        },
        setMetadata: { genre: 'ambient' },
      },
      xPineconeApiVersion: X_PINECONE_API_VERSION,
    });
  });

  test('throws error if no id or filter are provided', async () => {
    const { cmd } = setupSuccess('');
    const toThrow = async () => {
      // @ts-ignore
      await cmd.run({
        values: [1, 2, 3, 4, 5],
        sparseValues: { indices: [15, 30, 25], values: [0.5, 0.5, 0.2] },
        metadata: { genre: 'ambient' },
      });
    };
    await expect(toThrow()).rejects.toThrow(
      'You must pass a non-empty string for the `id` field or a `filter` object in order to update records.',
    );
  });

  test('throws error if both id and filter are provided', async () => {
    const { cmd } = setupSuccess('');
    const toThrow = async () => {
      await cmd.run({
        id: 'abc',
        filter: { genre: 'ambient' },
      });
    };
    await expect(toThrow()).rejects.toThrow(
      'You cannot pass both an `id` and a `filter` object to update records. Use either `id` to update a single record, or `filter` to update multiple records.',
    );
  });

  test('sends dryRun: true with id', async () => {
    const { fakeUpdate, cmd } = setupSuccess('');

    await cmd.run({ id: 'abc', values: [1, 2, 3], dryRun: true });

    expect(fakeUpdate).toHaveBeenCalledWith({
      updateRequest: {
        namespace: 'namespace',
        id: 'abc',
        values: [1, 2, 3],
        dryRun: true,
      },
      xPineconeApiVersion: X_PINECONE_API_VERSION,
    });
  });

  test('allows dryRun: false with id', async () => {
    const { fakeUpdate, cmd } = setupSuccess('');

    await cmd.run({ id: 'abc', values: [1, 2, 3], dryRun: false });

    expect(fakeUpdate).toHaveBeenCalledTimes(1);
  });

  test('uses namespace from options when provided', async () => {
    const { fakeUpdate, cmd } = setupSuccess('');
    await cmd.run({
      id: 'fake-vector',
      values: [1, 2, 3],
      namespace: 'custom-namespace',
    });

    expect(fakeUpdate).toHaveBeenCalledWith({
      updateRequest: {
        namespace: 'custom-namespace',
        id: 'fake-vector',
        values: [1, 2, 3],
        sparseValues: undefined,
        setMetadata: undefined,
        filter: undefined,
        dryRun: undefined,
      },
      xPineconeApiVersion: X_PINECONE_API_VERSION,
    });
  });

  test('sends dryRun with a filter and returns matchedRecords', async () => {
    const { fakeUpdate, cmd } = setupSuccess({ matchedRecords: 7 });

    const returned = await cmd.run({
      filter: { genre: { $eq: 'comedy' } },
      metadata: { reviewed: true },
      dryRun: true,
    });

    expect(returned).toStrictEqual({ matchedRecords: 7 });
    expect(fakeUpdate).toHaveBeenCalledWith({
      updateRequest: {
        namespace: 'namespace',
        id: undefined,
        values: undefined,
        sparseValues: undefined,
        setMetadata: { reviewed: true },
        filter: { genre: { $eq: 'comedy' } },
        dryRun: true,
      },
      xPineconeApiVersion: X_PINECONE_API_VERSION,
    });
  });

  test('returns matchedRecords from a filtered update without dryRun', async () => {
    const { fakeUpdate, cmd } = setupSuccess({ matchedRecords: 3 });

    const returned = await cmd.run({
      filter: { genre: { $eq: 'comedy' } },
      metadata: { reviewed: true },
    });

    expect(returned).toStrictEqual({ matchedRecords: 3 });
    expect(
      (fakeUpdate as jest.Mock).mock.calls[0][0].updateRequest.dryRun,
    ).toBeUndefined();
  });

  test('returns matchedRecords of 0 when no records match', async () => {
    const { cmd } = setupSuccess({ matchedRecords: 0 });

    const returned = await cmd.run({
      filter: { genre: { $eq: 'opera' } },
      metadata: { reviewed: true },
      dryRun: true,
    });

    expect(returned).toStrictEqual({ matchedRecords: 0 });
  });

  test('propagates API errors from a dry run', async () => {
    const { cmd } = setupResponse(new Error('server exploded'), false);

    await expect(
      cmd.run({ filter: { genre: 'comedy' }, dryRun: true }),
    ).rejects.toThrow('server exploded');
  });
});
