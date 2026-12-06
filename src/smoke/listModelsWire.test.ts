import { Pinecone } from '../index';

const setup = () => {
  const fetchApi = jest.fn(
    async () =>
      new Response('{"models":[]}', {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
  );
  const pc = new Pinecone({ apiKey: 'mock-key', maxRetries: 0, fetchApi });
  const query = () =>
    new URL(String((fetchApi.mock.calls[0] as unknown[])[0])).searchParams;
  return { pc, query };
};

describe('inference.listModels query parameters', () => {
  test('sends modality when set', async () => {
    const { pc, query } = setup();
    await pc.inference.listModels({
      type: 'embed',
      vectorType: 'dense',
      modality: 'image',
    });
    expect(query().get('modality')).toBe('image');
    expect(query().get('type')).toBe('embed');
    expect(query().get('vector_type')).toBe('dense');
  });

  test('omits modality when not set', async () => {
    const { pc, query } = setup();
    await pc.inference.listModels({ type: 'embed' });
    expect(query().has('modality')).toBe(false);
  });
});
