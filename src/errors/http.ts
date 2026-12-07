import { BasePineconeError } from './base';
import { PineconeApiError, withApiErrorFields } from './api';
import type { ApiErrorFields } from './api';

/** Details of an unsuccessful HTTP request, used to construct API errors. */
export type FailedRequestInfo = ApiErrorFields & {
  /** HTTP response status code. */
  status: number;
  /** URL of the failed request. */
  url?: string;
  /** Response body returned by the server. */
  body?: string;
  /** Human-readable server error message. */
  message?: string;
};

// Server text is followed by the SDK's own sentences, so end it with a
// period when it doesn't already close with punctuation.
const asSentence = (text: string | undefined): string | undefined => {
  if (!text) return text;
  const trimmed = text.trimEnd();
  return /[.!?]$/.test(trimmed) ? trimmed : `${trimmed}.`;
};

const CONFIG_HELP = `You can find the configuration values for your project in the Pinecone developer console at https://app.pinecone.io`;

const BILLING_HELP = `You can review your plan and billing details in the Pinecone developer console at https://app.pinecone.io/organizations/-/settings/billing`;

/**
 * Pinecone rejected the request with status 400 or 403.
 * Read the error message to identify invalid input or a restriction on the operation.
 */
export class PineconeBadRequestError extends PineconeApiError {
  constructor(failedRequest: FailedRequestInfo) {
    const { url, status, message } = failedRequest;
    const intro = url
      ? `A call to ${url} returned HTTP status ${status}.`
      : `The request was rejected with HTTP status ${status}.`;
    super(`${intro} ${message ? message : ''}`.trim());
    this.status = failedRequest.status;
    this.name = 'PineconeBadRequestError';
  }
}

/**
 * Pinecone rejected the credentials. Check that your API key or service-account
 * credentials are valid and have not been revoked.
 *
 * @see {@link PineconeConfiguration} and {@link AdminClientConfiguration}.
 */
export class PineconeAuthorizationError extends PineconeApiError {
  constructor(failedRequest: FailedRequestInfo, messageOverride?: string) {
    const { url, message } = failedRequest;
    const serverText = message ? ` ${asSentence(message)}` : '';
    if (messageOverride) {
      // Allows callers whose credentials are not an Api-Key (e.g. the Admin API's service-account
      // OAuth flow) to supply accurate wording instead of the default Api-Key message.
      super(messageOverride);
    } else if (url) {
      super(
        `The API key you provided was rejected while calling ${url}.${serverText} Please check your configuration values and try again. ${CONFIG_HELP}`,
      );
    } else {
      super(
        `The API key you provided was rejected.${serverText} Please check your configuration values and try again. ${CONFIG_HELP}`,
      );
    }
    this.status = failedRequest.status;
    this.name = 'PineconeAuthorizationError';
  }
}

/**
 * This error is thrown when API requests return with status 402 (Payment
 * Required), signaling a billing problem such as quota exhaustion, a
 * declined card, or a plan limit.
 *
 * Catch this error to surface the billing issue to the user rather than
 * treating it as a generic unmapped error.
 */
export class PineconePaymentRequiredError extends PineconeApiError {
  constructor(failedRequest: FailedRequestInfo) {
    const { url, message } = failedRequest;
    if (url) {
      super(
        [
          `A call to ${url} returned HTTP status 402 (Payment Required).`,
          asSentence(message),
          BILLING_HELP,
        ]
          .filter(Boolean)
          .join(' '),
      );
    } else {
      super(
        [
          'The request could not be completed due to a billing problem with your account.',
          asSentence(message),
          BILLING_HELP,
        ]
          .filter(Boolean)
          .join(' '),
      );
    }
    this.status = failedRequest.status;
    this.name = 'PineconePaymentRequiredError';
  }
}

/**
 * This error is thrown when interacting with a resource such as an index or collection
 * that cannot be found.
 */
export class PineconeNotFoundError extends PineconeApiError {
  constructor(failedRequest: FailedRequestInfo) {
    const { url, message } = failedRequest;
    if (url) {
      super(
        `A call to ${url} returned HTTP status 404. ${message ? message : ''}`.trim(),
      );
    } else {
      super(
        `The requested resource could not be found. ${message ? message : ''}`.trim(),
      );
    }

    this.status = failedRequest.status;
    this.name = 'PineconeNotFoundError';
  }
}

/**
 * This error is thrown when attempting to create a resource such as an index or
 * collection with a name that is already in use.
 * */
export class PineconeConflictError extends PineconeApiError {
  constructor(failedRequest: FailedRequestInfo) {
    const { url, message } = failedRequest;
    if (url) {
      super(
        `A call to ${url} returned HTTP status 409. ${message ? message : ''}`.trim(),
      );
    } else {
      super(
        `The resource you are attempting to create already exists. ${message ? message : ''}`.trim(),
      );
    }

    this.status = failedRequest.status;
    this.name = 'PineconeConflictError';
  }
}

/**
 * This error is thrown when API requests return with status 412
 * (Precondition Failed), meaning a precondition the request depended on -
 * such as an expected resource state or a conditional header - no longer
 * holds. For example, retrying a delete against a namespace that a prior
 * request already deleted.
 *
 * Vector and namespace operations report a failed precondition, such as
 * deleting a namespace that an alias points at, as status 400 with `code`
 * `FAILED_PRECONDITION`. That raises {@link PineconeBadRequestError}, as every
 * 400 does, so read `code` and `reason` to tell it apart.
 */
export class PineconeFailedPreconditionError extends PineconeApiError {
  constructor(failedRequest: FailedRequestInfo) {
    const { url, status, message } = failedRequest;
    if (url) {
      const statusText =
        status === 412 ? '412 (Precondition Failed)' : `${status}`;
      super(
        `A call to ${url} returned HTTP status ${statusText}. ${message ? message : ''}`.trim(),
      );
    } else {
      super(
        `The request could not be completed because a precondition failed. ${message ? message : ''}`.trim(),
      );
    }
    this.status = failedRequest.status;
    this.name = 'PineconeFailedPreconditionError';
  }
}

/**
 * This error is thrown when API requests return with status 413 (Payload Too
 * Large), meaning the request exceeded a size limit. For example, upserting
 * more than 96 documents in one request to an index with integrated
 * embedding.
 *
 * Split the request into smaller batches and send them separately.
 */
export class PineconePayloadTooLargeError extends PineconeApiError {
  constructor(failedRequest: FailedRequestInfo) {
    const { url, message } = failedRequest;
    if (url) {
      super(
        `A call to ${url} returned HTTP status 413 (Payload Too Large). ${message ? message : ''}`.trim(),
      );
    } else {
      super(
        `The request exceeded a size limit. ${message ? message : ''}`.trim(),
      );
    }
    this.status = failedRequest.status;
    this.name = 'PineconePayloadTooLargeError';
  }
}

/**
 * This error is thrown when API requests return with status 422
 * (Unprocessable Entity). The request was well-formed, but the server was
 * unable to process it because its contents are semantically invalid.
 *
 * A common cause is a request body that does not match the schema expected by
 * the endpoint, such as creating an index with a field configuration that is
 * not permitted.
 */
export class PineconeUnprocessableEntityError extends PineconeApiError {
  constructor(failedRequest: FailedRequestInfo) {
    const { url, message } = failedRequest;
    if (url) {
      super(
        `A call to ${url} returned HTTP status 422 (Unprocessable Entity). ${message ? message : ''}`.trim(),
      );
    } else {
      super(
        `The request could not be processed because its contents are invalid. ${message ? message : ''}`.trim(),
      );
    }
    this.status = failedRequest.status;
    this.name = 'PineconeUnprocessableEntityError';
  }
}

/**
 * This error indicates API responses are returning with status 500 and
 * something is wrong with Pinecone. Check the [status page](https://status.pinecone.io/)
 * for information about current or recent outages.
 *
 * @see [Pinecone's status page](https://status.pinecone.io/)
 */
export class PineconeInternalServerError extends PineconeApiError {
  constructor(failedRequest: FailedRequestInfo) {
    const { url, body, status, message } = failedRequest;
    const intro = url
      ? `An internal server error occurred while calling the ${url} endpoint.`
      : '';
    const help = `To see overall service health and learn whether this seems like a large-scale problem or one specific to your request, please go to https://status.pinecone.io/ to view our status page. If you believe the error reflects a problem with this client, please file a bug report in the github issue tracker at https://github.com/pinecone-io/pinecone-ts-client`;
    const statusMessage = status ? `Status Code: ${status}.` : '';
    const bodyMessage = body ? `Body: ${body}` : '';
    super(
      [intro, statusMessage, asSentence(message), help, bodyMessage]
        .filter(Boolean)
        .join(' '),
    );
    this.status = failedRequest.status;
    this.name = 'PineconeInternalServerError';
  }
}

/**
 * Raised when a request still fails after the SDK retried it `maxRetries`
 * times. With `maxRetries: 0` no retry is made, so a 5xx raises its status
 * class (such as {@link PineconeInternalServerError}) instead of this error.
 *
 * When the last attempt received an HTTP response, the message names its
 * status and the server's message, and `cause` holds the error that status maps
 * to (for example a {@link PineconeUnavailableError} for a 503). `code`,
 * `reason`, and `details` repeat that error's, so a handler reads them the
 * same way whether or not the client retried.
 */
export class PineconeMaxRetriesExceededError extends BasePineconeError {
  /** HTTP status code of the final attempt's response, when it received one. */
  readonly status?: number;

  /** The final attempt's {@link PineconeApiError.code}, when its response carried one. */
  declare code?: string;

  /** The final attempt's {@link PineconeApiError.reason}, when its response carried one. */
  declare reason?: ApiErrorFields['reason'];

  /** The final attempt's {@link PineconeApiError.details}, when its response carried them. */
  declare details?: Record<string, unknown>;

  /**
   * @param retries - The number of retries made after the initial attempt.
   * @param lastFailure - The final attempt's HTTP status, URL and server message, when it received a response.
   * @param cause - The error raised by the final attempt.
   */
  constructor(retries: number, lastFailure?: FailedRequestInfo, cause?: Error) {
    const intro = `You have exceeded the max configured retries (${retries}).`;
    let last = '';
    if (lastFailure) {
      const target = lastFailure.url ? ` to ${lastFailure.url}` : '';
      last = `The last attempt${target} returned HTTP status ${lastFailure.status}.`;
      if (lastFailure.message) {
        last += ` ${asSentence(lastFailure.message)}`;
      }
    }
    const help =
      'Increase the maxRetries field in the RetryOptions object to retry more times. If you believe the' +
      ' error reflects a problem with this client, please file a bug report in the github issue tracker at https://github.com/pinecone-io/pinecone-ts-client';
    super([intro, last, help].filter(Boolean).join(' '), cause);
    this.status = lastFailure?.status;
    if (cause instanceof PineconeApiError) {
      if (cause.code !== undefined) this.code = cause.code;
      if (cause.reason !== undefined) this.reason = cause.reason;
      if (cause.details !== undefined) this.details = cause.details;
    }
    this.name = 'PineconeMaxRetriesExceededError';
  }
}

/**
 * Pinecone returned status 503 (Service Unavailable).
 * The service is temporarily unable to handle the request.
 *
 * @see [Pinecone service status](https://status.pinecone.io/)
 */
export class PineconeUnavailableError extends PineconeApiError {
  constructor(failedRequest: FailedRequestInfo) {
    const { url, body, status, message } = failedRequest;
    const intro = url
      ? `The Pinecone service (${url}) is temporarily unavailable.`
      : '';
    const statusMessage = status ? `Status Code: ${status}.` : '';
    const help = `To see overall service health and learn whether this seems like a large-scale problem or one specific to your request, please go to https://status.pinecone.io/ to view our status page. If you believe the error reflects a problem with this client, please file a bug report in the github issue tracker at https://github.com/pinecone-io/pinecone-ts-client`;
    const bodyMessage = body ? `Body: ${body}` : '';
    super(
      [intro, statusMessage, asSentence(message), help, bodyMessage]
        .filter(Boolean)
        .join(' '),
    );
    this.status = failedRequest.status;
    this.name = 'PineconeUnavailableError';
  }
}

/**
 * Pinecone returned status 501 (Not Implemented).
 * Read the response message to identify the unsupported operation.
 */
export class PineconeNotImplementedError extends PineconeApiError {
  constructor(requestInfo: FailedRequestInfo) {
    const { url, message } = requestInfo;
    if (url) {
      super(
        `A call to ${url} returned HTTP status 501. ${message ? message : ''}`.trim(),
      );
    } else {
      super(message);
    }
    this.status = requestInfo.status;
    this.name = 'PineconeNotImplementedError';
  }
}

/**
 * This error is thrown when an API endpoint does not support the HTTP method
 * used in the request. This typically indicates the operation is not available
 * for the targeted resource.
 */
export class PineconeMethodNotAllowedError extends PineconeApiError {
  constructor(failedRequest: FailedRequestInfo) {
    const { url, message } = failedRequest;
    if (url) {
      super(
        `A call to ${url} returned HTTP status 405 (Method Not Allowed). ${message ? message : ''}`.trim(),
      );
    } else {
      super(
        `The HTTP method used is not allowed for this endpoint. ${message ? message : ''}`.trim(),
      );
    }
    this.status = failedRequest.status;
    this.name = 'PineconeMethodNotAllowedError';
  }
}

/**
 * Thrown when `waitUntilReady: true` is used and the index does not become
 * ready within the specified `timeout`.
 */
export class PineconeTimeoutError extends BasePineconeError {
  constructor(indexName: string, timeoutMs: number) {
    super(
      `Index '${indexName}' was not ready within ${timeoutMs}ms. You can increase the timeout by passing a larger value for the \`timeout\` option.`,
    );
    this.name = 'PineconeTimeoutError';
  }
}

/**
 * Thrown when an index enters the `InitializationFailed` or `Failed` state
 * during `waitUntilReady` polling.
 */
export class PineconeIndexInitializationFailedError extends BasePineconeError {
  constructor(indexName: string) {
    super(
      `Index '${indexName}' failed to initialize. Check the Pinecone console for more details.`,
    );
    this.name = 'PineconeIndexInitializationFailedError';
  }
}

/**
 * Thrown when an index enters a terminal non-ready state (`Terminating` or
 * `Disabled`) during `waitUntilReady` polling. A `Disabled` index that the
 * server reports as ready is returned instead, with `status.state` `Disabled`.
 */
export class PineconeIndexTerminatedError extends BasePineconeError {
  constructor(indexName: string, state: string) {
    super(
      `Index '${indexName}' entered '${state}' state and will not become ready.`,
    );
    this.name = 'PineconeIndexTerminatedError';
  }
}

/**
 * This catch-all exception is thrown when a request error that is not
 * specifically mapped to another exception is thrown.
 */
export class PineconeUnmappedHttpError extends PineconeApiError {
  constructor(failedRequest: FailedRequestInfo) {
    const { url, status, body, message } = failedRequest;
    const intro = url
      ? `An unexpected error occurred while calling the ${url} endpoint.`
      : '';
    const statusMsg = status ? `Status: ${status}.` : '';
    const bodyMsg = body ? `Body: ${body}` : '';

    super(
      [intro, asSentence(message), statusMsg, bodyMsg]
        .filter(Boolean)
        .join(' '),
    );
    this.status = failedRequest.status;
    this.name = 'PineconeUnmappedHttpError';
  }
}

/** @internal */
export const mapHttpStatusError = (
  failedRequestInfo: FailedRequestInfo,
): PineconeApiError =>
  withApiErrorFields(errorForStatus(failedRequestInfo), failedRequestInfo);

const errorForStatus = (
  failedRequestInfo: FailedRequestInfo,
): PineconeApiError => {
  // A 400 stays PineconeBadRequestError even when its code is
  // FAILED_PRECONDITION, so 9.x `instanceof PineconeBadRequestError` checks
  // still match; the class doesn't follow `code`.
  switch (failedRequestInfo.status) {
    case 400:
      return new PineconeBadRequestError(failedRequestInfo);
    case 401:
      return new PineconeAuthorizationError(failedRequestInfo);
    case 402:
      return new PineconePaymentRequiredError(failedRequestInfo);
    case 403:
      return new PineconeBadRequestError(failedRequestInfo);
    case 404:
      return new PineconeNotFoundError(failedRequestInfo);
    case 405:
      return new PineconeMethodNotAllowedError(failedRequestInfo);
    case 409:
      return new PineconeConflictError(failedRequestInfo);
    case 412:
      return new PineconeFailedPreconditionError(failedRequestInfo);
    case 413:
      return new PineconePayloadTooLargeError(failedRequestInfo);
    case 422:
      return new PineconeUnprocessableEntityError(failedRequestInfo);
    case 500:
      return new PineconeInternalServerError(failedRequestInfo);
    case 501:
      return new PineconeNotImplementedError(failedRequestInfo);
    case 503:
      return new PineconeUnavailableError(failedRequestInfo);
    default:
      return new PineconeUnmappedHttpError(failedRequestInfo);
  }
};
