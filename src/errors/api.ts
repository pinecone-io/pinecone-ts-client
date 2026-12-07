import { BasePineconeError } from './base';
import type { ErrorReason } from './reasons';

/**
 * Fields of the API's error object that the SDK copies onto a {@link PineconeApiError}.
 *
 * Vector, namespace, and bulk import operations answer with a
 * `google.rpc.Status` body instead. From one of those, `code` is the name of
 * its numeric gRPC code, and `reason` and `details` are the `reason` and
 * `metadata` of its first `google.rpc.ErrorInfo` entry.
 */
export type ApiErrorFields = {
  /** The API's `error.code`, such as `INVALID_ARGUMENT`. */
  code?: string;
  /** The API's `error.reason`, such as `FIELD_VALUE_OUT_OF_RANGE`. */
  reason?: ErrorReason | (string & {});
  /** The API's `error.details`, when it is a JSON object. */
  details?: Record<string, unknown>;
};

/**
 * Base class for errors built from an unsuccessful HTTP response from the
 * Pinecone API. Every status-specific error, such as
 * {@link PineconeBadRequestError} or {@link PineconeNotFoundError}, extends it.
 *
 * `status` is the response's HTTP status. `code`, `reason`, and `details`
 * mirror the `error` object in the response body. Each is `undefined` when the
 * body doesn't carry it, and the API sends `reason` and `details` only for
 * some errors: control-plane errors carry them at this SDK's API version, while
 * vector, namespace, and bulk import errors carry them even when an earlier
 * API version is pinned. A `reason` this SDK doesn't
 * list in {@link ErrorReason} still comes through as a plain string. `details`
 * is kept only when it is a JSON object; any other shape reads `undefined`.
 *
 * Vector, namespace, and bulk import errors carry a `google.rpc.Status` body
 * instead of an `error` object. For those, `code` is the gRPC code's name,
 * such as `FAILED_PRECONDITION`, and `reason` and `details` come from the
 * body's `google.rpc.ErrorInfo` entry: its `reason` and its `metadata`.
 *
 * `toString()` and `JSON.stringify()` include whichever of the three are set.
 *
 * @example
 * ```typescript
 * import { Errors, Pinecone } from '@pinecone-database/pinecone';
 *
 * const pc = new Pinecone();
 * try {
 *   await pc.indexes.configure('movie-recommendations', {
 *     tags: { team: 'search' },
 *   });
 * } catch (error) {
 *   if (error instanceof Errors.PineconeApiError) {
 *     console.error(error.code, error.reason, error.details);
 *   }
 *   throw error;
 * }
 * ```
 */
export class PineconeApiError extends BasePineconeError {
  /** HTTP status code of the response that caused this error. */
  declare status: number;

  /** The API's `error.code`, such as `INVALID_ARGUMENT`; `undefined` when the body has none. */
  declare code?: string;

  /**
   * The API's `error.reason`, such as `FIELD_VALUE_OUT_OF_RANGE`; `undefined`
   * when the body has none. Compare it with the values in {@link ErrorReason}.
   */
  declare reason?: ErrorReason | (string & {});

  /** The API's `error.details`, the facts that go with `reason`; `undefined` when the body has none. */
  declare details?: Record<string, unknown>;

  /**
   * @returns `Name: message`, followed by `(code: ..., reason: ..., details: {...})`
   * listing whichever of those fields are set.
   */
  override toString(): string {
    const fields: string[] = [];
    if (this.code !== undefined) fields.push(`code: ${this.code}`);
    if (this.reason !== undefined) fields.push(`reason: ${this.reason}`);
    if (this.details !== undefined) {
      fields.push(`details: ${stringifyDetails(this.details)}`);
    }
    const head = super.toString();
    return fields.length > 0 ? `${head} (${fields.join(', ')})` : head;
  }

  /**
   * @returns The error's `name` and `message`, and whichever of `status`,
   * `code`, `reason`, and `details` are set, so `JSON.stringify(error)` keeps
   * them.
   */
  toJSON(): Record<string, unknown> {
    const json: Record<string, unknown> = {
      name: this.name,
      message: this.message,
    };
    if (this.status !== undefined) json.status = this.status;
    if (this.code !== undefined) json.code = this.code;
    if (this.reason !== undefined) json.reason = this.reason;
    if (this.details !== undefined) json.details = this.details;
    return json;
  }
}

const stringifyDetails = (details: Record<string, unknown>): string => {
  try {
    return JSON.stringify(details);
  } catch {
    return String(details);
  }
};

/**
 * Copies the fields that are set onto `error` as own properties. Absent fields
 * stay absent rather than `undefined`, so `util.inspect` lists only real ones.
 *
 * @internal
 */
export const withApiErrorFields = <T extends PineconeApiError>(
  error: T,
  fields: ApiErrorFields,
): T => {
  if (fields.code !== undefined) error.code = fields.code;
  if (fields.reason !== undefined) error.reason = fields.reason;
  if (fields.details !== undefined) error.details = fields.details;
  return error;
};

/**
 * Reads the API's `error.code`, `error.reason`, and `error.details` from an
 * error response body, or the equivalent fields of a `google.rpc.Status` body.
 * A field that is missing or of the wrong type is left out rather than thrown
 * on, so a body shape the SDK doesn't know still produces the status-mapped
 * error.
 *
 * @internal
 */
export const apiErrorFieldsFromBody = (body: string): ApiErrorFields => {
  let json: unknown;
  try {
    json = JSON.parse(body);
  } catch {
    return {};
  }
  if (!isPlainObject(json)) {
    return {};
  }
  if (isPlainObject(json.error)) {
    return errorResponseFields(json.error);
  }
  return rpcStatusFields(json);
};

const errorResponseFields = (
  error: Record<string, unknown>,
): ApiErrorFields => {
  const fields: ApiErrorFields = {};
  if (typeof error.code === 'string' && error.code !== '') {
    fields.code = error.code;
  }
  if (typeof error.reason === 'string' && error.reason !== '') {
    fields.reason = error.reason;
  }
  if (isPlainObject(error.details)) {
    fields.details = error.details;
  }
  return fields;
};

// The data plane's `google.rpc.Status`: a numeric gRPC `code`, a `message`,
// and a `details` list in which a `google.rpc.ErrorInfo` entry carries the
// reason the API documents. Read from the raw JSON because the generated
// `protobufAny` model drops every key but `@type`.
const rpcStatusFields = (status: Record<string, unknown>): ApiErrorFields => {
  const fields: ApiErrorFields = {};
  // Proto3 JSON omits an empty `message`, so its absence says nothing about
  // whether the body is a `google.rpc.Status`.
  const code = rpcStatusCodeName(status.code);
  if (code !== undefined) {
    fields.code = code;
  }
  if (!Array.isArray(status.details)) {
    return fields;
  }
  const info = status.details.find(
    (entry): entry is Record<string, unknown> =>
      isPlainObject(entry) && entry['@type'] === ERROR_INFO_TYPE_URL,
  );
  if (info === undefined) {
    return fields;
  }
  if (typeof info.reason === 'string' && info.reason !== '') {
    fields.reason = info.reason;
  }
  if (isPlainObject(info.metadata) && Object.keys(info.metadata).length > 0) {
    fields.details = info.metadata;
  }
  return fields;
};

const ERROR_INFO_TYPE_URL = 'type.googleapis.com/google.rpc.ErrorInfo';

// Indexed by gRPC status number (google.rpc.Code).
const RPC_STATUS_CODE_NAMES = [
  'OK',
  'CANCELLED',
  'UNKNOWN',
  'INVALID_ARGUMENT',
  'DEADLINE_EXCEEDED',
  'NOT_FOUND',
  'ALREADY_EXISTS',
  'PERMISSION_DENIED',
  'RESOURCE_EXHAUSTED',
  'FAILED_PRECONDITION',
  'ABORTED',
  'OUT_OF_RANGE',
  'UNIMPLEMENTED',
  'INTERNAL',
  'UNAVAILABLE',
  'DATA_LOSS',
  'UNAUTHENTICATED',
] as const;

const rpcStatusCodeName = (code: unknown): string | undefined => {
  if (typeof code === 'string') {
    return code !== '' ? code : undefined;
  }
  if (typeof code === 'number' && Number.isInteger(code)) {
    return RPC_STATUS_CODE_NAMES[code];
  }
  return undefined;
};

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
