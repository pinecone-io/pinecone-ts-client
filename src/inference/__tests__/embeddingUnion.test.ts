import { Pinecone } from '../../index';
import type {
  DenseEmbedding,
  Embedding,
  EmbeddingsList,
  SparseEmbedding,
} from '../../index';

const embedWith = async (body: object): Promise<EmbeddingsList> => {
  const pc = new Pinecone({
    apiKey: 'mock-key',
    controllerHostUrl: 'https://embed.test.pinecone.io',
    maxRetries: 0,
    fetchApi: async () =>
      new Response(JSON.stringify(body), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
  });
  return pc.inference.embed({ model: 'm', inputs: ['a'] });
};

describe('EmbeddingsList.data narrows like 9.x', () => {
  test('a dense embedding narrows to required values', async () => {
    const result = await embedWith({
      model: 'm',
      vector_type: 'dense',
      data: [{ vector_type: 'dense', values: [0.1, 0.2] }],
      usage: { total_tokens: 1 },
    });
    const embedding = result.data[0];
    if (embedding.vectorType !== 'dense') throw new Error('not dense');
    const values: number[] = embedding.values;
    const dense: DenseEmbedding = embedding;
    expect(values).toEqual([0.1, 0.2]);
    expect(dense.vectorType).toBe('dense');
  });

  test('a sparse embedding narrows to required values and indices', async () => {
    const result = await embedWith({
      model: 'm',
      vector_type: 'sparse',
      data: [
        {
          vector_type: 'sparse',
          sparse_values: [0.5],
          sparse_indices: [7],
          sparse_tokens: ['hi'],
        },
      ],
      usage: { total_tokens: 1 },
    });
    const embedding = result.data[0];
    if (embedding.vectorType !== 'sparse') throw new Error('not sparse');
    const sparse: SparseEmbedding = embedding;
    const indices: number[] = sparse.sparseIndices;
    const values: number[] = sparse.sparseValues;
    expect([indices, values, sparse.sparseTokens]).toEqual([
      [7],
      [0.5],
      ['hi'],
    ]);
  });

  test('an unknown vector type passes through and matches neither case', async () => {
    const result = await embedWith({
      model: 'm',
      vector_type: 'binary',
      data: [{ vector_type: 'binary' }],
      usage: { total_tokens: 1 },
    });
    const embedding: Embedding = result.data[0];
    expect(embedding.vectorType).toBe('binary');
    expect(['dense', 'sparse']).not.toContain(embedding.vectorType);
  });
});
