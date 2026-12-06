import { Index } from '../index';
import { Namespaces } from '../namespaces/namespaces';

interface DelegateCase {
  name: string;
  method: keyof Namespaces;
  invoke: (index: Index, args: never[]) => Promise<unknown>;
  args: unknown[];
}

const delegates: DelegateCase[] = [
  {
    name: 'createNamespace',
    method: 'create',
    invoke: (index, args) => index.createNamespace(...(args as [never])),
    args: [
      {
        name: 'products-fr',
        schema: { fields: { category: { filterable: true } } },
      },
    ],
  },
  {
    name: 'listNamespaces',
    method: 'list',
    invoke: (index, args) => index.listNamespaces(...(args as [never])),
    args: [{ prefix: 'products-', limit: 10, paginationToken: 'page-2' }],
  },
  {
    name: 'describeNamespace',
    method: 'describe',
    invoke: (index, args) => index.describeNamespace(...(args as [never])),
    args: ['products-en'],
  },
  {
    name: 'deleteNamespace',
    method: 'delete',
    invoke: (index, args) => index.deleteNamespace(...(args as [never])),
    args: ['retired-products'],
  },
];

const config = { apiKey: 'test-api-key' };
const target = {
  name: 'product-catalog',
  host: 'https://product-catalog.pinecone.io',
};

describe('deprecated flat namespace methods', () => {
  test.each(delegates)(
    '$name forwards its arguments unchanged and returns the resource promise',
    async ({ method, invoke, args }) => {
      const index = new Index(target, config);
      const response = Promise.resolve({ responseSentinel: true });
      const accessor = jest
        .spyOn(index.namespaces, method)
        .mockReturnValue(response as never);
      const frozen = args.map((arg) =>
        typeof arg === 'object' ? Object.freeze(arg) : arg,
      );

      expect(invoke(index, frozen as never[])).toBe(response);

      expect(accessor).toHaveBeenCalledTimes(1);
      expect(accessor.mock.calls[0]).toHaveLength(frozen.length);
      accessor.mock.calls[0].forEach((arg, i) => expect(arg).toBe(frozen[i]));
      expect(accessor.mock.instances[0]).toBe(index.namespaces);
      await response;
    },
  );

  test('listNamespaces called with no arguments forwards no options', () => {
    const index = new Index(target, config);
    const list = jest
      .spyOn(index.namespaces, 'list')
      .mockResolvedValue(undefined as never);

    index.listNamespaces();

    expect(list).toHaveBeenCalledWith(undefined);
  });

  test('a rejection from the resource reaches the flat caller', async () => {
    const index = new Index(target, config);
    const error = new Error('namespace request failed');
    jest.spyOn(index.namespaces, 'describe').mockRejectedValue(error);

    await expect(index.describeNamespace('products-en')).rejects.toBe(error);
  });

  test('the accessor is built once per Index instance', () => {
    const index = new Index(target, config);

    expect(index.namespaces).toBeInstanceOf(Namespaces);
    expect(index.namespaces).toBe(index.namespaces);
  });

  test('namespace() gives the new instance its own namespaces accessor', () => {
    const index = new Index(target, config);
    const scoped = index.namespace('tenant-a');

    expect(scoped.namespaces).toBeInstanceOf(Namespaces);
    expect(scoped.namespaces).not.toBe(index.namespaces);
  });
});
