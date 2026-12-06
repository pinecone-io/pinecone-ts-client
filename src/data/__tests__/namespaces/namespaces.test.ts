import { Namespaces } from '../../namespaces/namespaces';
import { NamespaceOperationsProvider } from '../../namespaces/namespacesOperationsProvider';
import { PineconeArgumentError } from '../../../errors';

const description = { name: 'products-fr', recordCount: '0' };

const setup = () => {
  const api = {
    createNamespace: jest.fn().mockResolvedValue(description),
    listNamespacesOperation: jest.fn().mockResolvedValue({
      namespaces: [description],
      pagination: { next: 'page-2' },
    }),
    describeNamespace: jest.fn().mockResolvedValue(description),
    deleteNamespace: jest.fn().mockResolvedValue(undefined),
  };
  const provider = {
    provide: jest.fn().mockResolvedValue(api),
  } as unknown as NamespaceOperationsProvider;
  return { api, namespaces: new Namespaces(provider) };
};

describe('Namespaces', () => {
  test('create sends the name and schema and returns the description', async () => {
    const { api, namespaces } = setup();
    const options = {
      name: 'products-fr',
      schema: { fields: { category: { filterable: true } } },
    };

    await expect(namespaces.create(options)).resolves.toEqual(description);

    expect(api.createNamespace).toHaveBeenCalledWith({
      createNamespaceRequest: options,
      xPineconeApiVersion: '2026-10',
    });
  });

  test('create rejects an empty name before sending a request', async () => {
    const { api, namespaces } = setup();

    await expect(namespaces.create({ name: '' })).rejects.toBeInstanceOf(
      PineconeArgumentError,
    );
    expect(api.createNamespace).not.toHaveBeenCalled();
  });

  test('list forwards prefix, limit, and pagination token', async () => {
    const { api, namespaces } = setup();

    await expect(
      namespaces.list({
        prefix: 'products-',
        limit: 10,
        paginationToken: 'page-2',
      }),
    ).resolves.toEqual({
      namespaces: [description],
      pagination: { next: 'page-2' },
    });

    expect(api.listNamespacesOperation).toHaveBeenCalledWith({
      xPineconeApiVersion: '2026-10',
      prefix: 'products-',
      limit: 10,
      paginationToken: 'page-2',
    });
  });

  test('list without options requests the first unfiltered page', async () => {
    const { api, namespaces } = setup();

    await namespaces.list();

    expect(api.listNamespacesOperation).toHaveBeenCalledWith({
      xPineconeApiVersion: '2026-10',
      prefix: undefined,
      limit: undefined,
      paginationToken: undefined,
    });
  });

  test('describe sends the namespace name', async () => {
    const { api, namespaces } = setup();

    await expect(namespaces.describe('products-fr')).resolves.toEqual(
      description,
    );
    expect(api.describeNamespace).toHaveBeenCalledWith({
      namespace: 'products-fr',
      xPineconeApiVersion: '2026-10',
    });
  });

  test('delete sends the namespace name and resolves to undefined', async () => {
    const { api, namespaces } = setup();

    await expect(namespaces.delete('products-fr')).resolves.toBeUndefined();
    expect(api.deleteNamespace).toHaveBeenCalledWith({
      namespace: 'products-fr',
      xPineconeApiVersion: '2026-10',
    });
  });
});
