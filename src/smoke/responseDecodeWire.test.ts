import { AdminClient, Errors, Index, Pinecone } from '../index';
import { OAUTH_TOKEN_URL } from '../admin/tokenProvider';

const control = 'https://api.decode.test.pinecone.io';
const host = 'https://decode-idx.svc.test.pinecone.io';
const assistantHost = 'https://decode-asst.test.pinecone.io';
const json = { 'content-type': 'application/json' };

type Body = string | (() => ReadableStream<Uint8Array>);

// Every success response gets the same body, so the call under test decides
// what fails; the OAuth token request is answered normally for admin calls.
const transport = (body: Body) =>
  jest.fn(async (input: RequestInfo | URL) => {
    if (String(input) === OAUTH_TOKEN_URL) {
      return new Response(JSON.stringify({ access_token: 't' }), {
        status: 200,
        headers: json,
      });
    }
    return new Response(typeof body === 'string' ? body : body(), {
      status: 200,
      headers: json,
    });
  });

const clients = (body: Body) => {
  const fetchApi = transport(body);
  const pc = new Pinecone({
    apiKey: 'mock-key',
    controllerHostUrl: control,
    maxRetries: 0,
    fetchApi,
  });
  const admin = new AdminClient({
    clientId: 'id',
    clientSecret: 'secret',
    controllerHostUrl: control,
    fetchApi,
  });
  return {
    index: pc.index({ host }),
    assistant: pc.assistant({ name: 'a', host: assistantHost }),
    pc,
    admin,
    fetchApi,
  };
};

type Clients = ReturnType<typeof clients>;
const calls: Array<[string, (c: Clients) => Promise<unknown>]> = [
  [
    'index.upsert',
    ({ index }) => index.upsert({ records: [{ id: '1', values: [1] }] }),
  ],
  ['index.fetch', ({ index }) => index.fetch({ ids: ['1'] })],
  [
    'index.fetchByMetadata',
    ({ index }) => index.fetchByMetadata({ filter: { a: 1 } }),
  ],
  ['index.query', ({ index }) => index.query({ topK: 1, vector: [1] })],
  ['index.update', ({ index }) => index.update({ id: '1', values: [1] })],
  ['index.describeIndexStats', ({ index }) => index.describeIndexStats()],
  ['index.listPaginated', ({ index }) => index.listPaginated()],
  [
    'index.searchRecords',
    ({ index }) =>
      index.searchRecords({ query: { topK: 1, inputs: { text: 'a' } } }),
  ],
  [
    'index.createNamespace',
    ({ index }) => index.createNamespace({ name: 'n' }),
  ],
  ['index.listNamespaces', ({ index }) => index.listNamespaces()],
  ['index.describeNamespace', ({ index }) => index.describeNamespace('n')],
  ['index.startImport', ({ index }) => index.startImport({ uri: 's3://b/p' })],
  ['index.listImports', ({ index }) => index.listImports()],
  ['index.describeImport', ({ index }) => index.describeImport('1')],
  [
    'inference.embed',
    ({ pc }) => pc.inference.embed({ model: 'm', inputs: ['a'] }),
  ],
  [
    'inference.rerank',
    ({ pc }) =>
      pc.inference.rerank({ model: 'm', query: 'q', documents: ['a'] }),
  ],
  ['inference.listModels', ({ pc }) => pc.inference.listModels()],
  ['inference.getModel', ({ pc }) => pc.inference.getModel('m')],
  ['admin.projects.list', ({ admin }) => admin.projects.list()],
  ['admin.apiKeys.list', ({ admin }) => admin.apiKeys.list('p')],
  ['assistants.list', ({ pc }) => pc.assistants.list()],
  ['assistants.describe', ({ pc }) => pc.assistants.describe('a')],
  ['assistants.create', ({ pc }) => pc.assistants.create({ name: 'a' })],
  ['assistants.update', ({ pc }) => pc.assistants.update({ name: 'a' })],
  [
    'assistants.evaluate',
    ({ pc }) =>
      pc.assistants.evaluate({ question: 'q', answer: 'a', groundTruth: 'g' }),
  ],
  ['assistant.listFiles', ({ assistant }) => assistant.listFiles()],
  ['assistant.describeFile', ({ assistant }) => assistant.describeFile('f')],
  ['assistant.deleteFile', ({ assistant }) => assistant.deleteFile('f')],
  [
    'assistant.describeOperation',
    ({ assistant }) => assistant.describeOperation('o'),
  ],
  ['assistant.listOperations', ({ assistant }) => assistant.listOperations()],
  ['assistant.chat', ({ assistant }) => assistant.chat({ messages: ['hi'] })],
  [
    'assistant.chatCompletion',
    ({ assistant }) => assistant.chatCompletion({ messages: ['hi'] }),
  ],
  ['assistant.context', ({ assistant }) => assistant.context({ query: 'q' })],
  [
    'assistant.uploadFile',
    ({ assistant }) =>
      assistant.uploadFile({ file: Buffer.from('a'), fileName: 'a.txt' }),
  ],
  [
    'assistant.upsertFile',
    ({ assistant }) =>
      assistant.upsertFile({
        assistantFileId: 'f',
        file: Buffer.from('a'),
        fileName: 'a.txt',
      }),
  ],
];

describe('a success response that fails to decode', () => {
  test.each(calls)(
    '%s raises PineconeResponseParsingError naming the request URL',
    async (_, call) => {
      const c = clients('{"x": [');
      const error = await call(c).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(Errors.PineconeResponseParsingError);
      // The generated method name (queryVectors, upsertVectors) is not a call users make.
      expect((error as Error).message).toMatch(
        /^Pinecone returned a response from https:\/\/\S+ that the SDK could not decode: /,
      );
      expect((error as Error).cause).toHaveProperty('name', 'SyntaxError');
    },
  );

  test.each<[string, (c: Clients) => Promise<unknown>, string]>([
    ['index.query', calls[3][1], '{"matches": {"oops": 1}}'],
    ['inference.embed', calls[14][1], '{"model": "m", "data": {"oops": 1}}'],
  ])(
    '%s with a list replaced by an object raises PineconeResponseParsingError',
    async (_, call, body) => {
      const error = await call(clients(body)).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(Errors.PineconeResponseParsingError);
    },
  );
});

describe('a connection dropped while reading a success body', () => {
  // Mirrors undici: a socket closed mid-body surfaces as TypeError('terminated')
  // with the transport code on its cause.
  const dropped = () =>
    new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('{"x": ['));
        controller.error(
          Object.assign(new TypeError('terminated'), {
            cause: Object.assign(new Error('other side closed'), {
              code: 'UND_ERR_SOCKET',
            }),
          }),
        );
      },
    });

  test.each(calls)('%s raises PineconeConnectionError', async (_, call) => {
    const error = await call(clients(dropped)).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(Errors.PineconeConnectionError);
  });
});

test('assistant.deleteFile resolves without an operation on 204', async () => {
  const { assistant, fetchApi } = clients('');
  fetchApi.mockResolvedValueOnce(new Response(null, { status: 204 }));

  await expect(assistant.deleteFile('f')).resolves.toBeUndefined();
});

test('assistant.deleteFile still reports a missing file on 404', async () => {
  const { assistant, fetchApi } = clients('');
  fetchApi.mockResolvedValueOnce(
    new Response(
      JSON.stringify({ error: { code: 'NOT_FOUND', message: 'gone' } }),
      {
        status: 404,
        headers: json,
      },
    ),
  );

  const error = await assistant.deleteFile('f').catch((e: unknown) => e);
  expect(error).toBeInstanceOf(Errors.PineconeNotFoundError);
  expect(error).toHaveProperty('status', 404);
});

test('an HTTP error keeps its mapped class through the wrapper', async () => {
  const fetchApi = jest.fn(
    async () =>
      new Response(
        JSON.stringify({
          error: { code: 'NOT_FOUND', message: 'gone' },
          status: 404,
        }),
        { status: 404, headers: json },
      ),
  );
  const index: Index = new Pinecone({
    apiKey: 'mock-key',
    controllerHostUrl: control,
    maxRetries: 0,
    fetchApi,
  }).index({ host });
  const error = await index.query({ topK: 1, vector: [1] }).catch((e) => e);
  expect(error).toBeInstanceOf(Errors.PineconeNotFoundError);
  expect(error.message).toContain('gone');
});
