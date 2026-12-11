import { IndexHostSingleton } from '../indexHostSingleton';
import {
  ErrorReason,
  PineconeFailedPreconditionError,
  mapHttpStatusError,
} from '../../errors';

const mockDescribeIndex = jest.fn();
const mockIndexOperationsBuilder = jest.fn();

// Plain arrow delegates (not `jest.fn()`s) so the global `jest.resetAllMocks()`
// in scripts/globalUnitTestSetup.ts cannot strip them; the inner mocks are
// configured per-test, after that reset runs.
jest.mock('../../control/indexes/describeIndex', () => ({
  describeIndex: (api, indexName) => mockDescribeIndex(api, indexName),
}));
jest.mock('../../control/indexOperationsBuilder', () => ({
  indexOperationsBuilder: (config) => mockIndexOperationsBuilder(config),
}));

describe('IndexHostSingleton', () => {
  afterEach(() => {
    IndexHostSingleton._reset();
    mockDescribeIndex.mockReset();
    mockIndexOperationsBuilder.mockReset();
  });

  test('calls describeIndex to resolve host for a specific apiKey and indexName, prepends protocol to host', async () => {
    const testHost = '123-456.pinecone.io';
    const testIndex = 'index-1';
    const pineconeConfig = {
      apiKey: 'api-key-1',
    };
    const api = { controlApiSentinel: true };
    mockIndexOperationsBuilder.mockReturnValue(api);
    mockDescribeIndex.mockResolvedValue({
      name: 'index-1',

      host: testHost,
      deployment: {
        deploymentType: 'pod',
        environment: 'us-east-1-aws',
        podType: 'p1.x1',
      },
      status: { ready: true, state: 'Ready' },
    });

    const hostUrl = await IndexHostSingleton.getHostUrl(
      pineconeConfig,
      testIndex,
    );
    expect(hostUrl).toEqual(`https://${testHost}`);
    expect(mockIndexOperationsBuilder).toHaveBeenCalledWith(pineconeConfig);
    expect(mockDescribeIndex).toHaveBeenCalledWith(api, testIndex);
  });

  test('calls describeIndex once per apiKey and indexName', async () => {
    const testHost = '123-456.pinecone.io';
    const testHost2 = '654-321.pinecone.io';
    const testIndex = 'index-1';
    const testIndex2 = 'index-2';
    const pineconeConfig = {
      apiKey: 'api-key-1',
    };
    mockDescribeIndex
      .mockResolvedValueOnce({
        name: testIndex,

        host: testHost,
        deployment: {
          deploymentType: 'pod',
          environment: 'us-east-1-aws',
          podType: 'p1.x1',
        },
        status: { ready: true, state: 'Ready' },
      })
      .mockResolvedValueOnce({
        name: testIndex2,

        host: testHost2,
        deployment: {
          deploymentType: 'pod',
          environment: 'us-east-1-aws',
          podType: 'p1.x1',
        },
        status: { ready: true, state: 'Ready' },
      });

    const hostUrl = await IndexHostSingleton.getHostUrl(
      pineconeConfig,
      testIndex,
    );
    expect(mockDescribeIndex).toHaveBeenCalledTimes(1);
    expect(hostUrl).toEqual(`https://${testHost}`);

    // call again for same indexName, no additional calls
    const hostUrl2 = await IndexHostSingleton.getHostUrl(
      pineconeConfig,
      testIndex,
    );
    expect(mockDescribeIndex).toHaveBeenCalledTimes(1);
    expect(hostUrl2).toEqual(`https://${testHost}`);

    // new indexName means we call describeIndex again
    // to resolve the new host
    const hostUrl3 = await IndexHostSingleton.getHostUrl(
      pineconeConfig,
      testIndex2,
    );
    expect(mockDescribeIndex).toHaveBeenCalledTimes(2);
    expect(hostUrl3).toEqual(`https://${testHost2}`);
  });

  test('_set, _delete, and _reset work as expected', async () => {
    const pineconeConfig = { apiKey: 'test-key' };

    mockDescribeIndex.mockResolvedValue({
      name: 'index-1',

      host: 'test-host',
      deployment: {
        deploymentType: 'pod',
        environment: 'us-east-1-aws',
        podType: 'p1.x1',
      },
      status: { ready: true, state: 'Ready' },
    });

    // _set test
    IndexHostSingleton._set(pineconeConfig, 'index-1', 'test-host');
    const host1 = await IndexHostSingleton.getHostUrl(
      pineconeConfig,
      'index-1',
    );
    expect(mockDescribeIndex).toHaveBeenCalledTimes(0);
    expect(host1).toEqual('https://test-host');

    // _delete test
    IndexHostSingleton._delete(pineconeConfig, 'index-1');
    const host2 = await IndexHostSingleton.getHostUrl(
      pineconeConfig,
      'index-1',
    );
    expect(mockDescribeIndex).toHaveBeenCalledTimes(1);
    expect(host2).toBe('https://test-host');
  });

  test('_set does not cache empty hostUrl values', async () => {
    const pineconeConfig = { apiKey: 'test-key' };

    mockDescribeIndex.mockResolvedValue({
      name: 'index-1',

      host: 'test-host',
      deployment: {
        deploymentType: 'pod',
        environment: 'us-east-1-aws',
        podType: 'p1.x1',
      },
      status: { ready: true, state: 'Ready' },
    });

    IndexHostSingleton._set(pineconeConfig, 'test-index', '');

    // the empty value was not cached so describeIndex should be called
    await IndexHostSingleton.getHostUrl(pineconeConfig, 'test-index');
    expect(mockDescribeIndex).toHaveBeenCalledTimes(1);
  });

  test('calling getHostUrl with different apiKey configurations should instantiate new ManageIndexesApi classes', async () => {
    const pineconeConfig1 = { apiKey: 'test-key-1' };
    const pineconeConfig2 = { apiKey: 'test-key-2' };

    mockDescribeIndex
      .mockResolvedValueOnce({
        name: 'index-1',

        host: 'test-host-1',
        deployment: {
          deploymentType: 'pod',
          environment: 'us-east-1-aws',
          podType: 'p1.x1',
        },
        status: { ready: true, state: 'Ready' },
      })
      .mockResolvedValueOnce({
        name: 'index-2',

        host: 'test-host-2',
        deployment: {
          deploymentType: 'pod',
          environment: 'us-east-1-aws',
          podType: 'p1.x1',
        },
        status: { ready: true, state: 'Ready' },
      });
    mockIndexOperationsBuilder.mockReturnValue({ test: 'one', test2: 'two' });

    await IndexHostSingleton.getHostUrl(pineconeConfig1, 'index-1');
    await IndexHostSingleton.getHostUrl(pineconeConfig2, 'index-2');

    expect(mockDescribeIndex).toHaveBeenCalledTimes(2);
    const builtApi = { test: 'one', test2: 'two' };
    expect(mockDescribeIndex).toHaveBeenNthCalledWith(1, builtApi, 'index-1');
    expect(mockDescribeIndex).toHaveBeenNthCalledWith(2, builtApi, 'index-2');

    expect(mockIndexOperationsBuilder).toHaveBeenCalledTimes(2);
    expect(mockIndexOperationsBuilder).toHaveBeenNthCalledWith(
      1,
      pineconeConfig1,
    );
    expect(mockIndexOperationsBuilder).toHaveBeenNthCalledWith(
      2,
      pineconeConfig2,
    );
  });

  describe('when describeIndex rejects', () => {
    const preconditionFailure = (reason: string) =>
      mapHttpStatusError({
        status: 412,
        url: 'https://api.pinecone.io/indexes/legacy-pod',
        message: 'Index legacy-pod is not supported by API version 2026-10.',
        code: 'FAILED_PRECONDITION',
        reason,
      });

    test('adds a pass-the-host hint for an index incompatible with the API version', async () => {
      const error = preconditionFailure(
        ErrorReason.RESOURCE_INCOMPATIBLE_WITH_API_VERSION,
      );
      const originalMessage = error.message;
      mockDescribeIndex.mockRejectedValue(error);

      const rejection = await IndexHostSingleton.getHostUrl(
        { apiKey: 'api-key-1' },
        'legacy-pod',
      ).catch((e: unknown) => e);

      expect(rejection).toBe(error);
      expect(rejection).toBeInstanceOf(PineconeFailedPreconditionError);
      expect(error.reason).toBe(
        ErrorReason.RESOURCE_INCOMPATIBLE_WITH_API_VERSION,
      );
      expect(error.message.startsWith(originalMessage)).toBe(true);
      expect(error.message).toMatch(
        / pc\.index\(\{ name: 'legacy-pod', host: '<index host>' \}\)\.$/,
      );
    });

    test('leaves the message unchanged for any other reason', async () => {
      const error = preconditionFailure('SOME_OTHER_REASON');
      const originalMessage = error.message;
      mockDescribeIndex.mockRejectedValue(error);

      const rejection = await IndexHostSingleton.getHostUrl(
        { apiKey: 'api-key-1' },
        'legacy-pod',
      ).catch((e: unknown) => e);

      expect(rejection).toBe(error);
      expect(error.message).toBe(originalMessage);
      expect(error.message).not.toContain('pc.index(');
    });
  });
});
