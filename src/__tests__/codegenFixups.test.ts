import { spawnSync } from 'child_process';
import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';
import {
  DocumentScoringMethodFromJSON,
  DocumentScoringMethodToJSON,
  DocumentSearchMatchFromJSON,
  DocumentSearchMatchToJSON,
  IndexDescriptionFromJSON,
  UpdateDocumentsRequestToJSON,
  VectorToJSON,
} from '../pinecone-generated-ts-fetch/db_data';
import {
  BackupListFromJSON,
  BackupScheduleHistoryListFromJSON,
  BackupScheduleListFromJSON,
  CollectionListFromJSON,
  ConversionJobListFromJSON,
  CreateIndexSchemaFieldToJSON,
  IndexDeploymentFromJSON,
  IndexDeploymentRequestFromJSON,
  IndexDeploymentRequestToJSON,
  IndexListFromJSON,
  IndexSchemaFieldFromJSON,
  ReadCapacityFromJSON,
  ReadCapacityToJSON,
  ReadCapacityPatchToJSON,
  RestoreDeploymentRequestFromJSON,
  RestoreDeploymentRequestToJSON,
  RestoreJobListFromJSON,
} from '../pinecone-generated-ts-fetch/db_control';
import {
  MultiModalContentBlocksModelFromJSON,
  MultiModalContentBlocksModelToJSON,
  SnippetModelFromJSON,
  SnippetModelToJSON,
  StreamChatChunkModelFromJSON,
  StreamChatChunkModelToJSON,
  TypedReferenceModelFromJSON,
  TypedReferenceModelToJSON,
} from '../pinecone-generated-ts-fetch/assistant_data';
import {
  EmbeddingFromJSON,
  ModelInfoListFromJSON,
} from '../pinecone-generated-ts-fetch/inference';

import { X_PINECONE_API_VERSION as controlVersion } from '../pinecone-generated-ts-fetch/db_control/api_version';
import { X_PINECONE_API_VERSION as dataVersion } from '../pinecone-generated-ts-fetch/db_data/api_version';
import { X_PINECONE_API_VERSION as inferenceVersion } from '../pinecone-generated-ts-fetch/inference/api_version';
import { X_PINECONE_API_VERSION as assistantControlVersion } from '../pinecone-generated-ts-fetch/assistant_control/api_version';
import { X_PINECONE_API_VERSION as assistantDataVersion } from '../pinecone-generated-ts-fetch/assistant_data/api_version';
import { X_PINECONE_API_VERSION as assistantEvaluationVersion } from '../pinecone-generated-ts-fetch/assistant_evaluation/api_version';
import { X_PINECONE_API_VERSION as adminVersion } from '../pinecone-generated-ts-fetch/admin/api_version';
import { mapValues as mapDataValues } from '../pinecone-generated-ts-fetch/db_data/runtime';

// Regeneration must keep each module's request header aligned with the spec
// selected by the generation command, including Assistant and inference.
describe('generated API versions', () => {
  test.each([
    ['db_control', controlVersion],
    ['db_data', dataVersion],
    ['inference', inferenceVersion],
    ['assistant_control', assistantControlVersion],
    ['assistant_data', assistantDataVersion],
    ['assistant_evaluation', assistantEvaluationVersion],
    ['admin', adminVersion],
  ])('%s sends the generated spec version', (module, headerVersion) => {
    const specVersion = readFileSync(
      join(__dirname, '../pinecone-generated-ts-fetch', module, 'runtime.ts'),
      'utf8',
    ).match(/The version of the OpenAPI document: (\d{4}-\d{2})/)?.[1];
    expect(specVersion).toBeDefined();
    expect(headerVersion).toBe(specVersion);
  });
});

// Pins the post-generation fixups in `codegen/build-oas.sh`. Each fixup repairs
// a union the generator collapsed into a single concrete interface; the
// collapsed form still type-checks, so only an assertion on a round-tripped
// value fails when a fixup silently stops reapplying after a regen.
describe('codegen fixups survive regeneration', () => {
  test('updateDocuments setFields round-trips scalars and arrays', () => {
    const body = UpdateDocumentsRequestToJSON({
      filter: { category: 'product' },
      setFields: {
        title: 'hello',
        rank: 7,
        published: true,
        tags: ['a', 'b'],
        embedding: { indices: [1], values: [0.5] },
      },
    });

    expect(body.set_fields).toEqual({
      title: 'hello',
      rank: 7,
      published: true,
      tags: ['a', 'b'],
      embedding: { indices: [1], values: [0.5] },
    });
  });

  test('vector metadata round-trips scalars and arrays', () => {
    const body = VectorToJSON({
      id: 'v1',
      values: [0.1, 0.2],
      metadata: { title: 'hello', rank: 7, published: true, tags: ['a'] },
    });

    expect(body.metadata).toEqual({
      title: 'hello',
      rank: 7,
      published: true,
      tags: ['a'],
    });
  });

  test('a typed IndexSchemaField keeps its type-specific properties', () => {
    const field = IndexSchemaFieldFromJSON({
      type: 'dense_vector',
      dimension: 1536,
      metric: 'cosine',
    });

    expect(field).toMatchObject({
      type: 'dense_vector',
      dimension: 1536,
      metric: 'cosine',
    });
  });

  test('a sparse IndexSchemaField has no dimension key', () => {
    const field = IndexSchemaFieldFromJSON({ type: 'sparse_vector' });

    expect(Object.keys(field)).toEqual(['type']);
    expect('dimension' in field).toBe(false);
  });

  test('a managed IndexDeployment has no pod keys', () => {
    const deployment = IndexDeploymentFromJSON({
      deployment_type: 'managed',
      cloud: 'aws',
      region: 'us-east-1',
    });

    expect('podType' in deployment).toBe(false);
    expect('environment' in deployment).toBe(false);
    expect(deployment).toEqual({
      deploymentType: 'managed',
      cloud: 'aws',
      region: 'us-east-1',
    });
  });

  test('a dense Embedding has no sparse keys', () => {
    const embedding = EmbeddingFromJSON({
      vector_type: 'dense',
      values: [0.1, 0.2],
    });

    expect('sparseValues' in embedding).toBe(false);
    expect(embedding).toEqual({ vectorType: 'dense', values: [0.1, 0.2] });
  });

  test('an untyped legacy IndexSchemaField has no type key', () => {
    const field = IndexSchemaFieldFromJSON({ filterable: true });

    expect('type' in field).toBe(false);
    expect(field).toMatchObject({ filterable: true });
  });

  test('a search match without _clauses gains no key and keeps a document field named clauses', () => {
    const plain = DocumentSearchMatchFromJSON({ _id: 'a', _score: 0.5 });
    expect(Object.keys(plain).sort()).toEqual(['_id', '_score']);

    const wire = { _id: 'a', _score: 0.5, clauses: ['termination'] };
    expect(DocumentSearchMatchFromJSON(wire)).toStrictEqual(wire);
  });

  test('a search match keeps the wire name _clauses, including null entries', () => {
    const wire = {
      _id: 'a',
      _score: 0.03,
      _clauses: [{ rank: 1, score: 9.84 }, null],
      clauses: ['termination'],
    };
    const match = DocumentSearchMatchFromJSON(wire);
    expect(match).toStrictEqual(wire);
    expect(DocumentSearchMatchToJSON(match)).toStrictEqual(wire);
  });

  // Fails if codegen/strip-validation-only-composition.mjs stops applying:
  // `fullTextSearch` degrades to `object` and its keys pass through unconverted.
  test('every generated mapValues helper copies each key once', () => {
    const generatedRoot = join(__dirname, '../pinecone-generated-ts-fetch');
    const modules = readdirSync(generatedRoot, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name);
    expect(modules.length).toBeGreaterThan(0);
    for (const module of modules) {
      const source = readFileSync(
        join(generatedRoot, module, 'runtime.ts'),
        'utf8',
      );
      expect(source).toContain('Object.defineProperty(result, key, {');
      expect(source).not.toContain('{ ...acc, [key]: fn(data[key]) }');
      expect(source).not.toContain('result[key] = fn(data[key]);');
    }
  });

  test('mapValues keeps every key and the mapped value', () => {
    expect(mapDataValues({ docs: 1, images: 2 }, (value) => value + 1)).toEqual(
      {
        docs: 2,
        images: 3,
      },
    );
  });

  test('mapValues keeps a __proto__ key as an own property', () => {
    const data = JSON.parse('{"__proto__": 1, "docs": 2}');
    const mapped = mapDataValues(data, (value: number) => value + 1);
    expect(Object.prototype.hasOwnProperty.call(mapped, '__proto__')).toBe(
      true,
    );
    expect(Object.keys(mapped).sort()).toEqual(['__proto__', 'docs']);
    expect(Object.getOwnPropertyDescriptor(mapped, '__proto__')?.value).toBe(2);
    expect(mapped.docs).toBe(3);
  });

  test('describeIndexStats decoding keeps every namespace', () => {
    const decoded = IndexDescriptionFromJSON({
      namespaces: {
        docs: { vectorCount: 3 },
        images: { vectorCount: 5 },
      },
      dimension: 8,
      total_vector_count: 8,
    });
    expect(decoded.namespaces).toEqual({
      docs: { vectorCount: 3 },
      images: { vectorCount: 5 },
    });
  });

  test('a string field serializes its full-text search settings', () => {
    const body = CreateIndexSchemaFieldToJSON({
      type: 'string',
      fullTextSearch: {
        stemming: true,
        stopWords: true,
        ngram: { minGram: 2, maxGram: 3 },
      },
    });

    expect(body.full_text_search).toEqual({
      stemming: true,
      stop_words: true,
      ngram: { min_gram: 2, max_gram: 3 },
    });
  });
});

// Pins codegen/open-generated-models.mjs: unknown union variants decode to
// their wire form instead of throwing, and list arrays that older servers or
// API-version pins omit decode to [].
describe('generated decoders accept unknown variants and absent arrays', () => {
  const generatedRoot = join(__dirname, '../pinecone-generated-ts-fetch');

  const runFixup = (fixture: string): [string, string] => {
    const script = `
      import { openGeneratedModel } from './codegen/open-generated-models.mjs';
      const input = JSON.parse(process.argv[1]);
      const once = openGeneratedModel(input);
      process.stdout.write(JSON.stringify([once, openGeneratedModel(once)]));
    `;
    const result = spawnSync(
      process.execPath,
      ['--input-type=module', '-e', script, JSON.stringify(fixture)],
      { cwd: join(__dirname, '../..'), encoding: 'utf8' },
    );
    expect(result.stderr).toBe('');
    return JSON.parse(result.stdout) as [string, string];
  };

  const allGeneratedFiles = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
      entry.isDirectory()
        ? allGeneratedFiles(join(dir, entry.name))
        : entry.name.endsWith('.ts')
          ? [join(dir, entry.name)]
          : [],
    );

  test('no generated decoder throws on an unknown variant', () => {
    const throwing = allGeneratedFiles(generatedRoot).filter((file) =>
      readFileSync(file, 'utf8').includes('No variant of'),
    );
    expect(throwing).toEqual([]);
  });

  test.each([
    [
      'SnippetModel',
      SnippetModelFromJSON,
      SnippetModelToJSON,
      { type: 'video', frame_ms: 120, reference: { type: 'mp4' } },
    ],
    [
      'TypedReferenceModel',
      TypedReferenceModelFromJSON,
      TypedReferenceModelToJSON,
      { type: 'web', url: 'https://example.com' },
    ],
    [
      'StreamChatChunkModel',
      StreamChatChunkModelFromJSON,
      StreamChatChunkModelToJSON,
      { type: 'tool_call', id: 'c1', tool_name: 'search' },
    ],
    [
      'MultiModalContentBlocksModel',
      MultiModalContentBlocksModelFromJSON,
      MultiModalContentBlocksModelToJSON,
      { type: 'audio', duration_ms: 10 },
    ],
    [
      'ReadCapacity',
      ReadCapacityFromJSON,
      ReadCapacityToJSON,
      { mode: 'Burst', burst: { max: 4 } },
    ],
    [
      'DocumentScoringMethod',
      DocumentScoringMethodFromJSON,
      DocumentScoringMethodToJSON,
      { type: 'hybrid', fields: ['a'] },
    ],
  ] as Array<
    [string, (json: unknown) => unknown, (v: never) => unknown, object]
  >)(
    '%s round-trips an unknown variant unchanged',
    (_, fromJSON, toJSON, wire) => {
      const decoded = fromJSON(wire);
      expect(decoded).toEqual(wire);
      expect(toJSON(decoded as never)).toEqual(wire);
    },
  );

  test.each([
    ['IndexList', IndexListFromJSON, { indexes: [] }, 'incompatibleIndexes'],
    [
      'CollectionList',
      CollectionListFromJSON,
      { collections: [] },
      'incompatibleCollections',
    ],
    ['BackupList', BackupListFromJSON, { data: [] }, 'incompatibleData'],
    [
      'BackupScheduleList',
      BackupScheduleListFromJSON,
      { data: [] },
      'incompatibleData',
    ],
    [
      'BackupScheduleHistoryList',
      BackupScheduleHistoryListFromJSON,
      { data: [] },
      'incompatibleData',
    ],
    [
      'RestoreJobList',
      RestoreJobListFromJSON,
      { data: [] },
      'incompatibleData',
    ],
    [
      'ConversionJobList',
      ConversionJobListFromJSON,
      { data: [] },
      'incompatibleData',
    ],
    ['ModelInfoList', ModelInfoListFromJSON, {}, 'models'],
  ] as Array<[string, (json: unknown) => object, object, string]>)(
    '%s decodes an absent %s list as []',
    (_, fromJSON, wire, field) => {
      expect((fromJSON(wire) as Record<string, unknown>)[field]).toEqual([]);
    },
  );

  test.each([
    ['BackupList', BackupListFromJSON, 'incompatible_backups', 'backup_id'],
    [
      'RestoreJobList',
      RestoreJobListFromJSON,
      'incompatible_restore_jobs',
      'restore_job_id',
    ],
  ] as Array<[string, (json: unknown) => object, string, string]>)(
    '%s reads the legacy %s key when incompatible_data is absent',
    (_, fromJSON, legacyKey, idKey) => {
      const entry = (id: string) => ({
        [idKey]: id,
        minimum_api_version: '2027-01',
        message: 'm',
      });
      const ids = (wire: object) =>
        (
          (fromJSON({ data: [], ...wire }) as Record<string, unknown>)
            .incompatibleData as Array<Record<string, unknown>>
        ).map((e) => Object.values(e)[0]);
      expect(ids({ [legacyKey]: [entry('legacy')] })).toEqual(['legacy']);
      expect(
        ids({ incompatible_data: null, [legacyKey]: [entry('legacy')] }),
      ).toEqual(['legacy']);
      expect(
        ids({
          incompatible_data: [entry('current')],
          [legacyKey]: [entry('legacy')],
        }),
      ).toEqual(['current']);
      expect(ids({ incompatible_data: [], [legacyKey]: [entry('x')] })).toEqual(
        [],
      );
    },
  );

  test('BackupScheduleHistoryList ignores a key it never had', () => {
    const decoded = BackupScheduleHistoryListFromJSON({
      data: [],
      incompatible_backups: [{ backup_id: 'b', message: 'm' }],
    } as never);
    expect(decoded.incompatibleData).toEqual([]);
  });

  test.each([
    [
      'IndexDeploymentRequest',
      IndexDeploymentRequestFromJSON,
      IndexDeploymentRequestToJSON,
    ],
    [
      'RestoreDeploymentRequest',
      RestoreDeploymentRequestFromJSON,
      RestoreDeploymentRequestToJSON,
    ],
  ] as Array<[string, (json: unknown) => unknown, (v: never) => unknown]>)(
    '%s maps an unknown deployment type between its property and wire names',
    (_, fromJSON, toJSON) => {
      const wire = { deployment_type: 'edge', site: 'x' };
      const decoded = fromJSON(wire);
      expect(decoded).toEqual({ ...wire, deploymentType: 'edge' });
      expect(toJSON(decoded as never)).toEqual(wire);
      expect(toJSON({ deploymentType: 'flex', zone: 'z1' } as never)).toEqual({
        deployment_type: 'flex',
        zone: 'z1',
      });
      expect(toJSON({ zone: 'z1' } as never)).toEqual({ zone: 'z1' });
    },
  );

  test.each([
    [
      'CreateIndexSchemaField',
      CreateIndexSchemaFieldToJSON,
      { type: 'geo_point', precision: 6 },
    ],
    ['ReadCapacityPatch', ReadCapacityPatchToJSON, { mode: 'Burst' }],
  ] as Array<[string, (v: never) => unknown, object]>)(
    '%s sends a caller value it does not list as written',
    (_, toJSON, value) => {
      expect(toJSON(value as never)).toEqual(value);
    },
  );

  test('a discriminator with a different wire name is renamed, idempotently', () => {
    const fixture = [
      "    switch (json['deployment_type']) {",
      '        default:',
      "            throw new Error(`No variant of Foo exists with 'deploymentType=${json['deploymentType']}'`);",
      "    switch (value['deploymentType']) {",
      '        default:',
      '            return value;',
    ].join('\n');
    const [once, twice] = runFixup(fixture);
    expect(twice).toBe(once);
    expect(once).toContain(
      "            return { ...json, deploymentType: json['deployment_type'] };",
    );
    expect(once).toContain(
      'const { deploymentType: discriminator, ...rest } = value as any; return discriminator === undefined ? rest : { ...rest, deployment_type: discriminator };',
    );
  });

  test('the rewrite is idempotent and leaves other arrays strict', () => {
    const fixture = [
      '        default:',
      "            throw new Error(`No variant of Foo exists with 'kindName=${json['kindName']}'`);",
      '        default:',
      "            throw new Error(`No variant of Foo exists with 'kindName=${value['kindName']}'`);",
      "        'incompatibleThings': ((json['incompatible_things'] as Array<any>).map(ThingFromJSON)),",
      "        'matches': ((json['matches'] as Array<any>).map(MatchFromJSON)),",
    ].join('\n');
    const [once, twice] = runFixup(fixture);
    expect(twice).toBe(once);
    expect(once).not.toContain('No variant');
    expect(once).toContain('            return json;');
    expect(once).toContain('            return value;');
    expect(once).toContain(
      "(((json['incompatible_things'] ?? []) as Array<any>).map(ThingFromJSON))",
    );
    expect(once).toContain(
      "((json['matches'] as Array<any>).map(MatchFromJSON))",
    );
  });
});
