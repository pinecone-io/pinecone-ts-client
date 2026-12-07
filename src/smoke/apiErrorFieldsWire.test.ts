import { inspect } from 'node:util';
import { Pinecone, Errors } from '../index';

const CONTROL_PLANE = 'https://api.test.pinecone.io';
const API_KEY = 'pcsk_smoke_secret_key_do_not_print';

const failingFetch = (status: number, body: unknown) =>
  jest.fn(
    async () =>
      new Response(JSON.stringify(body), {
        status,
        headers: { 'content-type': 'application/json' },
      }),
  );

const client = (fetchApi: typeof fetch) =>
  new Pinecone({
    apiKey: API_KEY,
    controllerHostUrl: CONTROL_PLANE,
    fetchApi,
    maxRetries: 0,
  });

const caught = async (call: () => Promise<unknown>): Promise<unknown> => {
  try {
    await call();
  } catch (error) {
    return error;
  }
  throw new Error('expected the call to throw');
};

describe('API error fields over the wire', () => {
  test('a 2026-10 412 surfaces code, reason and details', async () => {
    const fetchApi = failingFetch(412, {
      error: {
        code: 'FAILED_PRECONDITION',
        reason: 'RESOURCE_INCOMPATIBLE_WITH_API_VERSION',
        message:
          "Index 'movie-recommendations' uses features this API version can't represent.",
        details: { api_version: '2026-07', minimum_api_version: '2026-10' },
      },
      status: 412,
    });

    const error = await caught(() =>
      client(fetchApi).indexes.describe('movie-recommendations'),
    );

    expect(fetchApi).toHaveBeenCalledTimes(1);
    expect(error).toBeInstanceOf(Errors.PineconeFailedPreconditionError);
    expect(error).toBeInstanceOf(Errors.PineconeApiError);
    const apiError = error as Errors.PineconeApiError;
    expect(apiError.code).toBe('FAILED_PRECONDITION');
    expect(apiError.reason).toBe(
      Errors.ErrorReason.RESOURCE_INCOMPATIBLE_WITH_API_VERSION,
    );
    expect(apiError.details).toEqual({
      api_version: '2026-07',
      minimum_api_version: '2026-10',
    });

    for (const rendered of [
      String(apiError),
      JSON.stringify(apiError),
      inspect(apiError, { depth: 10 }),
    ]) {
      expect(rendered).toContain('RESOURCE_INCOMPATIBLE_WITH_API_VERSION');
      expect(rendered).not.toContain(API_KEY);
    }
    expect(apiError.stack).not.toContain(API_KEY);
  });

  test('a 2026-07 body leaves reason and details undefined', async () => {
    const fetchApi = failingFetch(400, {
      error: {
        code: 'INVALID_ARGUMENT',
        message: 'Tags validation error: Value for key "team" is not a string',
      },
      status: 400,
    });

    const error = await caught(() =>
      client(fetchApi).indexes.configure('movie-recommendations', {
        tags: { team: 'search' },
      }),
    );

    expect(error).toBeInstanceOf(Errors.PineconeBadRequestError);
    const apiError = error as Errors.PineconeApiError;
    expect(apiError.code).toBe('INVALID_ARGUMENT');
    expect(apiError.reason).toBeUndefined();
    expect(apiError.details).toBeUndefined();
    expect(inspect(apiError)).not.toContain(API_KEY);
  });

  describe('data-plane google.rpc.Status bodies', () => {
    const DATA_HOST = 'https://namespaces.test.pinecone.io';

    test('createNamespace on an alias name surfaces NAME_IN_USE_BY_ALIAS', async () => {
      const fetchApi = failingFetch(409, {
        code: 6,
        message:
          "'films' is a namespace alias on index movies (pointing to namespace 'movies-v2'), not a namespace.",
        details: [
          {
            '@type': 'type.googleapis.com/google.rpc.ErrorInfo',
            reason: 'NAME_IN_USE_BY_ALIAS',
            domain: 'pinecone.io',
            metadata: { alias_name: 'films', target_namespace: 'movies-v2' },
          },
        ],
      });

      const error = await caught(() =>
        client(fetchApi)
          .index({ host: DATA_HOST })
          .createNamespace({ name: 'films' }),
      );

      expect(error).toBeInstanceOf(Errors.PineconeConflictError);
      const apiError = error as Errors.PineconeApiError;
      expect(apiError.status).toBe(409);
      expect(apiError.code).toBe('ALREADY_EXISTS');
      expect(apiError.reason).toBe('NAME_IN_USE_BY_ALIAS');
      expect(apiError.details).toEqual({
        alias_name: 'films',
        target_namespace: 'movies-v2',
      });
    });

    test('deleteNamespace on an aliased namespace raises PineconeBadRequestError with code FAILED_PRECONDITION', async () => {
      const fetchApi = failingFetch(400, {
        code: 9,
        message:
          "Cannot delete namespace 'movies-v2' on index movies: it is the target of namespace aliases 'films'. Repoint or delete those aliases first.",
        details: [
          {
            '@type': 'type.googleapis.com/google.rpc.ErrorInfo',
            reason: 'NAMESPACE_TARGETED_BY_ALIAS',
            domain: 'pinecone.io',
            metadata: {
              aliases: 'films',
              namespace: 'movies-v2',
              alias_count: '1',
            },
          },
        ],
      });

      const error = await caught(() =>
        client(fetchApi)
          .index({ host: DATA_HOST })
          .deleteNamespace('movies-v2'),
      );

      expect(error).toBeInstanceOf(Errors.PineconeBadRequestError);
      expect(error).not.toBeInstanceOf(Errors.PineconeFailedPreconditionError);
      const apiError = error as Errors.PineconeApiError;
      expect(apiError.status).toBe(400);
      expect(apiError.code).toBe('FAILED_PRECONDITION');
      expect(apiError.reason).toBe('NAMESPACE_TARGETED_BY_ALIAS');
      expect(apiError.details).toEqual({
        aliases: 'films',
        namespace: 'movies-v2',
        alias_count: '1',
      });
      expect(apiError.message).toContain(
        'Repoint or delete those aliases first.',
      );
    });
  });
});
