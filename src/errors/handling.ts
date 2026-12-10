import { messageFromBody } from './utils';
import { apiErrorFieldsFromBody } from './api';
import { mapHttpStatusError } from './http';
import { PineconeConnectionError } from './request';
import { PineconeResponseParsingError } from './config';
import { PineconeArgumentError } from './validation';
import { BasePineconeError } from './base';
import type { ResponseError } from '../pinecone-generated-ts-fetch/db_control';

const TRANSPORT_ERROR_NAMES = new Set([
  'FetchError',
  'AbortError',
  'TimeoutError',
]);

// Runtimes report a network failure as a TypeError: undici says "fetch
// failed", Chromium "Failed to fetch", Firefox "NetworkError when attempting
// to fetch resource", Safari "Load failed". A decoder's TypeError ("Cannot
// read properties of undefined") matches none of these.
const NETWORK_TYPE_ERROR_MESSAGE = /fetch|network|load failed/i;

const hasSocketErrorCode = (e: unknown): boolean => {
  const code = (e as { code?: unknown } | null | undefined)?.code;
  // undici reports a body-read failure as TypeError('terminated') with the
  // socket signal only in cause.code (UND_ERR_SOCKET, UND_ERR_BODY_TIMEOUT).
  return typeof code === 'string' && /^(E[A-Z]{3,}|UND_ERR_)/.test(code);
};

// Duck-typed because errors raised inside the runtime's fetch (undici) come
// from another realm under Jest and some edge runtimes, and fail `instanceof`.
const isErrorLike = (e: unknown): e is Error =>
  typeof e === 'object' &&
  e !== null &&
  typeof (e as Error).name === 'string' &&
  typeof (e as Error).message === 'string';

const isTransportError = (e: unknown): boolean => {
  if (!isErrorLike(e)) {
    return true;
  }
  if (TRANSPORT_ERROR_NAMES.has(e.name)) {
    return true;
  }
  if (e.name === 'TypeError' && NETWORK_TYPE_ERROR_MESSAGE.test(e.message)) {
    return true;
  }
  return hasSocketErrorCode(e) || hasSocketErrorCode(e.cause);
};

/**
 * Converts an error thrown by `fetch` itself, before any response arrived.
 * Pinecone errors (for example from the retry wrapper) pass through.
 * @internal
 */
export const handleTransportError = (e: unknown, url?: string): Error => {
  if (e instanceof BasePineconeError) {
    return e;
  }
  return new PineconeConnectionError(e as Error, url);
};

/** @internal */
export const handleApiError = async (
  e: unknown,
  customMessage?: (
    statusCode: number,
    rawMessageText: string,
  ) => Promise<string>,
  url?: string,
): Promise<Error> => {
  if (e instanceof Error && e.name === 'ResponseError') {
    const responseError = e as ResponseError;
    const body = await responseError.response.text();
    const rawMessage = messageFromBody(body);
    const statusCode = responseError.response.status;
    const message = customMessage
      ? await customMessage(statusCode, rawMessage)
      : rawMessage;

    return mapHttpStatusError({
      status: responseError.response.status,
      url: responseError.response.url || url,
      message: message,
      // A plain-text body is the message itself; keep the body only when it
      // holds more, so the 5xx and unmapped messages can show the rest.
      ...(body !== rawMessage ? { body } : {}),
      ...apiErrorFieldsFromBody(body),
    });
  } else if (e instanceof BasePineconeError) {
    // Already a Pinecone error (e.g., converted by middleware), return as-is
    return e;
  } else if (isErrorLike(e) && e.name === 'RequiredError') {
    return new PineconeArgumentError(e.message);
  } else if (isTransportError(e)) {
    return new PineconeConnectionError(e as Error, url);
  } else {
    // A response arrived and failed to decode. Reporting this as a connection
    // error sent users to debug their network.
    const err = e as Error;
    const where = url ? ` from ${url}` : '';
    const detail = `Pinecone returned a response${where} that the SDK could not decode: ${err.message}`;
    // Status 0: the response was a success, so there is no HTTP error status.
    const message = customMessage ? await customMessage(0, detail) : detail;
    return new PineconeResponseParsingError(message, err);
  }
};

/**
 * Wraps a generated API client so every operation reports failures through
 * {@link handleApiError}. The middleware only sees the response head; JSON
 * decoding and body reads happen after it, so without this a malformed
 * success body escaped as a bare SyntaxError and a socket drop mid-body as
 * TypeError('terminated').
 *
 * Messages name the request URL rather than the generated method: users call
 * `index.query`, not `queryVectors`, so the generated name misleads.
 * @internal
 */
export const withApiErrorHandling = <T extends object>(api: T): T =>
  new Proxy(api, {
    get(target, property, receiver) {
      const member = Reflect.get(target, property, receiver);
      if (typeof member !== 'function' || typeof property !== 'string') {
        return member;
      }
      return (...args: unknown[]) => {
        let url: string | undefined;
        // A per-call clone keeps the captured URL correct under concurrent calls.
        const withPre = (target as Partial<WithPreMiddleware>)
          .withPreMiddleware;
        const callee =
          typeof withPre === 'function'
            ? withPre.call(target, async (context) => {
                url = context.url;
              })
            : target;
        // Applied to the unwrapped clone so generated methods calling their
        // own *Raw variant are converted once, not twice.
        const result = (Reflect.get(callee, property) as typeof member).apply(
          callee,
          args,
        );
        if (!(result instanceof Promise)) {
          return result;
        }
        return result.catch(async (e: unknown) => {
          // No URL means the pre-middleware never ran, so no request was sent:
          // the error came from building it (e.g. a BigInt or circular body),
          // and blaming the response would send users to debug the server.
          if (
            url === undefined &&
            typeof withPre === 'function' &&
            isErrorLike(e) &&
            !isTransportError(e) &&
            !(e instanceof BasePineconeError) &&
            e.name !== 'ResponseError' &&
            e.name !== 'RequiredError'
          ) {
            throw new PineconeArgumentError(
              `The SDK could not build the request: ${e.message}`,
              e,
            );
          }
          throw await handleApiError(e, undefined, url);
        });
      };
    },
  });

interface WithPreMiddleware {
  withPreMiddleware(
    ...pre: Array<(context: { url: string }) => Promise<void>>
  ): object;
}
