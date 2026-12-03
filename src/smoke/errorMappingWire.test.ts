import { Pinecone } from '../index';
import {
  PineconeAuthorizationError,
  PineconeBadRequestError,
  PineconeInternalServerError,
  PineconeNotFoundError,
  PineconeMaxRetriesExceededError,
  PineconeUnavailableError,
  PineconeUnmappedHttpError,
} from '../errors';

const CONTROL_PLANE = 'https://api.test.pinecone.io';
const DATA_HOST = 'https://errors.svc.test.pinecone.io';

const client = (fetchApi: jest.Mock, maxRetries: number) =>
  new Pinecone({
    apiKey: 'mock-errors-key',
    controllerHostUrl: CONTROL_PLANE,
    fetchApi,
    maxRetries,
  });

const respond = (status: number, body: string, contentType?: string) =>
  jest.fn().mockImplementation(
    async () =>
      new Response(body, {
        status,
        headers: contentType ? { 'Content-Type': contentType } : {},
      }),
  );

const errorBody = (status: number, message: string) =>
  JSON.stringify({ error: { code: 'UNKNOWN', message }, status });

describe('5xx error mapping on the wire', () => {
  test('maxRetries 0: a 500 raises PineconeInternalServerError with status, URL and server message', async () => {
    const transport = respond(
      500,
      errorBody(500, 'srv: shard 3 unavailable'),
      'application/json',
    );

    const error = await client(transport, 0)
      .indexes.describe('x')
      .catch((e) => e);

    expect(transport).toHaveBeenCalledTimes(1);
    expect(error).toBeInstanceOf(PineconeInternalServerError);
    expect(error.status).toBe(500);
    expect(error.message).toContain(`${CONTROL_PLANE}/indexes/x`);
    expect(error.message).toContain('Status Code: 500.');
    expect(error.message).toContain('srv: shard 3 unavailable');
  });

  test('maxRetries 0: a data-plane 503 raises PineconeUnavailableError', async () => {
    const transport = respond(
      503,
      errorBody(503, 'srv: try again'),
      'application/json',
    );

    const error = await client(transport, 0)
      .index({ host: DATA_HOST })
      .query({ topK: 1, vector: [1] })
      .catch((e) => e);

    expect(transport).toHaveBeenCalledTimes(1);
    expect(error).toBeInstanceOf(PineconeUnavailableError);
    expect(error.status).toBe(503);
    expect(error.message).toContain('Status Code: 503.');
    expect(error.message).toContain('srv: try again');
  });

  test('maxRetries 0: an unmapped 502 keeps the status and the raw body', async () => {
    const transport = respond(502, '<html>srv Bad Gateway</html>', 'text/html');

    const error = await client(transport, 0)
      .inference.embed({ model: 'm', inputs: ['x'] })
      .catch((e) => e);

    expect(transport).toHaveBeenCalledTimes(1);
    expect(error).toBeInstanceOf(PineconeUnmappedHttpError);
    expect(error.status).toBe(502);
    expect(error.message).toContain('Status: 502.');
    expect(error.message).toContain('<html>srv Bad Gateway</html>');
  });

  test('exhausted retries keep PineconeMaxRetriesExceededError, with the status, server message and mapped cause', async () => {
    const transport = respond(
      500,
      errorBody(500, 'srv: shard 3 unavailable'),
      'application/json',
    );

    const error = await client(transport, 1)
      .indexes.describe('x')
      .catch((e) => e);

    expect(transport).toHaveBeenCalledTimes(2);
    expect(error).toBeInstanceOf(PineconeMaxRetriesExceededError);
    expect(error.status).toBe(500);
    expect(error.message).toContain(
      `The last attempt to ${CONTROL_PLANE}/indexes/x returned HTTP status 500. srv: shard 3 unavailable`,
    );
    expect(error.cause).toBeInstanceOf(PineconeInternalServerError);
    expect(error.cause.message).toContain('srv: shard 3 unavailable');
  });
});

describe('5xx code, reason and details with and without retries', () => {
  const body = JSON.stringify({
    error: {
      code: 'UNAVAILABLE',
      reason: 'FUTURE_INTERNAL_REASON',
      message: 'srv: try again',
      details: { request_id: 'r1' },
    },
    status: 503,
  });

  test.each([
    ['describe', (pc: Pinecone) => pc.indexes.describe('x')],
    [
      'query',
      (pc: Pinecone) =>
        pc.index({ host: DATA_HOST }).query({ topK: 1, vector: [1] }),
    ],
  ])(
    '%s: maxRetries 0 and exhausted retries read the same fields',
    async (_, call) => {
      const once = await call(
        client(respond(503, body, 'application/json'), 0),
      ).catch((e) => e);
      const retried = await call(
        client(respond(503, body, 'application/json'), 1),
      ).catch((e) => e);

      expect(once).toBeInstanceOf(PineconeUnavailableError);
      expect(retried).toBeInstanceOf(PineconeMaxRetriesExceededError);
      expect(retried.cause).toBeInstanceOf(PineconeUnavailableError);
      for (const error of [once, retried, retried.cause]) {
        expect(error.status).toBe(503);
        expect(error.code).toBe('UNAVAILABLE');
        expect(error.reason).toBe('FUTURE_INTERNAL_REASON');
        expect(error.details).toEqual({ request_id: 'r1' });
      }
    },
  );
});

describe('4xx error messages on the wire', () => {
  const create = {
    name: 'x',
    deployment: {
      deploymentType: 'managed',
      cloud: 'aws',
      region: 'us-east-1',
    },
    schema: {
      fields: { e: { type: 'dense_vector', dimension: 4, metric: 'cosine' } },
    },
  } as const;

  test('a data-plane 404 keeps the rpc.Status message', async () => {
    const transport = respond(
      404,
      JSON.stringify({
        code: 5,
        message: "No namespace: 'ns1' found in index idx",
        details: [],
      }),
      'application/json',
    );

    const error = await client(transport, 0)
      .index({ host: DATA_HOST })
      .describeNamespace('ns1')
      .catch((e) => e);

    expect(error).toBeInstanceOf(PineconeNotFoundError);
    expect(error.status).toBe(404);
    expect(error.message).toBe(
      `A call to ${DATA_HOST}/namespaces/ns1 returned HTTP status 404. No namespace: 'ns1' found in index idx`,
    );
  });

  test('a 401 keeps the server message next to the configuration advice', async () => {
    const transport = respond(
      401,
      errorBody(401, 'API key is disabled for project p1'),
      'application/json',
    );

    const error = await client(transport, 0)
      .indexes.list()
      .catch((e) => e);

    expect(error).toBeInstanceOf(PineconeAuthorizationError);
    expect(error.status).toBe(401);
    expect(error.message).toContain(
      `rejected while calling ${CONTROL_PLANE}/indexes. API key is disabled for project p1`,
    );
  });

  test('a 400 on create names the status and URL before the server message', async () => {
    const transport = respond(
      400,
      errorBody(400, 'Invalid metric'),
      'application/json',
    );

    const error = await client(transport, 0)
      .indexes.create(create)
      .catch((e) => e);

    expect(error).toBeInstanceOf(PineconeBadRequestError);
    expect(error.message).toBe(
      `A call to ${CONTROL_PLANE}/indexes returned HTTP status 400. Invalid metric`,
    );
  });

  test.each([
    [400, 'create', (pc: Pinecone) => pc.indexes.create(create)],
    [403, 'delete', (pc: Pinecone) => pc.indexes.delete('x')],
  ])(
    'an empty %i body on %s still gives a message',
    async (status, _, call) => {
      const transport = respond(status, '', 'application/json');

      const error = await call(client(transport, 0)).catch((e) => e);

      expect(error).toBeInstanceOf(PineconeBadRequestError);
      expect(error.status).toBe(status);
      expect(error.message).toMatch(
        new RegExp(`^A call to .+ returned HTTP status ${status}\\.$`),
      );
    },
  );

  test('a non-string server message is serialized, not "[object Object]"', async () => {
    const transport = respond(
      400,
      JSON.stringify({
        error: { code: 'INVALID_ARGUMENT', message: { text: 'srv-msg-obj' } },
        status: 400,
      }),
      'application/json',
    );

    const error = await client(transport, 0)
      .indexes.describe('x')
      .catch((e) => e);

    expect(error).toBeInstanceOf(PineconeBadRequestError);
    expect(error.message).toContain('{"text":"srv-msg-obj"}');
    expect(error.message).not.toContain('[object Object]');
  });
});
