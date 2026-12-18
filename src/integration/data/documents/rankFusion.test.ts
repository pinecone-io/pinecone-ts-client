import { PineconeBadRequestError } from '../../../errors';
import {
  Pinecone,
  Index,
  DocumentScoringMethod,
  SearchDocumentsResponse,
} from '../../../index';
import {
  assertWithRetries,
  randomName,
  retryDeletes,
} from '../../test-helpers';

const DENSE_MODEL = 'multilingual-e5-large';

const documents = [
  {
    _id: 'd1',
    title: 'fox and dog',
    body: 'the quick brown fox jumps over the lazy dog',
    summary: 'fox and dog',
  },
  {
    _id: 'd2',
    title: 'vector database',
    body: 'pinecone serverless vector database',
    summary: 'vector database',
  },
  {
    _id: 'd3',
    title: 'grey wolf',
    body: 'a slow grey wolf sleeps under the old oak tree',
    summary: 'grey wolf under an oak tree',
  },
  {
    _id: 'd4',
    title: 'search service',
    body: 'managed vector search service for developers',
    summary: 'search service',
  },
];

const lexical: DocumentScoringMethod = {
  type: 'text',
  fields: ['title'],
  query: 'fox dog',
  alias: 'lexical',
};
const semantic: DocumentScoringMethod = {
  type: 'embed',
  field: 'body',
  query: 'a fox leaping over a dog',
  alias: 'semantic',
};
const sparse: DocumentScoringMethod = {
  type: 'sparse_embed',
  field: 'summary',
  query: 'fox and dog',
  alias: 'sparse',
};

describe('rank fusion in document search', () => {
  const pc = new Pinecone();
  const name = randomName('documents-fusion');
  const namespace = 'fusion';
  let index: Index;

  beforeAll(async () => {
    await pc.indexes.create({
      name,
      deployment: {
        deploymentType: 'managed',
        cloud: 'aws',
        region: 'us-east-1',
      },
      schema: {
        fields: {
          title: { type: 'string', fullTextSearch: {} },
          body: { type: 'string', embed: { model: DENSE_MODEL } },
          summary: { type: 'string', sparseEmbed: {}, storeText: false },
        },
      },
      waitUntilReady: true,
      timeout: 300_000,
    });
    index = pc.index({ name, namespace });
    await index.documents.upsert({ documents });
    // Upserted documents become searchable asynchronously. Each clause must
    // rank its positive control before the fused searches run.
    for (const clause of [lexical, semantic, sparse]) {
      await assertWithRetries(
        () =>
          index.documents.search({
            scoreBy: [{ ...clause, alias: undefined }],
            topK: 4,
          }),
        (result: SearchDocumentsResponse) => {
          expect(result.matches[0]?._id).toBe('d1');
        },
      );
    }
  }, 900_000);

  afterAll(async () => {
    await retryDeletes(pc, name);
  });

  test('fuses a text and an embed clause with default settings', async () => {
    const result = await index.documents.search({
      scoreBy: [
        { ...lexical, alias: undefined },
        { ...semantic, alias: undefined },
      ],
      fusion: { type: 'rrf' },
      topK: 4,
      includeFields: ['title'],
    });

    expect(result.namespace).toBe(namespace);
    expect(result.matches[0]?._id).toBe('d1');
    expect(result.matches[0]?.title).toBe('fox and dog');
    for (const match of result.matches) {
      expect(typeof match._score).toBe('number');
      expect(match).not.toHaveProperty('_clauses');
    }
    const scores = result.matches.map(({ _score }) => _score as number);
    expect(scores).toEqual([...scores].sort((a, b) => b - a));
  });

  test('returns per-clause ranks aligned with scoreBy for weighted clauses', async () => {
    const scoreBy = [lexical, semantic, sparse];
    const result = await index.documents.search({
      scoreBy,
      fusion: {
        type: 'rrf',
        clauses: {
          lexical: { weight: 1 },
          semantic: { weight: 2 },
          sparse: { weight: 1 },
        },
        includeScores: true,
      },
      topK: 4,
    });

    expect(result.matches[0]?._id).toBe('d1');
    for (const match of result.matches) {
      expect(match._clauses).toHaveLength(scoreBy.length);
      for (const clause of match._clauses ?? []) {
        if (clause === null) continue;
        expect(Number.isInteger(clause.rank)).toBe(true);
        expect(clause.rank).toBeGreaterThanOrEqual(1);
        if (clause.score !== null) {
          expect(typeof clause.score).toBe('number');
        }
      }
    }
    expect(result.matches[0]?._clauses?.[0]?.rank).toBe(1);
  });

  test('accepts a fusion window and rank constant', async () => {
    const result = await index.documents.search({
      scoreBy: [lexical, semantic],
      fusion: { type: 'rrf', window: 100, rankConstant: 10 },
      topK: 2,
    });

    expect(result.matches.length).toBeGreaterThan(0);
    expect(result.matches.length).toBeLessThanOrEqual(2);
  });

  test('accepts per-clause windows', async () => {
    const result = await index.documents.search({
      scoreBy: [lexical, semantic],
      fusion: {
        type: 'rrf',
        clauses: { lexical: { window: 50 }, semantic: { window: 200 } },
      },
      topK: 2,
    });

    expect(result.matches.length).toBeGreaterThan(0);
  });

  test('rejects a clauses key that names no scoreBy alias', async () => {
    await expect(
      index.documents.search({
        scoreBy: [lexical, semantic],
        fusion: {
          type: 'rrf',
          clauses: {
            lexical: { weight: 1 },
            semantic: { weight: 1 },
            missing: { weight: 1 },
          },
        },
        topK: 2,
      }),
    ).rejects.toBeInstanceOf(PineconeBadRequestError);
  });

  test('rejects a fusion window below topK', async () => {
    await expect(
      index.documents.search({
        scoreBy: [lexical, semantic],
        fusion: { type: 'rrf', window: 1 },
        topK: 2,
      }),
    ).rejects.toBeInstanceOf(PineconeBadRequestError);
  });
});
