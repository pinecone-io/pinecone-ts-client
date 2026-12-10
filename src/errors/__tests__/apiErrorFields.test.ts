import { inspect } from 'node:util';
import { extractMessage } from '../utils';
import { handleApiError } from '../handling';
import {
  mapHttpStatusError,
  PineconeBadRequestError,
  PineconeFailedPreconditionError,
  PineconeInternalServerError,
  PineconeMaxRetriesExceededError,
  PineconeNotFoundError,
  PineconeUnmappedHttpError,
} from '../http';
import { apiErrorFieldsFromBody, PineconeApiError } from '../api';
import { ErrorReason } from '../reasons';
import { BasePineconeError } from '../base';
import * as Errors from '../index';
import { ResponseError } from '../../pinecone-generated-ts-fetch/db_control/runtime';

const responseError = (status: number, body: unknown): ResponseError => {
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  const response = new Response(text, { status });
  Object.defineProperty(response, 'url', {
    value: 'https://api.pinecone.io/indexes/movie-recommendations',
  });
  return new ResponseError(response, 'Response returned an error');
};

const mapped = async (status: number, body: unknown) =>
  (await handleApiError(responseError(status, body))) as PineconeApiError;

// Recorded from a 2026-10 control plane, sending the same request at each API version.
const CAPTURES_2026_10 = [
  {
    name: 'configure-drn-auto-min-gt-max',
    body: {
      error: {
        code: 'INVALID_ARGUMENT',
        reason: 'FIELD_VALUES_CONFLICT',
        message:
          "'dedicated.auto.max_replicas' (2) must be greater than 'dedicated.auto.min_replicas' (5). Raise 'max_replicas' above 5, or lower 'min_replicas'.",
        details: {
          actual_value: 2,
          field_path: 'read_capacity.dedicated.auto.max_replicas',
          related_field_path: 'read_capacity.dedicated.auto.min_replicas',
          related_value: 5,
          relation: 'greater_than',
        },
      },
      status: 400,
    },
  },
  {
    name: 'configure-tag-value-number',
    body: {
      error: {
        code: 'INVALID_ARGUMENT',
        reason: 'INVALID_FIELD_TYPE',
        message:
          "'tags.team' must be a string, but got a number. Send the tag value as a string, or null to remove the tag.",
        details: {
          actual_type: 'integer',
          expected_type: 'string',
          field_path: 'tags.team',
        },
      },
      status: 400,
    },
  },
  {
    name: 'create-dense-dimension-0',
    body: {
      error: {
        code: 'INVALID_ARGUMENT',
        reason: 'FIELD_VALUE_OUT_OF_RANGE',
        message:
          "Schema field 'embedding' sets 'dimension' to 0, but a dense_vector field needs at least 1 dimension. Set 'dimension' to the length of the vectors you will upsert, for example 1024.",
        details: {
          actual_value: 0,
          field_path: 'schema.fields.embedding.dimension',
          minimum: 1,
        },
      },
      status: 400,
    },
  },
  {
    name: 'create-tags-as-list',
    body: {
      error: {
        code: 'INVALID_ARGUMENT',
        reason: 'INVALID_FIELD_TYPE',
        message:
          "'tags' must be an object of string values, but got a list. Send tags as key-value pairs, for example 'tags': {'env': 'prod'}.",
        details: {
          actual_type: 'array',
          expected_type: 'object',
          field_path: 'tags',
        },
      },
      status: 400,
    },
  },
];

const CAPTURES_2026_07 = [
  {
    name: 'configure-tag-value-number',
    body: {
      error: {
        code: 'INVALID_ARGUMENT',
        message: 'Tags validation error: Value for key "team" is not a string',
      },
      status: 400,
    },
  },
  {
    name: 'create-dense-dimension-0',
    body: {
      error: {
        code: 'INVALID_ARGUMENT',
        message:
          'Dimension is required and must be greater than 0 for dense vector index',
      },
      status: 400,
    },
  },
];

describe('API error fields from captured 2026-10 bodies', () => {
  test.each(CAPTURES_2026_10)('$name', async ({ body }) => {
    const err = await mapped(400, body);
    expect(err).toBeInstanceOf(PineconeBadRequestError);
    expect(err).toBeInstanceOf(PineconeApiError);
    expect(err.code).toBe(body.error.code);
    expect(err.reason).toBe(body.error.reason);
    expect(err.details).toEqual(body.error.details);
    expect(err.message).toContain(body.error.message);
  });
});

describe('API error fields from captured 2026-07 bodies', () => {
  test.each(CAPTURES_2026_07)('$name', async ({ body }) => {
    const err = await mapped(400, body);
    expect(err).toBeInstanceOf(PineconeBadRequestError);
    expect(err.code).toBe('INVALID_ARGUMENT');
    expect(err.reason).toBeUndefined();
    expect(err.details).toBeUndefined();
    expect(Object.keys(err)).not.toContain('reason');
    expect(Object.keys(err)).not.toContain('details');
    expect(err.message).toContain(body.error.message);
  });
});

describe('RESOURCE_INCOMPATIBLE_WITH_API_VERSION', () => {
  test('412 carries the reason and its details', async () => {
    const err = await mapped(412, {
      error: {
        code: 'FAILED_PRECONDITION',
        reason: 'RESOURCE_INCOMPATIBLE_WITH_API_VERSION',
        message:
          "Index 'movie-recommendations' uses features that API version 2026-07 can't represent.",
        details: { api_version: '2026-07', minimum_api_version: '2026-10' },
      },
      status: 412,
    });
    expect(err).toBeInstanceOf(PineconeFailedPreconditionError);
    expect(err.reason).toBe(ErrorReason.RESOURCE_INCOMPATIBLE_WITH_API_VERSION);
    expect(err.details).toEqual({
      api_version: '2026-07',
      minimum_api_version: '2026-10',
    });
  });

  test('ErrorReason is reachable through the Errors namespace', () => {
    expect(Errors.ErrorReason.RESOURCE_INCOMPATIBLE_WITH_API_VERSION).toBe(
      'RESOURCE_INCOMPATIBLE_WITH_API_VERSION',
    );
    expect(Errors.PineconeApiError).toBe(PineconeApiError);
  });
});

describe('tolerating bodies the SDK does not know', () => {
  test('an unlisted reason passes through as a plain string', async () => {
    const err = await mapped(400, {
      error: {
        code: 'SOME_FUTURE_CODE',
        reason: 'SOME_FUTURE_REASON',
        message: 'from a later API',
        details: { nested: { list: [1, 2] }, flag: true },
      },
    });
    expect(err.code).toBe('SOME_FUTURE_CODE');
    expect(err.reason).toBe('SOME_FUTURE_REASON');
    expect(err.details).toEqual({ nested: { list: [1, 2] }, flag: true });
  });

  test('wrongly typed fields are dropped, not thrown on', async () => {
    const err = await mapped(400, {
      error: { code: 7, reason: ['x'], details: 'text', message: 'odd body' },
    });
    expect(err).toBeInstanceOf(PineconeBadRequestError);
    expect(err.message).toContain('odd body');
    expect(err.code).toBeUndefined();
    expect(err.reason).toBeUndefined();
    expect(err.details).toBeUndefined();
  });

  test('empty strings and an array of details are treated as absent', () => {
    expect(
      apiErrorFieldsFromBody(
        JSON.stringify({ error: { code: '', reason: '', details: [] } }),
      ),
    ).toEqual({});
  });

  test.each([
    ['an array', [{ k: 'v' }]],
    ['a string', 'text'],
    ['a number', 7],
    ['a boolean', true],
    ['null', null],
  ])('error.details as %s reads undefined', async (_, details) => {
    const err = await mapped(400, {
      error: {
        code: 'INVALID_ARGUMENT',
        reason: 'FIELD_REQUIRED',
        message: 'm',
        details,
      },
    });
    expect(err).toBeInstanceOf(PineconeBadRequestError);
    expect(err.code).toBe('INVALID_ARGUMENT');
    expect(err.reason).toBe('FIELD_REQUIRED');
    expect(err.details).toBeUndefined();
    expect(Object.prototype.hasOwnProperty.call(err, 'details')).toBe(false);
  });

  test.each([
    ['plain text', 'Invalid API Key'],
    ['malformed JSON', '{not json'],
    ['JSON null', 'null'],
    ['JSON array', '[1,2]'],
    ['JSON string', '"just text"'],
    ['empty body', ''],
  ])('%s yields no fields', async (_, body) => {
    const err = await mapped(404, body);
    expect(err).toBeInstanceOf(PineconeNotFoundError);
    expect(err.code).toBeUndefined();
    expect(err.reason).toBeUndefined();
    expect(err.details).toBeUndefined();
  });

  test('extractMessage still returns the same message', async () => {
    const body = {
      error: { code: 'NOT_FOUND', reason: 'X', message: 'Index not found' },
    };
    expect(await extractMessage(responseError(404, body))).toBe(
      'Index not found',
    );
  });
});

// Recorded from a 2026-10 data plane: vector, namespace and bulk import
// errors are google.rpc.Status bodies.
const RPC_NAME_IN_USE_BY_ALIAS = {
  code: 6,
  message:
    "'bb-py-err-al2' is a namespace alias on index bb-py-err-cfg (pointing to namespace 'bb-py-err-ns2'), not a namespace. Writes must target a namespace directly, and a namespace cannot be created under an alias name.",
  details: [
    {
      '@type': 'type.googleapis.com/google.rpc.ErrorInfo',
      reason: 'NAME_IN_USE_BY_ALIAS',
      domain: 'pinecone.io',
      metadata: {
        alias_name: 'bb-py-err-al2',
        target_namespace: 'bb-py-err-ns2',
      },
    },
  ],
};

const RPC_NAMESPACE_TARGETED_BY_ALIAS = {
  code: 9,
  message:
    "Cannot delete namespace 'bb-py-err-ns2' on index bb-py-err-cfg: it is the target of namespace aliases 'bb-py-err-al2'. Repoint or delete those aliases first.",
  details: [
    {
      '@type': 'type.googleapis.com/google.rpc.ErrorInfo',
      reason: 'NAMESPACE_TARGETED_BY_ALIAS',
      domain: 'pinecone.io',
      metadata: {
        aliases: 'bb-py-err-al2',
        namespace: 'bb-py-err-ns2',
        alias_count: '1',
      },
    },
  ],
};

describe('google.rpc.Status bodies', () => {
  test('ErrorReason lists the namespace-alias reasons', () => {
    expect(Errors.ErrorReason).toMatchObject({
      NAME_IN_USE_BY_ALIAS: 'NAME_IN_USE_BY_ALIAS',
      NAMESPACE_TARGETED_BY_ALIAS: 'NAMESPACE_TARGETED_BY_ALIAS',
      NAMESPACE_OPERATION_ON_ALIAS: 'NAMESPACE_OPERATION_ON_ALIAS',
      WRITE_TO_ALIAS: 'WRITE_TO_ALIAS',
      ALIAS_ALREADY_EXISTS: 'ALIAS_ALREADY_EXISTS',
      ALIAS_NAME_INVALID: 'ALIAS_NAME_INVALID',
    });
  });

  test('409 NAME_IN_USE_BY_ALIAS', async () => {
    const err = await mapped(409, RPC_NAME_IN_USE_BY_ALIAS);
    expect(err).toBeInstanceOf(Errors.PineconeConflictError);
    expect(err.status).toBe(409);
    expect(err.code).toBe('ALREADY_EXISTS');
    expect(err.reason).toBe(Errors.ErrorReason.NAME_IN_USE_BY_ALIAS);
    expect(err.details).toEqual({
      alias_name: 'bb-py-err-al2',
      target_namespace: 'bb-py-err-ns2',
    });
    expect(err.message).toContain('is a namespace alias');
  });

  test('400 FAILED_PRECONDITION stays a bad request, with its code, reason and details', async () => {
    const err = await mapped(400, RPC_NAMESPACE_TARGETED_BY_ALIAS);
    expect(err).toBeInstanceOf(PineconeBadRequestError);
    expect(err).not.toBeInstanceOf(PineconeFailedPreconditionError);
    expect(err.name).toBe('PineconeBadRequestError');
    expect(err.status).toBe(400);
    expect(err.code).toBe('FAILED_PRECONDITION');
    expect(err.reason).toBe(Errors.ErrorReason.NAMESPACE_TARGETED_BY_ALIAS);
    expect(err.details).toEqual({
      aliases: 'bb-py-err-al2',
      namespace: 'bb-py-err-ns2',
      alias_count: '1',
    });
    expect(err.message).toContain('returned HTTP status 400.');
    expect(err.message).not.toContain('412');
    expect(err.message).toContain('Repoint or delete those aliases first.');
  });

  test('a control-plane 400 with code FAILED_PRECONDITION stays a bad request', async () => {
    const err = await mapped(400, {
      error: {
        code: 'FAILED_PRECONDITION',
        reason: 'SOME_PRECONDITION',
        message: 'not now',
      },
    });
    expect(err).toBeInstanceOf(PineconeBadRequestError);
    expect(err).not.toBeInstanceOf(PineconeFailedPreconditionError);
    expect(err.code).toBe('FAILED_PRECONDITION');
    expect(err.reason).toBe('SOME_PRECONDITION');
  });

  test('a 412 still raises PineconeFailedPreconditionError', async () => {
    const err = await mapped(412, { code: 9, message: 'm', details: [] });
    expect(err).toBeInstanceOf(PineconeFailedPreconditionError);
    expect(err).not.toBeInstanceOf(PineconeBadRequestError);
  });

  test('a 400 with any other code stays a bad request', async () => {
    const err = await mapped(400, {
      code: 3,
      message: 'Vector dimension 4 does not match the dimension of the index 3',
      details: [],
    });
    expect(err).toBeInstanceOf(PineconeBadRequestError);
    expect(err.status).toBe(400);
    expect(err.code).toBe('INVALID_ARGUMENT');
    expect(err.reason).toBeUndefined();
    expect(err.details).toBeUndefined();
    expect(err.message).toContain(
      'Vector dimension 4 does not match the dimension of the index 3',
    );
  });

  test.each([
    [0, 'OK'],
    [5, 'NOT_FOUND'],
    [8, 'RESOURCE_EXHAUSTED'],
    [16, 'UNAUTHENTICATED'],
  ])('code %i is named %s', (code, name) => {
    expect(
      apiErrorFieldsFromBody(JSON.stringify({ code, message: 'm' })).code,
    ).toBe(name);
  });

  test.each([
    ['an unknown number', 17],
    ['a negative number', -1],
    ['a fraction', 3.5],
    ['an empty string', ''],
    ['null', null],
  ])('code as %s is left out', (_, code) => {
    expect(
      apiErrorFieldsFromBody(JSON.stringify({ code, message: 'm' })),
    ).toEqual({});
  });

  test('a string code passes through', () => {
    expect(
      apiErrorFieldsFromBody(
        JSON.stringify({ code: 'NOT_FOUND', message: 'm' }),
      ),
    ).toEqual({ code: 'NOT_FOUND' });
  });

  test('a code is read when the message is absent', () => {
    expect(apiErrorFieldsFromBody(JSON.stringify({ code: 5 }))).toEqual({
      code: 'NOT_FOUND',
    });
    expect(
      apiErrorFieldsFromBody(
        JSON.stringify({
          code: 3,
          details: [
            {
              '@type': 'type.googleapis.com/google.rpc.ErrorInfo',
              reason: 'FIELD_REQUIRED',
              metadata: { field: 'x' },
            },
          ],
        }),
      ),
    ).toEqual({
      code: 'INVALID_ARGUMENT',
      reason: 'FIELD_REQUIRED',
      details: { field: 'x' },
    });
  });

  test('a 400 FAILED_PRECONDITION without a message keeps its code', async () => {
    const err = await mapped(400, { code: 9 });
    expect(err).toBeInstanceOf(PineconeBadRequestError);
    expect(err.status).toBe(400);
    expect(err.code).toBe('FAILED_PRECONDITION');
  });

  test('the first ErrorInfo is used, after entries of other types', () => {
    const fields = apiErrorFieldsFromBody(
      JSON.stringify({
        code: 3,
        message: 'm',
        details: [
          null,
          'text',
          42,
          ['nested'],
          {
            '@type': 'type.googleapis.com/google.rpc.BadRequest',
            reason: 'NOT_THIS',
          },
          {
            '@type': 'type.googleapis.com/google.rpc.ErrorInfo',
            reason: 'FIRST',
            metadata: { n: '1' },
          },
          {
            '@type': 'type.googleapis.com/google.rpc.ErrorInfo',
            reason: 'SECOND',
            metadata: { n: '2' },
          },
        ],
      }),
    );
    expect(fields).toEqual({
      code: 'INVALID_ARGUMENT',
      reason: 'FIRST',
      details: { n: '1' },
    });
  });

  test.each([
    ['missing', undefined],
    ['empty', {}],
    ['an array', ['x']],
    ['a string', 'x'],
    ['null', null],
  ])('ErrorInfo metadata %s leaves details undefined', (_, metadata) => {
    const fields = apiErrorFieldsFromBody(
      JSON.stringify({
        code: 9,
        message: 'm',
        details: [
          {
            '@type': 'type.googleapis.com/google.rpc.ErrorInfo',
            reason: 'R',
            metadata,
          },
        ],
      }),
    );
    expect(fields).toEqual({ code: 'FAILED_PRECONDITION', reason: 'R' });
  });

  test.each([
    ['a string', 'text'],
    ['a number', 1],
    ['an object', { reason: 'NOT_A_LIST' }],
    ['null', null],
  ])('details as %s yields only the code', (_, details) => {
    expect(
      apiErrorFieldsFromBody(
        JSON.stringify({ code: 5, message: 'm', details }),
      ),
    ).toEqual({ code: 'NOT_FOUND' });
  });

  test('an ErrorInfo with a non-string reason keeps its metadata', () => {
    const fields = apiErrorFieldsFromBody(
      JSON.stringify({
        code: 9,
        message: 'm',
        details: [
          {
            '@type': 'type.googleapis.com/google.rpc.ErrorInfo',
            reason: 7,
            metadata: { k: 'v' },
          },
        ],
      }),
    );
    expect(fields).toEqual({
      code: 'FAILED_PRECONDITION',
      details: { k: 'v' },
    });
  });
});

describe('status', () => {
  test.each([
    400, 401, 402, 403, 404, 405, 409, 412, 413, 422, 429, 500, 501, 503, 418,
  ])(
    'status %i is on the error, its JSON and the PineconeApiError type',
    async (status) => {
      const err: PineconeApiError = await mapped(status, 'text body');
      expect(err.status).toBe(status);
      expect(JSON.parse(JSON.stringify(err)).status).toBe(status);
    },
  );

  test('400 and 403 share a class but not a status', async () => {
    const a = await mapped(400, 'x');
    const b = await mapped(403, 'x');
    expect(a.constructor).toBe(b.constructor);
    expect([a.status, b.status]).toEqual([400, 403]);
  });
});

describe('fields on every status the mapper produces', () => {
  const body = {
    error: {
      code: 'UNAVAILABLE',
      reason: 'SOME_REASON',
      message: 'msg',
      details: { k: 'v' },
    },
  };

  test.each([
    400, 401, 402, 403, 404, 405, 409, 412, 413, 422, 500, 501, 503, 418,
  ])('status %i', async (status) => {
    const err = await mapped(status, body);
    expect(err).toBeInstanceOf(PineconeApiError);
    expect(err).toBeInstanceOf(BasePineconeError);
    expect(err.code).toBe('UNAVAILABLE');
    expect(err.reason).toBe('SOME_REASON');
    expect(err.details).toEqual({ k: 'v' });
  });

  test('a customMessage replaces the message but keeps the fields', async () => {
    const err = (await handleApiError(
      responseError(400, body),
      async () => 'custom',
    )) as PineconeApiError;
    expect(err.message).toContain('custom');
    expect(err.reason).toBe('SOME_REASON');
  });

  test('mapHttpStatusError copies fields given directly', () => {
    const err = mapHttpStatusError({
      status: 500,
      message: 'boom',
      code: 'INTERNAL',
      reason: 'R',
      details: { a: 1 },
    });
    expect(err).toBeInstanceOf(PineconeInternalServerError);
    expect(err.code).toBe('INTERNAL');
    expect(err.reason).toBe('R');
    expect(err.details).toEqual({ a: 1 });
  });

  test("PineconeMaxRetriesExceededError repeats its cause's fields", () => {
    const lastFailure = {
      status: 503,
      message: 'busy',
      code: 'UNAVAILABLE',
      reason: 'R',
      details: { request_id: 'r1' },
    };
    const err = new PineconeMaxRetriesExceededError(
      3,
      lastFailure,
      mapHttpStatusError(lastFailure),
    );
    expect(err.status).toBe(503);
    expect(err.code).toBe('UNAVAILABLE');
    expect(err.reason).toBe('R');
    expect(err.details).toEqual({ request_id: 'r1' });
  });

  test('PineconeMaxRetriesExceededError without an API cause has no fields', () => {
    const err = new PineconeMaxRetriesExceededError(
      3,
      undefined,
      new Error('socket hang up'),
    );
    for (const key of ['code', 'reason', 'details']) {
      expect(Object.prototype.hasOwnProperty.call(err, key)).toBe(false);
    }
  });

  test('non-API errors in the HTTP module are not PineconeApiError', () => {
    expect(new PineconeMaxRetriesExceededError(3)).not.toBeInstanceOf(
      PineconeApiError,
    );
    expect(mapHttpStatusError({ status: 418 })).toBeInstanceOf(
      PineconeUnmappedHttpError,
    );
  });
});

describe('toString, JSON and inspect', () => {
  const body = CAPTURES_2026_10[0].body;

  test('toString lists code, reason and details', async () => {
    const err = await mapped(400, body);
    expect(String(err)).toBe(
      `PineconeBadRequestError: ${err.message} (code: INVALID_ARGUMENT, reason: FIELD_VALUES_CONFLICT, details: ${JSON.stringify(body.error.details)})`,
    );
  });

  test('toString lists only the code for a 2026-07 body', async () => {
    const err = await mapped(400, CAPTURES_2026_07[0].body);
    expect(String(err)).toBe(
      `PineconeBadRequestError: ${err.message} (code: INVALID_ARGUMENT)`,
    );
  });

  test('toString is unchanged when no field is set', async () => {
    const err = await mapped(404, 'not found');
    expect(String(err)).toBe(`PineconeNotFoundError: ${err.message}`);
  });

  test('toString survives details that cannot be serialized', () => {
    const details: Record<string, unknown> = {};
    details.self = details;
    const err = mapHttpStatusError({ status: 400, message: 'm', details });
    expect(() => String(err)).not.toThrow();
  });

  test('JSON.stringify keeps name, message and the fields', async () => {
    const err = await mapped(400, body);
    expect(JSON.parse(JSON.stringify(err))).toEqual({
      name: 'PineconeBadRequestError',
      message: err.message,
      status: 400,
      code: 'INVALID_ARGUMENT',
      reason: 'FIELD_VALUES_CONFLICT',
      details: body.error.details,
    });
  });

  test('JSON.stringify omits fields the body did not carry', async () => {
    const err = await mapped(404, 'not found');
    expect(JSON.parse(JSON.stringify(err))).toEqual({
      name: 'PineconeNotFoundError',
      message: err.message,
      status: 404,
    });
  });

  test('util.inspect shows the fields', async () => {
    const err = await mapped(400, body);
    const shown = inspect(err, { depth: 5 });
    expect(shown).toContain("code: 'INVALID_ARGUMENT'");
    expect(shown).toContain("reason: 'FIELD_VALUES_CONFLICT'");
    expect(shown).toContain("relation: 'greater_than'");
  });
});
