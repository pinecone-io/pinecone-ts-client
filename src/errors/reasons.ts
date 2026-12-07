/**
 * Reasons the 2026-10 API documents for {@link PineconeApiError.reason}.
 *
 * `reason` stays a `string`, because the API can add reasons at any time.
 * Treat a reason that isn't listed here as if `reason` were `undefined`, and
 * act on `code` instead.
 *
 * @example
 * ```typescript
 * import { Errors, Pinecone } from '@pinecone-database/pinecone';
 *
 * const pc = new Pinecone();
 * try {
 *   await pc.indexes.describe('movie-recommendations');
 * } catch (error) {
 *   if (
 *     error instanceof Errors.PineconeApiError &&
 *     error.reason === Errors.ErrorReason.RESOURCE_INCOMPATIBLE_WITH_API_VERSION
 *   ) {
 *     console.error('Upgrade the SDK to manage this index:', error.details);
 *   }
 *   throw error;
 * }
 * ```
 */
export const ErrorReason = {
  /**
   * With code `FAILED_PRECONDITION` and status 412: the call names an index,
   * collection, backup, backup schedule, or restore job that uses features
   * this SDK's API version can't represent. Retrying with the same API version
   * fails.
   *
   * `details` can carry `api_version`, `minimum_api_version`, and
   * `preview_api_version` with the API's snake_case keys. The API omits
   * versions it doesn't set. For an index opened by name with `pc.index`,
   * pass its `host` instead.
   */
  RESOURCE_INCOMPATIBLE_WITH_API_VERSION:
    'RESOURCE_INCOMPATIBLE_WITH_API_VERSION',
  /**
   * With code `INVALID_ARGUMENT`: a documents request sent more documents than
   * the operation takes. `details` carries `limit_documents` and
   * `actual_documents`.
   */
  TOO_MANY_DOCUMENTS: 'TOO_MANY_DOCUMENTS',
  /**
   * With code `RESOURCE_EXHAUSTED`: a per-second or per-minute limit was hit.
   * The same request can succeed after backing off.
   */
  RATE_LIMIT_EXCEEDED: 'RATE_LIMIT_EXCEEDED',
  /**
   * With code `RESOURCE_EXHAUSTED`: a limit for the current month was hit.
   * Retrying fails until the limit resets or the plan changes.
   */
  MONTHLY_LIMIT_EXCEEDED: 'MONTHLY_LIMIT_EXCEEDED',
  /**
   * With code `ALREADY_EXISTS` ({@link PineconeConflictError}): creating a
   * namespace, or a vector upsert that would create one, uses a name a
   * namespace alias already holds. Write to the alias's target namespace
   * instead. `details` carries `alias_name` and `target_namespace`.
   */
  NAME_IN_USE_BY_ALIAS: 'NAME_IN_USE_BY_ALIAS',
  /**
   * With code `FAILED_PRECONDITION` ({@link PineconeBadRequestError}): deleting a namespace that one or more aliases point at.
   * Repoint or delete those aliases first. `details` carries `namespace`,
   * `aliases`, and `alias_count`.
   */
  NAMESPACE_TARGETED_BY_ALIAS: 'NAMESPACE_TARGETED_BY_ALIAS',
  /**
   * With code `FAILED_PRECONDITION` ({@link PineconeBadRequestError}): describing or deleting a namespace by a name that belongs to an alias.
   */
  NAMESPACE_OPERATION_ON_ALIAS: 'NAMESPACE_OPERATION_ON_ALIAS',
  /**
   * With code `FAILED_PRECONDITION` ({@link PineconeBadRequestError}): a vector delete or update addresses a namespace alias. Writes must address
   * a namespace directly.
   */
  WRITE_TO_ALIAS: 'WRITE_TO_ALIAS',
  /**
   * With code `ALREADY_EXISTS` ({@link PineconeConflictError}):
   * creating a namespace alias uses a name an alias already holds. `details`
   * carries `alias_name` and `target_namespace`. If `target_namespace`
   * matches the requested target, an earlier call already created the alias
   * and it is live.
   */
  ALIAS_ALREADY_EXISTS: 'ALIAS_ALREADY_EXISTS',
  /**
   * With code `INVALID_ARGUMENT` ({@link PineconeBadRequestError}): creating a namespace alias with a name the API does not accept
   * (empty, `__default__`, `.` or `..`, over 512 characters, or containing a
   * space or one of `/ ? # % & = \ ; +`). Pick a different alias name.
   */
  ALIAS_NAME_INVALID: 'ALIAS_NAME_INVALID',
} as const;

/**
 * A reason listed in {@link ErrorReason}. {@link PineconeApiError.reason} also
 * accepts any other string, so a reason the API adds later still type-checks.
 */
export type ErrorReason = (typeof ErrorReason)[keyof typeof ErrorReason];
