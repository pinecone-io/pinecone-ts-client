import type { ResponseError } from '../pinecone-generated-ts-fetch/db_control';

// A server message is normally a string, but nothing in the wire format
// guarantees it; serialize anything else so it reads as data rather than
// "[object Object]".
const asText = (value: unknown): string =>
  typeof value === 'string' ? value : JSON.stringify(value);

/** @internal */
export const extractMessage = async (error: ResponseError): Promise<string> =>
  messageFromBody(await error.response.text());

/** @internal */
export const messageFromBody = (body: string): string => {
  let message = body;

  // Error response is sometimes the raw message, sometimes it's JSON
  // so we will try to parse out the actual message text, but
  // we wrap it in a try to avoid crashing in a way that obscures
  // the actual error if the response format changes in the future.
  try {
    const messageJSON = JSON.parse(message);
    // The documents and records planes wrap the message one level deeper, in
    // `ErrorResponse` (`{status, error: {code, message}}`); the vector and bulk
    // planes still send `rpcStatus`, whose `message` is at the top level. A 401
    // arrives as plain text and falls through to the `catch`.
    if (messageJSON.error?.message) {
      message = asText(messageJSON.error.message);
    } else if (messageJSON.message) {
      message = asText(messageJSON.message);
    }
  } catch {
    // noop
  }

  return message;
};
