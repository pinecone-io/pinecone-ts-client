import { Errors, Pinecone } from '../index';

const control = 'https://api.error-body.test.pinecone.io';

const client = (fetchApi: jest.Mock) =>
  new Pinecone({
    apiKey: 'mock-error-body-key',
    controllerHostUrl: control,
    maxRetries: 0,
    fetchApi,
  });

describe('response body on 5xx errors', () => {
  test('a JSON 500 body that holds more than the message is shown', async () => {
    const body = {
      error: { code: 'INTERNAL', message: 'srv', details: { trace: 't1' } },
      status: 500,
    };
    const fetchApi = jest.fn(
      async () =>
        new Response(JSON.stringify(body), {
          status: 500,
          headers: { 'content-type': 'application/json' },
        }),
    );

    const error = await client(fetchApi)
      .indexes.describe('x')
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(Errors.PineconeInternalServerError);
    expect((error as Error).message).toContain(`Body: ${JSON.stringify(body)}`);
  });

  test('a plain-text body is not repeated', async () => {
    const fetchApi = jest.fn(
      async () => new Response('upstream gone', { status: 502 }),
    );

    const error = await client(fetchApi)
      .inference.embed({ model: 'm', inputs: ['x'] })
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(Errors.PineconeUnmappedHttpError);
    expect((error as Error).message).not.toContain('Body:');
    expect((error as Error).message).toContain('upstream gone');
  });
});
