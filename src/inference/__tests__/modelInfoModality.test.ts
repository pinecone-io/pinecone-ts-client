import { Pinecone } from '../../index';
import type { ModelInfo } from '../../index';

const model = (modalities?: unknown) => ({
  model: 'multilingual-e5-large',
  short_description: 'm',
  type: 'embed',
  ...(modalities === undefined ? {} : { modalities }),
  max_batch_size: 96,
  max_sequence_length: 507,
  provider_name: 'Microsoft',
  supported_parameters: [],
});

const clientReturning = (body: object) =>
  new Pinecone({
    apiKey: 'mock-key',
    controllerHostUrl: 'https://models.test.pinecone.io',
    maxRetries: 0,
    fetchApi: async () =>
      new Response(JSON.stringify(body), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
  });

describe('deprecated ModelInfo.modality', () => {
  test('getModel reports the first modality, compiling as 9.x did', async () => {
    const info = await clientReturning(model(['text'])).inference.getModel(
      'multilingual-e5-large',
    );
    const modality: string | undefined = info.modality;
    expect(modality).toBe('text');
    expect(info.modalities).toEqual(['text']);
  });

  test('listModels reports it on every model, preferring text', async () => {
    const list = await clientReturning({
      models: [
        model(['text']),
        model(['image', 'text']),
        model(['image']),
        model(['image', 'pdf']),
      ],
    }).inference.listModels();
    expect(list.models.map((m) => m.modality)).toEqual([
      'text',
      'text',
      'image',
      undefined,
    ]);
  });

  test.each([
    ['empty', []],
    ['absent', undefined],
    ['malformed', 'text'],
  ])('is undefined when modalities is %s', async (_, modalities) => {
    const info = await clientReturning(model(modalities)).inference.getModel(
      'multilingual-e5-large',
    );
    expect(info.modality).toBeUndefined();
  });

  test('follows later changes to modalities', async () => {
    const info = await clientReturning(model(['text'])).inference.getModel(
      'multilingual-e5-large',
    );
    info.modalities = ['pdf'];
    expect(info.modality).toBe('pdf');
  });

  test('is enumerable, so JSON keeps it as 9.x did', async () => {
    const info = await clientReturning(model(['text'])).inference.getModel(
      'multilingual-e5-large',
    );
    expect(Object.keys(info)).toContain('modality');
    expect(JSON.parse(JSON.stringify(info)).modality).toBe('text');
  });

  test('can still be assigned, as in 9.x fixtures', async () => {
    const info = await clientReturning(model(['text'])).inference.getModel(
      'multilingual-e5-large',
    );
    info.modality = 'image';
    expect(info.modality).toBe('image');
    const fixture: ModelInfo = {
      model: 'm',
      shortDescription: 'd',
      type: 'embed',
      modalities: ['text'],
      modality: 'text',
      maxBatchSize: 1,
      maxSequenceLength: 1,
      providerName: 'p',
      supportedParameters: [],
    };
    expect(fixture.modality).toBe('text');
  });
});
