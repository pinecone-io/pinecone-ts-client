import type {
  InferenceApi,
  ListModelsRequest,
  ModelInfoList,
} from '../../pinecone-generated-ts-fetch/inference';
import { listModels } from '../listModels';
import { X_PINECONE_API_VERSION } from '../../pinecone-generated-ts-fetch/inference/api_version';

const setupListModelsResponse = (response = {}, isSuccessful = true) => {
  const fakeListModels: (req: ListModelsRequest) => Promise<ModelInfoList> =
    jest
      .fn()
      .mockImplementation(() =>
        isSuccessful ? Promise.resolve(response) : Promise.reject(response),
      );

  const IA = { listModels: fakeListModels } as InferenceApi;
  return IA;
};

describe('listModels', () => {
  test('calls OpenAPI listModels with correct request', async () => {
    const IA = setupListModelsResponse();
    await listModels(IA)({ type: 'embed', vectorType: 'sparse' });
    expect(IA.listModels).toHaveBeenCalledWith({
      type: 'embed',
      vectorType: 'sparse',
      xPineconeApiVersion: X_PINECONE_API_VERSION,
    });
  });

  test('passes modality through when set', async () => {
    const IA = setupListModelsResponse();
    await listModels(IA)({ modality: 'image' });
    expect(IA.listModels).toHaveBeenCalledWith({
      modality: 'image',
      xPineconeApiVersion: X_PINECONE_API_VERSION,
    });
  });

  test('omits modality when not set', async () => {
    const IA = setupListModelsResponse();
    await listModels(IA)({ type: 'embed' });
    const request = (IA.listModels as jest.Mock).mock.calls[0][0];
    expect(request).not.toHaveProperty('modality');
  });
});
