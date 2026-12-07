import type {
  ListNamespacesResponse,
  NamespaceDescription,
} from '../../pinecone-generated-ts-fetch/db_data';
import { NamespaceOperationsProvider } from './namespacesOperationsProvider';
import { createNamespace, CreateNamespaceOptions } from './createNamespace';
import { listNamespaces, ListNamespacesOptions } from './listNamespaces';
import { describeNamespace } from './describeNamespace';
import { deleteNamespace } from './deleteNamespace';

/**
 * Create, list, describe, and delete the namespaces of an index.
 * Access through {@link Index.namespaces}; do not construct this client directly.
 *
 * These operations apply to the whole index, not to the namespace the {@link Index} client targets.
 * Supported for serverless indexes.
 *
 * @example
 * ```typescript
 * import { Pinecone } from '@pinecone-database/pinecone';
 * const pc = new Pinecone();
 * const index = pc.index({ name: 'product-catalog' });
 * const page = await index.namespaces.list({ prefix: 'products-' });
 * console.log(page.namespaces);
 * ```
 */
export class Namespaces {
  /** @internal */
  private _create: ReturnType<typeof createNamespace>;
  /** @internal */
  private _list: ReturnType<typeof listNamespaces>;
  /** @internal */
  private _describe: ReturnType<typeof describeNamespace>;
  /** @internal */
  private _delete: ReturnType<typeof deleteNamespace>;

  /** @internal */
  constructor(provider: NamespaceOperationsProvider) {
    this._create = createNamespace(provider);
    this._list = listNamespaces(provider);
    this._describe = describeNamespace(provider);
    this._delete = deleteNamespace(provider);
  }

  /**
   * Create a namespace with an optional metadata schema.
   *
   * @param options - A namespace name, such as `products-fr`, and optional metadata fields to make
   * filterable.
   * @returns The namespace description, including its name and record count.
   * @throws {@link Errors.PineconeArgumentError} when the namespace name is empty or missing.
   *
   * @example
   * ```typescript
   * import { Pinecone } from '@pinecone-database/pinecone';
   * const pc = new Pinecone();
   * const index = pc.index({ name: 'product-catalog' });
   *
   * const namespace = await index.namespaces.create({
   *   name: 'products-fr',
   *   schema: { fields: { category: { filterable: true } } },
   * });
   * console.log(namespace.name);
   * ```
   *
   * @see {@link Index.namespace} to target a namespace with a client.
   */
  create(options: CreateNamespaceOptions): Promise<NamespaceDescription> {
    return this._create(options);
  }

  /**
   * List one page of namespaces in the index.
   *
   * Pass `pagination.next` from a response as `paginationToken` to get the next page.
   *
   * @param options - An optional name prefix, page size, and continuation token; omit for the first
   * unfiltered page.
   * @returns Namespace descriptions in `namespaces` and `pagination.next` when another page is
   * available.
   *
   * @example
   * ```typescript
   * import { Pinecone } from '@pinecone-database/pinecone';
   * const pc = new Pinecone();
   * const index = pc.index({ name: 'product-catalog' });
   *
   * const page = await index.namespaces.list({ prefix: 'products-', limit: 10 });
   * console.log(page.namespaces);
   * if (page.pagination?.next) {
   *   const next = await index.namespaces.list({
   *     prefix: 'products-',
   *     limit: 10,
   *     paginationToken: page.pagination.next,
   *   });
   *   console.log(next.namespaces);
   * }
   * ```
   *
   * @see {@link Namespaces.describe} for one namespace.
   */
  list(options?: ListNamespacesOptions): Promise<ListNamespacesResponse> {
    return this._list(options);
  }

  /**
   * Get a namespace's name, record count, and schema when available.
   *
   * @param namespace - The namespace name, such as `products-en`.
   * @returns The namespace description.
   *
   * @example
   * ```typescript
   * import { Pinecone } from '@pinecone-database/pinecone';
   * const pc = new Pinecone();
   * const index = pc.index({ name: 'product-catalog' });
   *
   * const details = await index.namespaces.describe('products-en');
   * console.log(details.recordCount);
   * ```
   *
   * @see {@link Namespaces.list} to discover namespace names.
   */
  describe(namespace: string): Promise<NamespaceDescription> {
    return this._describe(namespace);
  }

  /**
   * Permanently delete a namespace and all its records.
   *
   * This operation is irreversible.
   *
   * @param namespace - The namespace name, such as `retired-products`.
   * @returns Resolves when the deletion request succeeds.
   * @throws {@link Errors.PineconeBadRequestError} with `code` `FAILED_PRECONDITION` and `reason`
   * `NAMESPACE_TARGETED_BY_ALIAS` when a namespace alias points at the namespace. Update or delete
   * the alias first with {@link NamespaceAliases}.
   *
   * @example
   * ```typescript
   * import { Pinecone } from '@pinecone-database/pinecone';
   * const pc = new Pinecone();
   * const index = pc.index({ name: 'product-catalog' });
   *
   * await index.namespaces.delete('retired-products');
   * ```
   *
   * @see {@link Index.deleteMany} to remove selected records.
   */
  delete(namespace: string): Promise<void> {
    return this._delete(namespace);
  }
}
