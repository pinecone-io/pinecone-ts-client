import { messageFromBody } from './utils';
import { apiErrorFieldsFromBody } from './api';
import { mapHttpStatusError } from './http';
import { PineconeConnectionError } from './request';
import { BasePineconeError } from './base';
import type { ResponseError } from '../pinecone-generated-ts-fetch/db_control';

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
      ...apiErrorFieldsFromBody(body),
    });
  } else if (e instanceof BasePineconeError) {
    // Already a Pinecone error (e.g., converted by middleware), return as-is
    return e;
  } else {
    // There seem to be some situations where "e instanceof Error" is erroneously
    // false (perhaps the custom errors emitted by cross-fetch do not extend Error?)
    // but we can still cast it to an Error type because all we're going to do
    // with it is store off a reference to whatever it is under the "cause"
    const err = e as Error;
    return new PineconeConnectionError(err);
  }
};
