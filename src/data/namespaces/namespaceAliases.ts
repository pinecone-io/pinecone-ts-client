import {
  ListNamespaceAliasesResult as ListNamespaceAliasesResponse,
  NamespaceAliasDescription,
} from '../../pinecone-generated-ts-fetch/db_data';
import { NamespaceOperationsProvider } from './namespacesOperationsProvider';
import {
  createNamespaceAlias,
  CreateNamespaceAliasOptions,
} from './createNamespaceAlias';
import { describeNamespaceAlias } from './describeNamespaceAlias';
import {
  updateNamespaceAlias,
  UpdateNamespaceAliasOptions,
} from './updateNamespaceAlias';
import { deleteNamespaceAlias } from './deleteNamespaceAlias';
import {
  listNamespaceAliases,
  ListNamespaceAliasesOptions,
} from './listNamespaceAliases';

/**
 * Manage namespace aliases: second names that resolve to an existing namespace in the index.
 * Access through {@link Index.namespaceAliases}; do not construct this client directly.
 * Unlike the namespace methods on {@link Index}, these operations manage names that point at a
 * namespace, not the namespace and its records.
 *
 * @example
 * ```typescript
 * import { Pinecone } from '@pinecone-database/pinecone';
 * const pc = new Pinecone();
 * const index = pc.index({ name: 'product-catalog' });
 * await index.namespaceAliases.update({ name: 'products', targetNamespace: 'products-2026-11' });
 * ```
 */
export class NamespaceAliases {
  /** @internal */
  private _create: ReturnType<typeof createNamespaceAlias>;
  /** @internal */
  private _describe: ReturnType<typeof describeNamespaceAlias>;
  /** @internal */
  private _update: ReturnType<typeof updateNamespaceAlias>;
  /** @internal */
  private _delete: ReturnType<typeof deleteNamespaceAlias>;
  /** @internal */
  private _list: ReturnType<typeof listNamespaceAliases>;

  /** @internal */
  constructor(provider: NamespaceOperationsProvider) {
    this._create = createNamespaceAlias(provider);
    this._describe = describeNamespaceAlias(provider);
    this._update = updateNamespaceAlias(provider);
    this._delete = deleteNamespaceAlias(provider);
    this._list = listNamespaceAliases(provider);
  }

  /**
   * Create a namespace alias: a second name that resolves to an existing namespace.
   *
   * Reads through the alias, such as `pc.index({ name, namespace: 'products' })`, are served from
   * the target namespace; writes through an alias are rejected. Point the alias at another
   * namespace with {@link NamespaceAliases.update} to switch readers to it in one step.
   *
   * @param options - The alias `name`, such as `products`, and the `targetNamespace` it resolves
   * to, such as `products-2026-10`. Use `__default__` to target the default namespace.
   * @returns The alias description: `name`, `targetNamespace`, `createdAt`, and `updatedAt`.
   * @throws {@link Errors.PineconeArgumentError} when `name` is not a non-empty string or
   * `targetNamespace` is not a string. The server checks every other naming rule.
   * @throws {@link Errors.PineconeConflictError} when the name is already used by a namespace or
   * another alias. A create that the client retried after a 5xx can raise this with `reason`
   * `ALIAS_ALREADY_EXISTS` even though the first attempt created the alias; see the note below.
   * @throws {@link Errors.PineconeMaxRetriesExceededError} when namespace aliases are not enabled
   * for the project and the client has retries enabled (the default): the 501 is retried, and the
   * error's `cause` is a `PineconeNotImplementedError`. Check with
   * `error instanceof Errors.PineconeMaxRetriesExceededError && error.cause instanceof Errors.PineconeNotImplementedError`.
   * @throws {@link Errors.PineconeNotImplementedError} when namespace aliases are not enabled for
   * the project and the client has `maxRetries: 0`.
   * @throws {@link Errors.PineconeResponseParsingError} when the response omits the alias's
   * `createdAt` or `updatedAt` timestamp.
   *
   * @example
   * ```typescript
   * import { Pinecone } from '@pinecone-database/pinecone';
   * const pc = new Pinecone();
   * const index = pc.index({ name: 'product-catalog' });
   *
   * const alias = await index.namespaceAliases.create({
   *   name: 'products',
   *   targetNamespace: 'products-2026-10',
   * });
   * console.log(alias.targetNamespace);
   * ```
   *
   * A 5xx response means the create may or may not have been applied, and the client retries it.
   * If the retry then raises `PineconeConflictError` with `reason` `ALIAS_ALREADY_EXISTS`, call
   * {@link NamespaceAliases.describe}: when `targetNamespace` is the one you asked for, the
   * create succeeded.
   *
   * @see {@link NamespaceAliases.list} to find existing aliases.
   */
  async create(
    options: CreateNamespaceAliasOptions,
  ): Promise<NamespaceAliasDescription> {
    return await this._create(options);
  }

  /**
   * Get the namespace an alias resolves to, and when it was created and last updated.
   *
   * @param name - The alias name, such as `products`.
   * @returns The alias description: `name`, `targetNamespace`, `createdAt`, and `updatedAt`.
   * @throws {@link Errors.PineconeArgumentError} when `name` is not a non-empty string.
   * @throws {@link Errors.PineconeNotFoundError} when the index has no alias with that name.
   * @throws {@link Errors.PineconeResponseParsingError} when the response omits the alias's
   * `createdAt` or `updatedAt` timestamp.
   *
   * @example
   * ```typescript
   * import { Pinecone } from '@pinecone-database/pinecone';
   * const pc = new Pinecone();
   * const index = pc.index({ name: 'product-catalog' });
   *
   * const alias = await index.namespaceAliases.describe('products');
   * console.log(alias.targetNamespace, alias.updatedAt);
   * ```
   *
   * @see {@link Index.describeNamespace} to describe the target namespace itself.
   */
  async describe(name: string): Promise<NamespaceAliasDescription> {
    return await this._describe(name);
  }

  /**
   * Point an existing namespace alias at a different namespace.
   *
   * Later reads through the alias are served from the new target namespace. `updatedAt` advances
   * on every update, including one to the current target.
   *
   * @param options - The alias `name`, such as `products`, and the new `targetNamespace`, such as
   * `products-2026-11`. Use `__default__` to target the default namespace.
   * @returns The updated alias description.
   * @throws {@link Errors.PineconeArgumentError} when `name` is not a non-empty string or
   * `targetNamespace` is not a string.
   * @throws {@link Errors.PineconeNotFoundError} when the index has no alias with that name.
   * @throws {@link Errors.PineconeResponseParsingError} when the response omits the alias's
   * `createdAt` or `updatedAt` timestamp.
   *
   * @example
   * ```typescript
   * import { Pinecone } from '@pinecone-database/pinecone';
   * const pc = new Pinecone();
   * const index = pc.index({ name: 'product-catalog' });
   *
   * const alias = await index.namespaceAliases.update({
   *   name: 'products',
   *   targetNamespace: 'products-2026-11',
   * });
   * console.log(alias.targetNamespace);
   * ```
   *
   * @see {@link NamespaceAliases.create} to create the alias.
   */
  async update(
    options: UpdateNamespaceAliasOptions,
  ): Promise<NamespaceAliasDescription> {
    return await this._update(options);
  }

  /**
   * Delete a namespace alias. The target namespace and its records are unaffected.
   *
   * @param name - The alias name, such as `products`.
   * @returns Resolves when the deletion request succeeds.
   * @throws {@link Errors.PineconeArgumentError} when `name` is not a non-empty string.
   * @throws {@link Errors.PineconeNotFoundError} when the index has no alias with that name. A
   * delete that the client retried after a 5xx can raise this even though the first attempt
   * deleted the alias; see the note below.
   *
   * @example
   * ```typescript
   * import { Pinecone } from '@pinecone-database/pinecone';
   * const pc = new Pinecone();
   * const index = pc.index({ name: 'product-catalog' });
   *
   * await index.namespaceAliases.delete('products');
   * ```
   *
   * A 5xx response means the delete may or may not have been applied, and the client retries it.
   * If the retry then raises `PineconeNotFoundError` with `reason` `ALIAS_NOT_FOUND`, the alias is
   * gone; {@link NamespaceAliases.describe} raising the same error confirms it.
   *
   * @see {@link Index.deleteNamespace} to delete a namespace and its records.
   */
  async delete(name: string): Promise<void> {
    return await this._delete(name);
  }

  /**
   * List one page of namespace aliases in the index, ordered by name.
   *
   * @param options - An optional alias-name `prefix`, a `targetNamespace` to list only the aliases
   * that resolve to it, a page size in `limit`, and a `paginationToken` from a previous page; omit
   * for the first unfiltered page.
   * @returns Alias descriptions in `namespaceAliases`, the number of matching aliases in
   * `totalCount`, and `pagination.next` when another page is available.
   * @throws {@link Errors.PineconeArgumentError} when `limit` is not a positive integer.
   * @throws {@link Errors.PineconeResponseParsingError} when the response omits `total_count` or an
   * alias's `createdAt` or `updatedAt` timestamp.
   *
   * @example
   * ```typescript
   * import { Pinecone } from '@pinecone-database/pinecone';
   * const pc = new Pinecone();
   * const index = pc.index({ name: 'product-catalog' });
   *
   * let paginationToken: string | undefined;
   * do {
   *   const page = await index.namespaceAliases.list({ prefix: 'products', paginationToken });
   *   for (const alias of page.namespaceAliases ?? []) {
   *     console.log(alias.name, alias.targetNamespace);
   *   }
   *   paginationToken = page.pagination?.next;
   * } while (paginationToken);
   * ```
   *
   * @see {@link NamespaceAliases.describe} for one alias.
   */
  async list(
    options?: ListNamespaceAliasesOptions,
  ): Promise<ListNamespaceAliasesResponse> {
    return await this._list(options);
  }
}
