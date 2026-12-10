import { PineconeArgumentError } from '../../errors';
import type {
  DocumentOperationsApi,
  VectorOperationsApi,
} from '../../pinecone-generated-ts-fetch/db_data';
import {
  assertFiniteValues,
  assertJsonFields,
  assertJsonFilter,
} from '../jsonValues';
import { deleteDocuments } from '../documents/deleteDocuments';
import { fetchDocuments } from '../documents/fetchDocuments';
import { updateDocuments } from '../documents/updateDocuments';
import { upsertDocuments } from '../documents/upsertDocuments';
import { searchDocuments } from '../documents/searchDocuments';
import { batchUpsertDocuments } from '../documents/batchUpsertDocuments';
import { deleteMany } from '../vectors/deleteMany';
import { QueryCommand } from '../vectors/query';
import { UpdateCommand } from '../vectors/update';
import { UpsertCommand } from '../vectors/upsert';
import { FetchByMetadataCommand } from '../vectors/fetchByMetadata';
import { SearchRecordsCommand } from '../vectors/searchRecords';
import type { VectorOperationsProvider } from '../vectors/vectorOperationsProvider';

const widening = { $and: [{ d: { $eq: undefined } }, { n: { $gte: 4 } }] };

describe('assertJsonFilter', () => {
  test('accepts JSON-safe filters, including Dates and null', () => {
    expect(() =>
      assertJsonFilter(
        {
          $and: [
            { genre: { $in: ['a', 'b'] } },
            { year: { $gte: 2020 } },
            { done: true },
            { at: new Date(0) },
            { missing: null },
          ],
        },
        'filter',
        'm',
      ),
    ).not.toThrow();
    expect(() => assertJsonFilter(undefined, 'filter', 'm')).not.toThrow();
  });

  test.each([
    ['nested undefined operand', widening, 'filter.$and[0].d.$eq', 'undefined'],
    ['top-level undefined', { d: undefined }, 'filter.d', 'undefined'],
    ['NaN', { n: { $gt: NaN } }, 'filter.n.$gt', 'NaN'],
    ['Infinity', { n: { $lt: Infinity } }, 'filter.n.$lt', 'Infinity'],
    ['function', { f: () => 1 }, 'filter.f', 'a function'],
    ['Symbol', { s: Symbol('x') }, 'filter.s', 'a Symbol'],
    ['BigInt', { b: BigInt(1) }, 'filter.b', 'a BigInt'],
    ['Set', { t: { $in: new Set(['a']) } }, 'filter.t.$in', 'a Set'],
    ['Map', { m: new Map() }, 'filter.m', 'a Map'],
    [
      'undefined array entry',
      { t: { $in: ['a', undefined] } },
      'filter.t.$in[1]',
      'undefined',
    ],
    ['array hole', { t: { $in: [, 'a'] } }, 'filter.t.$in[0]', 'undefined'], // eslint-disable-line no-sparse-arrays
    ['non-identifier key', { 'a b': undefined }, 'filter["a b"]', 'undefined'],
  ])('refuses %s and names its path', (_, filter, path, what) => {
    expect(() => assertJsonFilter(filter, 'filter', 'deleteDocuments')).toThrow(
      new PineconeArgumentError(
        `\`${path}\` is ${what} in deleteDocuments, which cannot be sent as JSON. Remove the condition or give it a string, number, boolean, or array value.`,
      ),
    );
  });
});

describe('assertJsonFields', () => {
  test.each([
    [[{ _id: 'a', at: new Date(0) }], 'documents[0].at'],
    [
      [{ _id: 'a', meta: { seen: [new Date(0)] } }],
      'documents[0].meta.seen[0]',
    ],
  ])('refuses a Date at %s', (documents, path) => {
    expect(() =>
      assertJsonFields(documents, 'documents', 'upsertDocuments'),
    ).toThrow(
      new PineconeArgumentError(
        `\`${path}\` is a Date in upsertDocuments, which would be stored as an ISO string. Convert it yourself, for example with \`toISOString()\` or \`getTime()\`.`,
      ),
    );
  });

  test('allows an undefined property, which is the same as leaving it out', () => {
    expect(() =>
      assertJsonFields([{ _id: 'a', title: undefined }], 'documents', 'm'),
    ).not.toThrow();
  });

  test.each([
    [[{ _id: 'a', score: NaN }], 'documents[0].score'],
    [[{ _id: 'a', score: -Infinity }], 'documents[0].score'],
    [[{ _id: 'a', tags: ['x', undefined] }], 'documents[0].tags[1]'],
    [[{ _id: 'a', tags: new Set(['x']) }], 'documents[0].tags'],
    [[{ _id: 'a', nested: { f: () => 1 } }], 'documents[0].nested.f'],
  ])('refuses %j at %s', (documents, path) => {
    expect(() => assertJsonFields(documents, 'documents', 'm')).toThrow(
      `\`${path}\``,
    );
  });
});

describe('circular values', () => {
  const cycle = (extra: Record<string, unknown> = {}) => {
    const o: Record<string, unknown> = { ...extra };
    o.self = o;
    return o;
  };

  test('are refused, naming where the cycle closes', () => {
    expect(() => assertJsonFilter(cycle(), 'filter', 'query')).toThrow(
      new PineconeArgumentError(
        '`filter.self` is a circular reference in query, which cannot be sent as JSON. Remove the condition or give it a string, number, boolean, or array value.',
      ),
    );
    expect(() =>
      assertJsonFields([cycle({ _id: 'a' })], 'documents', 'm'),
    ).toThrow('`documents[0].self` is a circular reference');
  });

  test('allow one object shared by two siblings', () => {
    const shared = { $eq: 'x' };
    expect(() =>
      assertJsonFilter({ $or: [{ a: shared }, { b: shared }] }, 'filter', 'm'),
    ).not.toThrow();
    const tags = ['a', 'b'];
    expect(() =>
      assertJsonFields(
        [
          { _id: '1', tags },
          { _id: '2', tags },
        ],
        'documents',
        'm',
      ),
    ).not.toThrow();
  });
});

describe('objects that JSON.stringify sends without their contents', () => {
  class CustomError extends Error {}
  test.each([
    ['RegExp', /x/, 'a RegExp'],
    ['Error', new Error('e'), 'a Error'],
    ['Error subclass', new CustomError('e'), 'a CustomError'],
    ['ArrayBuffer', new ArrayBuffer(4), 'a ArrayBuffer'],
    ['Uint8Array', new Uint8Array([1]), 'a Uint8Array'],
    ['DataView', new DataView(new ArrayBuffer(4)), 'a DataView'],
    ['Promise', Promise.resolve(1), 'a Promise'],
    ['WeakMap', new WeakMap(), 'a WeakMap'],
    ['WeakSet', new WeakSet(), 'a WeakSet'],
  ])('refuses a %s in a filter', (_, value, what) => {
    expect(() =>
      assertJsonFilter({ a: { $eq: value } }, 'filter', 'm'),
    ).toThrow(
      `\`filter.a.$eq\` is ${what} in m, which cannot be sent as JSON.`,
    );
  });

  test('refuses a RegExp in document fields', () => {
    expect(() =>
      assertJsonFields([{ _id: 'a', pattern: /x/ }], 'documents', 'm'),
    ).toThrow('`documents[0].pattern` is a RegExp');
  });

  test('allows plain objects, null-prototype objects, arrays, and toJSON values', () => {
    const bare = Object.assign(Object.create(null), { a: 1 });
    const custom = { toJSON: () => 'custom' };
    expect(() =>
      assertJsonFilter(
        {
          $and: [
            { a: bare },
            { b: [1, 2] },
            { c: new Date(0) },
            { e: new URL('https://example.com') },
            { d: custom },
          ],
        },
        'filter',
        'm',
      ),
    ).not.toThrow();
    expect(() =>
      assertJsonFields([{ _id: 'a', bare, custom }], 'documents', 'm'),
    ).not.toThrow();
  });
});

describe('class instances', () => {
  class Point {
    constructor(
      public x: number,
      public y: number,
    ) {}
  }
  class Doc {
    constructor(
      public _id: string,
      public loc: Point,
    ) {}
  }

  test('accepts a class-instance operand in a filter, sent like a plain object', () => {
    const filter = { loc: { $eq: new Point(1, 2) } };
    expect(() => assertJsonFilter(filter, 'filter', 'm')).not.toThrow();
    expect(JSON.stringify(filter)).toBe(
      JSON.stringify({ loc: { $eq: { x: 1, y: 2 } } }),
    );
  });

  test('accepts a class-instance field in documents, sent like a plain object', () => {
    const documents = [{ _id: 'a', loc: new Point(1, 2) }];
    expect(() => assertJsonFields(documents, 'documents', 'm')).not.toThrow();
    expect(JSON.stringify(documents)).toBe(
      JSON.stringify([{ _id: 'a', loc: { x: 1, y: 2 } }]),
    );
  });

  test('accepts a document that is itself a class instance', () => {
    const documents = [new Doc('a', new Point(1, 2))];
    expect(() => assertJsonFields(documents, 'documents', 'm')).not.toThrow();
    expect(JSON.stringify(documents)).toBe(
      JSON.stringify([{ _id: 'a', loc: { x: 1, y: 2 } }]),
    );
  });

  test('still refuses a non-finite number inside a class instance', () => {
    expect(() =>
      assertJsonFields([new Doc('a', new Point(NaN, 2))], 'documents', 'm'),
    ).toThrow('`documents[0].loc.x` is NaN');
  });
});

describe('assertFiniteValues', () => {
  test('accepts finite values and refuses NaN and Infinity', () => {
    expect(() => assertFiniteValues([0, -1.5, 3], 'values', 'm')).not.toThrow();
    expect(() => assertFiniteValues([1, NaN], 'values', 'upsert')).toThrow(
      new PineconeArgumentError(
        '`values[1]` is NaN in upsert; vector values must be finite numbers.',
      ),
    );
    expect(() => assertFiniteValues([Infinity], 'values', 'm')).toThrow(
      PineconeArgumentError,
    );
  });

  test('refuses undefined entries and holes, which are sent as null', () => {
    expect(() =>
      assertFiniteValues(
        [1, undefined] as unknown as number[],
        'values',
        'upsert',
      ),
    ).toThrow(
      new PineconeArgumentError(
        '`values[1]` is undefined in upsert; vector values must be finite numbers.',
      ),
    );
    const holey = new Array<number>(3);
    holey[0] = 1;
    holey[2] = 3;
    expect(() => assertFiniteValues(holey, 'values', 'query')).toThrow(
      new PineconeArgumentError(
        '`values[1]` is undefined in query; vector values must be finite numbers.',
      ),
    );
  });
});

describe('document operations refuse non-JSON values before sending', () => {
  const sent = jest.fn().mockResolvedValue({});
  const api = {
    deleteDocuments: sent,
    fetchDocuments: sent,
    updateDocuments: sent,
    upsertDocuments: sent,
    searchDocuments: sent,
  } as unknown as DocumentOperationsApi;

  beforeEach(() => sent.mockClear());

  test.each([
    ['deleteDocuments', () => deleteDocuments(api, 'ns', { filter: widening })],
    ['fetchDocuments', () => fetchDocuments(api, 'ns', { filter: widening })],
    [
      'updateDocuments filter',
      () =>
        updateDocuments(api, 'ns', {
          filter: widening,
          setFields: { status: 'x' },
        }),
    ],
    [
      'updateDocuments setFields',
      () =>
        updateDocuments(api, 'ns', {
          filter: { n: 1 },
          setFields: { score: NaN },
        }),
    ],
    [
      'upsertDocuments Date',
      () =>
        upsertDocuments(api, 'ns', {
          documents: [{ _id: 'a', at: new Date(0) }],
        }),
    ],
    [
      'updateDocuments setFields Date',
      () =>
        updateDocuments(api, 'ns', {
          filter: { n: 1 },
          setFields: { at: new Date(0) },
        }),
    ],
    [
      'updateDocuments documents',
      () =>
        updateDocuments(api, 'ns', {
          documents: [{ _id: 'a', score: Infinity }],
        }),
    ],
    [
      'upsertDocuments',
      () =>
        upsertDocuments(api, 'ns', { documents: [{ _id: 'a', score: NaN }] }),
    ],
    [
      'searchDocuments filter',
      () =>
        searchDocuments(api, 'ns', {
          scoreBy: [{ type: 'text', field: 't', query: 'q' }],
          topK: 1,
          filter: widening,
        }),
    ],
    [
      'searchDocuments dense values',
      () =>
        searchDocuments(api, 'ns', {
          scoreBy: [{ type: 'dense_vector', field: 'v', values: [1, NaN] }],
          topK: 1,
        }),
    ],
    [
      'batchUpsertDocuments',
      () =>
        batchUpsertDocuments(api, 'ns', {
          documents: [{ _id: 'a' }, { _id: 'b', score: NaN }],
          batchSize: 1,
        }),
    ],
  ])('%s', async (_, call) => {
    await expect(call()).rejects.toThrow(PineconeArgumentError);
    expect(sent).not.toHaveBeenCalled();
  });
});

describe('vector operations refuse non-JSON values before sending', () => {
  const sent = jest.fn().mockResolvedValue({});
  const api = {
    deleteVectors: sent,
    queryVectors: sent,
    updateVector: sent,
    upsertVectors: sent,
    fetchVectorsByMetadata: sent,
    searchRecordsNamespace: sent,
  } as unknown as VectorOperationsApi;
  const provider = {
    provide: async () => api,
  } as unknown as VectorOperationsProvider;

  beforeEach(() => sent.mockClear());

  test.each([
    ['deleteMany', () => deleteMany(provider, 'ns')({ filter: widening })],
    [
      'query filter',
      () =>
        new QueryCommand(provider, 'ns').run({
          id: 'a',
          topK: 1,
          filter: widening,
        }),
    ],
    [
      'query vector',
      () => new QueryCommand(provider, 'ns').run({ vector: [NaN], topK: 1 }),
    ],
    [
      'update filter',
      () =>
        new UpdateCommand(provider, 'ns').run({
          filter: widening,
          metadata: { x: 1 },
        }),
    ],
    [
      'update values',
      () =>
        new UpdateCommand(provider, 'ns').run({ id: 'a', values: [Infinity] }),
    ],
    [
      'upsert values',
      () =>
        new UpsertCommand(provider, 'ns').run({
          records: [{ id: 'a', values: [NaN, 1, 2] }],
        }),
    ],
    [
      'upsert sparse values',
      () =>
        new UpsertCommand(provider, 'ns').run({
          records: [{ id: 'a', sparseValues: { indices: [0], values: [NaN] } }],
        }),
    ],
    [
      'fetchByMetadata',
      () =>
        new FetchByMetadataCommand(provider, 'ns').run({ filter: widening }),
    ],
    [
      'searchRecords',
      () =>
        new SearchRecordsCommand(provider, 'ns').run({
          query: { topK: 1, inputs: { text: 'q' }, filter: widening },
        }),
    ],
    [
      'searchRecords vector values',
      () =>
        new SearchRecordsCommand(provider, 'ns').run({
          query: { topK: 1, vector: { values: [0.1, NaN] } },
        }),
    ],
    [
      'searchRecords sparse vector values',
      () =>
        new SearchRecordsCommand(provider, 'ns').run({
          query: {
            topK: 1,
            vector: { sparseIndices: [0], sparseValues: [Infinity] },
          },
        }),
    ],
  ])('%s', async (_, call) => {
    await expect(call()).rejects.toThrow(PineconeArgumentError);
    expect(sent).not.toHaveBeenCalled();
  });
});
