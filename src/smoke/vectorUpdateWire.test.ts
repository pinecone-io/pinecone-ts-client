import { Pinecone } from '../index';

const host = 'https://vector-update.svc.test.pinecone.io';
const namespace = 'movies';
const filter = { genre: { $eq: 'comedy' } };

const json = (body: object) =>
  new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });

const pinecone = (fetchApi: jest.Mock) =>
  new Pinecone({ apiKey: 'mock-update-key', fetchApi, maxRetries: 0 });

const sentBody = (transport: jest.Mock) => {
  expect(transport).toHaveBeenCalledTimes(1);
  const [url, init] = transport.mock.calls[0];
  expect(url).toBe(`${host}/vectors/update`);
  expect(init.method).toBe('POST');
  return JSON.parse(init.body);
};

describe('vector update wire contract', () => {
  test('a namespace-scoped dry run sends dryRun and returns matchedRecords', async () => {
    const transport = jest
      .fn()
      .mockImplementation(async () => json({ matchedRecords: 1 }));
    const index = pinecone(transport).index({ host }).namespace(namespace);

    await expect(
      index.update({ filter, metadata: { x: 'y' }, dryRun: true }),
    ).resolves.toStrictEqual({ matchedRecords: 1 });
    expect(sentBody(transport)).toEqual({
      dryRun: true,
      filter,
      namespace,
      setMetadata: { x: 'y' },
    });
  });

  test('a filtered update without dryRun omits it and returns matchedRecords', async () => {
    const transport = jest
      .fn()
      .mockImplementation(async () => json({ matchedRecords: 4 }));
    const index = pinecone(transport).index({ host });

    await expect(
      index.update({ filter, metadata: { x: 'y' }, namespace }),
    ).resolves.toStrictEqual({ matchedRecords: 4 });
    expect(sentBody(transport)).toEqual({
      filter,
      namespace,
      setMetadata: { x: 'y' },
    });
  });

  test('an update by id resolves to an empty object when the server sends no count', async () => {
    const transport = jest.fn().mockImplementation(async () => json({}));
    const index = pinecone(transport).index({ host, namespace });

    await expect(
      index.update({ id: 'v1', metadata: { x: 'y' } }),
    ).resolves.toStrictEqual({});
    expect(sentBody(transport)).toEqual({
      id: 'v1',
      namespace,
      setMetadata: { x: 'y' },
    });
  });

  test('an update by id sends dryRun as given', async () => {
    const transport = jest.fn().mockImplementation(async () => json({}));
    const index = pinecone(transport).index({ host, namespace });

    await expect(
      index.update({ id: 'v1', metadata: { x: 'y' }, dryRun: true }),
    ).resolves.toStrictEqual({});
    expect(sentBody(transport)).toEqual({
      dryRun: true,
      id: 'v1',
      namespace,
      setMetadata: { x: 'y' },
    });
  });

  test('the legacy Index entry point passes dryRun through', async () => {
    const transport = jest
      .fn()
      .mockImplementation(async () => json({ matchedRecords: 2 }));
    const index = pinecone(transport).Index('legacy-index', host);

    await expect(
      index.update({ filter, metadata: { x: 'y' }, dryRun: true }),
    ).resolves.toStrictEqual({ matchedRecords: 2 });
    expect(sentBody(transport)).toMatchObject({ dryRun: true, filter });
  });
});
