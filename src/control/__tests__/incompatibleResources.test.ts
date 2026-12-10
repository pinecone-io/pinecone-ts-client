import { inspect } from 'node:util';
import {
  incompatibleWarningMessage,
  resetIncompatibleResourceWarnings,
  SUPPRESS_INCOMPATIBLE_WARNING_ENV,
  withIncompatibleResources,
  type IncompatibleListSpec,
} from '../incompatibleResources';

const indexSpec: IncompatibleListSpec = {
  label: 'IndexList',
  kind: 'indexes',
  itemsField: 'indexes',
  incompatibleField: 'incompatibleIndexes',
  idField: 'name',
};

const backupSpec: IncompatibleListSpec = {
  label: 'BackupList',
  kind: 'backups',
  itemsField: 'data',
  incompatibleField: 'incompatibleData',
  idField: 'backupId',
};

const entry = (name: string, extra: Record<string, unknown> = {}) => ({
  name,
  minimumApiVersion: '2027-01',
  previewApiVersion: null,
  message: `${name} needs a newer API version`,
  ...extra,
});

type AnyList = Record<string, unknown>;

const indexList = (incompatible: unknown, indexes: unknown[] = []) =>
  withIncompatibleResources<AnyList>(
    { indexes, incompatibleIndexes: incompatible },
    indexSpec,
  );

describe('withIncompatibleResources', () => {
  let warn: jest.SpyInstance;
  const savedEnv = process.env[SUPPRESS_INCOMPATIBLE_WARNING_ENV];

  beforeEach(() => {
    resetIncompatibleResourceWarnings();
    delete process.env[SUPPRESS_INCOMPATIBLE_WARNING_ENV];
    warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    warn.mockRestore();
    if (savedEnv === undefined) {
      delete process.env[SUPPRESS_INCOMPATIBLE_WARNING_ENV];
    } else {
      process.env[SUPPRESS_INCOMPATIBLE_WARNING_ENV] = savedEnv;
    }
  });

  describe('the incompatible field', () => {
    test.each([
      ['absent', undefined],
      ['null', null],
      ['not an array', { name: 'x' }],
    ])('is an empty array when %s', (_, value) => {
      const list = withIncompatibleResources<AnyList>(
        value === undefined
          ? { indexes: [] }
          : { indexes: [], incompatibleIndexes: value },
        indexSpec,
      );
      expect(list.incompatibleIndexes).toEqual([]);
      expect(warn).not.toHaveBeenCalled();
    });

    test('keeps each entry and tolerates unknown extra fields', () => {
      const list = indexList([
        entry('a', { replacementApiVersion: '2027-04' }),
      ]);
      expect(list.incompatibleIndexes).toEqual([
        entry('a', { replacementApiVersion: '2027-04' }),
      ]);
    });

    test('fills missing optional fields with null and a missing message with ""', () => {
      const list = indexList([{ name: 'bare' }]);
      expect(list.incompatibleIndexes).toEqual([
        {
          name: 'bare',
          minimumApiVersion: null,
          previewApiVersion: null,
          message: '',
        },
      ]);
    });

    test('tolerates malformed entries', () => {
      const list = indexList([null, 'text', 7, { name: 42 }]);
      expect(
        (list.incompatibleIndexes as Array<{ name: string }>).map(
          (e) => e.name,
        ),
      ).toEqual(['', '', '', '42']);
    });

    test('does not touch the representable resources', () => {
      const indexes = [{ name: 'ok' }];
      const list = indexList([entry('a')], indexes);
      expect(list.indexes).toBe(indexes);
    });

    test('adds no enumerable properties', () => {
      const list = indexList([entry('a')]);
      expect(Object.keys(list)).toEqual(['indexes', 'incompatibleIndexes']);
      expect(JSON.parse(JSON.stringify(list))).toEqual({
        indexes: [],
        incompatibleIndexes: [entry('a')],
      });
    });
  });

  describe('the warning', () => {
    test('is not raised when nothing is incompatible', () => {
      indexList([]);
      expect(warn).not.toHaveBeenCalled();
    });

    test('is raised once per resource kind per process', () => {
      indexList([entry('a')]);
      indexList([entry('b'), entry('c')]);
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn).toHaveBeenCalledWith(
        incompatibleWarningMessage('indexes', 'incompatibleIndexes'),
      );
    });

    test('is raised separately for each resource kind', () => {
      indexList([entry('a')]);
      withIncompatibleResources<AnyList>(
        { data: [], incompatibleData: [entry('b')] },
        backupSpec,
      );
      expect(warn).toHaveBeenCalledTimes(2);
      expect(warn.mock.calls[1][0]).toBe(
        incompatibleWarningMessage('backups', 'incompatibleData'),
      );
    });

    test.each([
      ['indexes', 'their names are in'],
      ['collections', 'their names are in'],
      ['backups', 'their backup IDs are in'],
      ['restore jobs', 'their restore job IDs are in'],
      ['backup schedules', 'their schedule IDs are in'],
    ] as const)('says what identifies %s', (kind, phrase) => {
      expect(incompatibleWarningMessage(kind, 'f')).toContain(phrase);
    });

    test('names the resource, the field, upgrading, and how to silence it', () => {
      const message = incompatibleWarningMessage(
        'indexes',
        'incompatibleIndexes',
      );
      expect(message).toContain('indexes');
      expect(message).toContain('not included in list results');
      expect(message).toContain('`incompatibleIndexes`');
      expect(message).toContain('Upgrade @pinecone-database/pinecone');
      expect(message).toContain(`${SUPPRESS_INCOMPATIBLE_WARNING_ENV}=1`);
      expect(message).not.toMatch(/\d+ incompatible/);
    });

    test('is silenced by the environment variable', () => {
      process.env[SUPPRESS_INCOMPATIBLE_WARNING_ENV] = '1';
      const list = indexList([entry('a')]);
      expect(warn).not.toHaveBeenCalled();
      expect(list.incompatibleIndexes).toHaveLength(1);
    });

    test('is raised once the variable is unset after a suppressed list', () => {
      process.env[SUPPRESS_INCOMPATIBLE_WARNING_ENV] = '1';
      indexList([entry('a')]);
      delete process.env[SUPPRESS_INCOMPATIBLE_WARNING_ENV];
      indexList([entry('b')]);
      expect(warn).toHaveBeenCalledTimes(1);
    });
  });

  describe('printed forms', () => {
    const forms = (list: object) => [
      String(list),
      `${list}`,
      list.toString(),
      inspect(list),
      inspect(list, { depth: 0 }),
      inspect(list, { colors: true }),
      inspect({ nested: list }),
    ];

    test('show no incompatible summary when there are none', () => {
      const list = indexList([], [{ name: 'ok' }]);
      expect(String(list)).toBe('IndexList(1 indexes)');
      expect(inspect(list)).toMatch(/^IndexList\(1 indexes\) \{/);
      expect(inspect(list)).toContain("name: 'ok'");
    });

    test('show the count and the name of one', () => {
      const list = indexList([entry('legacy-idx')]);
      expect(String(list)).toBe(
        'IndexList(0 indexes, +1 incompatible: "legacy-idx")',
      );
      expect(inspect(list)).toContain('+1 incompatible: "legacy-idx"');
      expect(inspect(list)).toContain('incompatibleIndexes');
    });

    test('show the count of many and truncate the names', () => {
      const names = Array.from({ length: 12 }, (_, i) => `idx-${i}`);
      const list = indexList(names.map((n) => entry(n)));
      const text = String(list);
      expect(text).toContain('+12 incompatible: "idx-0"');
      expect(text).toContain('"idx-9", …2 more');
      expect(text).not.toContain('idx-10');
    });

    test.each([
      ['an absent field', undefined],
      ['malformed entries', [null, 3, { message: 'x' }]],
      ['a long name', [entry('x'.repeat(5000))]],
      [
        'non-ASCII names',
        [entry('índice-日本-🦀'), entry('quote"and\nnewline')],
      ],
      ['missing optional fields', [{ name: 'bare' }]],
    ])('never throw with %s', (_, value) => {
      const list = withIncompatibleResources<AnyList>(
        value === undefined
          ? { indexes: [] }
          : { indexes: [], incompatibleIndexes: value },
        indexSpec,
      );
      for (const text of forms(list)) {
        expect(typeof text).toBe('string');
      }
    });

    test('keep working after the caller replaces the field', () => {
      const list = indexList([entry('a')]);
      list.incompatibleIndexes = 'garbage';
      expect(String(list)).toBe('IndexList(0 indexes)');
      list.incompatibleIndexes = [entry('b')];
      expect(String(list)).toContain('"b"');
      delete list.indexes;
      expect(String(list)).toBe('IndexList(0 indexes, +1 incompatible: "b")');
    });

    test('quote names so control characters cannot forge output', () => {
      const list = indexList([entry('a\nIndexList(0 indexes)')]);
      expect(String(list)).not.toContain('\n');
    });
  });
  describe('entries identified by ID', () => {
    test('keep their ID field, gain no name, and print the ID', () => {
      const list = withIncompatibleResources<AnyList>(
        {
          data: [{ backupId: 'ok' }],
          incompatibleData: [
            {
              backupId: 'bk-1',
              minimumApiVersion: null,
              previewApiVersion: '2027-01-alpha',
              message: 'm',
            },
          ],
        },
        backupSpec,
      );
      expect(list.incompatibleData).toEqual([
        {
          backupId: 'bk-1',
          minimumApiVersion: null,
          previewApiVersion: '2027-01-alpha',
          message: 'm',
        },
      ]);
      expect(String(list)).toBe(
        'BackupList(1 backups, +1 incompatible: "bk-1")',
      );
    });
  });
});
