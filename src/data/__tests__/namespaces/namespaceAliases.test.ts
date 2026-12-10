import {
  NamespaceAliasOperationsApi,
  X_PINECONE_API_VERSION,
} from '../../../pinecone-generated-ts-fetch/db_data';
import { NamespaceOperationsProvider } from '../../namespaces/namespacesOperationsProvider';
import { createNamespaceAlias } from '../../namespaces/createNamespaceAlias';
import { describeNamespaceAlias } from '../../namespaces/describeNamespaceAlias';
import { updateNamespaceAlias } from '../../namespaces/updateNamespaceAlias';
import { deleteNamespaceAlias } from '../../namespaces/deleteNamespaceAlias';
import { listNamespaceAliases } from '../../namespaces/listNamespaceAliases';
import {
  PineconeArgumentError,
  PineconeConnectionError,
  PineconeResponseParsingError,
} from '../../../errors';

const wireDescription = {
  name: 'products',
  target_namespace: 'products-2026-10',
  created_at: '2026-10-01T00:00:00Z',
  updated_at: '2026-10-01T00:00:00Z',
};
const description = {
  name: 'products',
  targetNamespace: 'products-2026-10',
  createdAt: new Date('2026-10-01T00:00:00Z'),
  updatedAt: new Date('2026-10-01T00:00:00Z'),
};

// The operations read the raw JSON so they can reject missing fields that the
// generated decoders would otherwise turn into defaults.
const apiResponse = (body: unknown) =>
  jest.fn().mockImplementation(async () => ({
    raw: new Response(JSON.stringify(body)),
  }));

const setup = (response: unknown = wireDescription) => {
  const api = {
    createNamespaceAliasRaw: apiResponse(response),
    describeNamespaceAliasRaw: apiResponse(response),
    repointNamespaceAliasRaw: apiResponse(response),
    deleteNamespaceAlias: jest.fn().mockResolvedValue({}),
    listNamespaceAliasesRaw: apiResponse(response),
  };
  const provideAliases = jest.fn(
    async () => api as unknown as NamespaceAliasOperationsApi,
  );
  const provider = { provideAliases } as unknown as NamespaceOperationsProvider;
  return { api, provider, provideAliases };
};

describe('namespace alias operations', () => {
  test('createNamespaceAlias sends name and targetNamespace', async () => {
    const { api, provider } = setup();
    await expect(
      createNamespaceAlias(provider)({
        name: 'products',
        targetNamespace: 'products-2026-10',
      }),
    ).resolves.toEqual(description);
    expect(api.createNamespaceAliasRaw).toHaveBeenCalledWith({
      createNamespaceAliasRequest: {
        name: 'products',
        targetNamespace: 'products-2026-10',
      },
      xPineconeApiVersion: X_PINECONE_API_VERSION,
    });
  });

  test('createNamespaceAlias drops unknown option keys from the body', async () => {
    const { api, provider } = setup();
    await createNamespaceAlias(provider)({
      name: 'products',
      targetNamespace: '__default__',
      extra: true,
    } as never);
    expect(
      api.createNamespaceAliasRaw.mock.calls[0][0].createNamespaceAliasRequest,
    ).toEqual({ name: 'products', targetNamespace: '__default__' });
  });

  test('describeNamespaceAlias passes the alias name', async () => {
    const { api, provider } = setup();
    await describeNamespaceAlias(provider)('products');
    expect(api.describeNamespaceAliasRaw).toHaveBeenCalledWith({
      aliasName: 'products',
      xPineconeApiVersion: X_PINECONE_API_VERSION,
    });
  });

  test('updateNamespaceAlias sends only targetNamespace in the body', async () => {
    const { api, provider } = setup();
    await updateNamespaceAlias(provider)({
      name: 'products',
      targetNamespace: 'products-2026-11',
    });
    expect(api.repointNamespaceAliasRaw).toHaveBeenCalledWith({
      aliasName: 'products',
      repointNamespaceAliasRequest: { targetNamespace: 'products-2026-11' },
      xPineconeApiVersion: X_PINECONE_API_VERSION,
    });
  });

  test('deleteNamespaceAlias resolves to undefined', async () => {
    const { api, provider } = setup();
    await expect(
      deleteNamespaceAlias(provider)('products'),
    ).resolves.toBeUndefined();
    expect(api.deleteNamespaceAlias).toHaveBeenCalledWith({
      aliasName: 'products',
      xPineconeApiVersion: X_PINECONE_API_VERSION,
    });
  });

  test('listNamespaceAliases forwards every filter and the page token', async () => {
    const { api, provider } = setup({
      namespace_aliases: [wireDescription],
      pagination: { next: 'page-2' },
      total_count: 3,
    });
    await expect(
      listNamespaceAliases(provider)({
        limit: 1,
        paginationToken: 'page-1',
        prefix: 'prod',
        targetNamespace: 'products-2026-10',
      }),
    ).resolves.toEqual({
      namespaceAliases: [description],
      pagination: { next: 'page-2' },
      totalCount: 3,
    });
    expect(api.listNamespaceAliasesRaw).toHaveBeenCalledWith({
      xPineconeApiVersion: X_PINECONE_API_VERSION,
      limit: 1,
      paginationToken: 'page-1',
      prefix: 'prod',
      targetNamespace: 'products-2026-10',
    });
  });

  test('listNamespaceAliases with no options sends no filters', async () => {
    const { api, provider } = setup({ namespace_aliases: [], total_count: 0 });
    await expect(listNamespaceAliases(provider)()).resolves.toEqual({
      namespaceAliases: [],
      totalCount: 0,
    });
    expect(api.listNamespaceAliasesRaw).toHaveBeenCalledWith({
      xPineconeApiVersion: X_PINECONE_API_VERSION,
      limit: undefined,
      paginationToken: undefined,
      prefix: undefined,
      targetNamespace: undefined,
    });
  });

  test('listNamespaceAliases rejects a response without totalCount', async () => {
    const { provider } = setup({ namespace_aliases: [] });
    await expect(listNamespaceAliases(provider)()).rejects.toBeInstanceOf(
      PineconeResponseParsingError,
    );
  });

  test.each([
    ['missing', undefined],
    ['null', null],
    ['unparseable', 'yesterday'],
  ])(
    'a %s timestamp raises PineconeResponseParsingError',
    async (_label, value) => {
      for (const field of ['created_at', 'updated_at']) {
        const body = { ...wireDescription, [field]: value };
        const { provider } = setup(body);
        await expect(
          describeNamespaceAlias(provider)('products'),
        ).rejects.toThrow(new RegExp(field));
        await expect(
          createNamespaceAlias(provider)({
            name: 'products',
            targetNamespace: 'products-2026-10',
          }),
        ).rejects.toBeInstanceOf(PineconeResponseParsingError);
        await expect(
          updateNamespaceAlias(provider)({
            name: 'products',
            targetNamespace: 'products-2026-10',
          }),
        ).rejects.toBeInstanceOf(PineconeResponseParsingError);
        const list = setup({
          namespace_aliases: [body],
          total_count: 1,
        });
        await expect(
          listNamespaceAliases(list.provider)(),
        ).rejects.toBeInstanceOf(PineconeResponseParsingError);
      }
    },
  );

  test('a non-JSON body raises PineconeResponseParsingError', async () => {
    const api = {
      describeNamespaceAliasRaw: jest.fn(async () => ({
        raw: new Response('<html>gateway</html>'),
      })),
    };
    const provider = {
      provideAliases: async () => api,
    } as unknown as NamespaceOperationsProvider;
    await expect(
      describeNamespaceAlias(provider)('products'),
    ).rejects.toBeInstanceOf(PineconeResponseParsingError);
  });

  test('a connection dropped while reading the body raises PineconeConnectionError', async () => {
    const dropped = Object.assign(new TypeError('terminated'), {
      cause: Object.assign(new Error('other side closed'), {
        code: 'UND_ERR_SOCKET',
      }),
    });
    const api = {
      describeNamespaceAliasRaw: jest.fn(async () => ({
        raw: {
          url: 'https://host/namespaces/aliases/products',
          json: () => Promise.reject(dropped),
        },
      })),
    };
    const provider = {
      provideAliases: async () => api,
    } as unknown as NamespaceOperationsProvider;
    const error = await describeNamespaceAlias(provider)('products').catch(
      (e) => e,
    );
    expect(error).toBeInstanceOf(PineconeConnectionError);
    expect(error).not.toBeInstanceOf(PineconeResponseParsingError);
  });

  describe('client-side validation', () => {
    test.each([0, -1, 1.5, Number.NaN, '10'])(
      'rejects limit %p before any request',
      async (limit) => {
        const { provider, provideAliases } = setup();
        await expect(
          listNamespaceAliases(provider)({ limit } as never),
        ).rejects.toBeInstanceOf(PineconeArgumentError);
        expect(provideAliases).not.toHaveBeenCalled();
      },
    );

    const badNames: unknown[] = ['', undefined, null, 42];

    test.each(badNames)(
      'rejects alias name %p before any request',
      async (name) => {
        const { provider, provideAliases } = setup();
        const calls = [
          () =>
            createNamespaceAlias(provider)({
              name,
              targetNamespace: 'products-2026-10',
            } as never),
          () => describeNamespaceAlias(provider)(name as string),
          () =>
            updateNamespaceAlias(provider)({
              name,
              targetNamespace: 'products-2026-10',
            } as never),
          () => deleteNamespaceAlias(provider)(name as string),
        ];
        for (const call of calls) {
          await expect(call()).rejects.toBeInstanceOf(PineconeArgumentError);
        }
        expect(provideAliases).not.toHaveBeenCalled();
      },
    );

    test.each([undefined, null, 7])(
      'rejects targetNamespace %p before any request',
      async (targetNamespace) => {
        const { provider, provideAliases } = setup();
        await expect(
          createNamespaceAlias(provider)({
            name: 'products',
            targetNamespace,
          } as never),
        ).rejects.toThrow(/targetNamespace/);
        await expect(
          updateNamespaceAlias(provider)({
            name: 'products',
            targetNamespace,
          } as never),
        ).rejects.toThrow(/targetNamespace/);
        expect(provideAliases).not.toHaveBeenCalled();
      },
    );

    test('rejects a missing options object', async () => {
      const { provider } = setup();
      await expect(
        createNamespaceAlias(provider)(undefined as never),
      ).rejects.toBeInstanceOf(PineconeArgumentError);
      await expect(
        updateNamespaceAlias(provider)(undefined as never),
      ).rejects.toBeInstanceOf(PineconeArgumentError);
    });

    test('leaves other naming rules to the server', async () => {
      const { api, provider } = setup();
      await createNamespaceAlias(provider)({
        name: '__default__',
        targetNamespace: '',
      });
      expect(api.createNamespaceAliasRaw).toHaveBeenCalledTimes(1);
    });
  });
});
