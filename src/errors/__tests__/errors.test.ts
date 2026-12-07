import { extractMessage } from '../utils';
import {
  mapHttpStatusError,
  PineconeBadRequestError,
  PineconeAuthorizationError,
  PineconePaymentRequiredError,
  PineconeNotFoundError,
  PineconeMethodNotAllowedError,
  PineconeConflictError,
  PineconeFailedPreconditionError,
  PineconePayloadTooLargeError,
  PineconeUnprocessableEntityError,
  PineconeInternalServerError,
  PineconeMaxRetriesExceededError,
  PineconeNotImplementedError,
  PineconeUnavailableError,
  PineconeUnmappedHttpError,
} from '../http';
import { handleApiError, handleTransportError } from '../handling';
import {
  PineconeResponseParsingError,
  PineconeUnexpectedResponseError,
} from '../config';
import { PineconeArgumentError } from '../validation';
import { PineconeConnectionError } from '../request';
import { BasePineconeError } from '../base';
import { ResponseError } from '../../pinecone-generated-ts-fetch/db_control/runtime';

const buildResponseError = (
  status: number,
  body: string,
  url = 'https://api.pinecone.io/test',
): ResponseError => {
  const response = new Response(body, { status });
  Object.defineProperty(response, 'url', { value: url });
  return new ResponseError(response, 'Response returned an error');
};

describe('extractMessage', () => {
  test('returns raw text when response body is plain text', async () => {
    const error = buildResponseError(400, 'Something went wrong');
    const msg = await extractMessage(error);
    expect(msg).toBe('Something went wrong');
  });

  test('extracts message field from JSON body', async () => {
    const body = JSON.stringify({ message: 'Index quota exceeded' });
    const error = buildResponseError(400, body);
    const msg = await extractMessage(error);
    expect(msg).toBe('Index quota exceeded');
  });

  test('returns raw JSON string when JSON body has no message field', async () => {
    const body = JSON.stringify({ code: 'QUOTA_EXCEEDED' });
    const error = buildResponseError(400, body);
    const msg = await extractMessage(error);
    expect(msg).toBe(body);
  });

  test('returns raw text when body is malformed JSON', async () => {
    const body = '{not valid json}';
    const error = buildResponseError(400, body);
    const msg = await extractMessage(error);
    expect(msg).toBe(body);
  });

  test('unwraps the nested ErrorResponse envelope', async () => {
    const body = JSON.stringify({
      status: 400,
      error: { code: 'INVALID_ARGUMENT', message: 'Only one rank field' },
    });
    const error = buildResponseError(400, body);
    const msg = await extractMessage(error);
    expect(msg).toBe('Only one rank field');
  });

  test('prefers the nested message when both shapes are present', async () => {
    const body = JSON.stringify({
      message: 'outer',
      error: { code: 'INVALID_ARGUMENT', message: 'inner' },
    });
    const error = buildResponseError(400, body);
    const msg = await extractMessage(error);
    expect(msg).toBe('inner');
  });

  test('ignores a nested error object that carries no message', async () => {
    const body = JSON.stringify({
      message: 'outer',
      error: { code: 'INVALID_ARGUMENT' },
    });
    const error = buildResponseError(400, body);
    const msg = await extractMessage(error);
    expect(msg).toBe('outer');
  });

  test('serializes a nested message that is not a string', async () => {
    const body = JSON.stringify({
      status: 400,
      error: { code: 'INVALID_ARGUMENT', message: { text: 'srv-msg-obj' } },
    });
    const msg = await extractMessage(buildResponseError(400, body));
    expect(msg).toBe('{"text":"srv-msg-obj"}');
  });

  test('serializes a top-level message that is not a string', async () => {
    const body = JSON.stringify({ code: 3, message: ['a', 'b'] });
    const msg = await extractMessage(buildResponseError(400, body));
    expect(msg).toBe('["a","b"]');
  });

  test('returns an empty string for an empty body', async () => {
    const msg = await extractMessage(buildResponseError(400, ''));
    expect(msg).toBe('');
  });
});

describe('mapHttpStatusError', () => {
  const url = 'https://api.pinecone.io/test';

  test('400 → PineconeBadRequestError', () => {
    const err = mapHttpStatusError({ status: 400, url, message: 'bad input' });
    expect(err).toBeInstanceOf(PineconeBadRequestError);
    expect(err.name).toBe('PineconeBadRequestError');
  });

  test('401 → PineconeAuthorizationError', () => {
    const err = mapHttpStatusError({ status: 401, url });
    expect(err).toBeInstanceOf(PineconeAuthorizationError);
    expect(err.name).toBe('PineconeAuthorizationError');
    expect(err.message).toContain(url);
  });

  test('402 → PineconePaymentRequiredError', () => {
    const err = mapHttpStatusError({
      status: 402,
      url,
      message: 'quota exhausted',
    });
    expect(err).toBeInstanceOf(PineconePaymentRequiredError);
    expect(err.name).toBe('PineconePaymentRequiredError');
    expect(err.message).toContain('402');
    expect(err.message).toContain(url);
  });

  test('402 without url still produces PineconePaymentRequiredError', () => {
    const err = mapHttpStatusError({ status: 402 });
    expect(err).toBeInstanceOf(PineconePaymentRequiredError);
    expect(err.message).toContain('billing');
  });

  test('403 → PineconeBadRequestError', () => {
    const err = mapHttpStatusError({ status: 403, url, message: 'forbidden' });
    expect(err).toBeInstanceOf(PineconeBadRequestError);
  });

  test('404 → PineconeNotFoundError', () => {
    const err = mapHttpStatusError({ status: 404, url });
    expect(err).toBeInstanceOf(PineconeNotFoundError);
    expect(err.name).toBe('PineconeNotFoundError');
    expect(err.message).toContain(url);
  });

  test('405 → PineconeMethodNotAllowedError', () => {
    const err = mapHttpStatusError({ status: 405, url });
    expect(err).toBeInstanceOf(PineconeMethodNotAllowedError);
    expect(err.name).toBe('PineconeMethodNotAllowedError');
    expect(err.message).toContain('405');
    expect(err.message).toContain(url);
  });

  test('405 without url still produces PineconeMethodNotAllowedError', () => {
    const err = mapHttpStatusError({ status: 405 });
    expect(err).toBeInstanceOf(PineconeMethodNotAllowedError);
    expect(err.message).toContain('not allowed');
  });

  test('409 → PineconeConflictError', () => {
    const err = mapHttpStatusError({ status: 409, url });
    expect(err).toBeInstanceOf(PineconeConflictError);
    expect(err.name).toBe('PineconeConflictError');
  });

  test('412 → PineconeFailedPreconditionError', () => {
    const err = mapHttpStatusError({
      status: 412,
      url,
      message: 'resource state changed',
    });
    expect(err).toBeInstanceOf(PineconeFailedPreconditionError);
    expect(err.name).toBe('PineconeFailedPreconditionError');
    expect(err.message).toContain('412');
    expect(err.message).toContain(url);
  });

  test('412 without url still produces PineconeFailedPreconditionError', () => {
    const err = mapHttpStatusError({ status: 412 });
    expect(err).toBeInstanceOf(PineconeFailedPreconditionError);
    expect(err.message).toContain('precondition failed');
  });

  test('413 → PineconePayloadTooLargeError', () => {
    const err = mapHttpStatusError({
      status: 413,
      url,
      message: 'too many documents',
    });
    expect(err).toBeInstanceOf(PineconePayloadTooLargeError);
    expect(err.name).toBe('PineconePayloadTooLargeError');
    expect(err.message).toContain('413');
    expect(err.message).toContain(url);
    expect(err.message).toContain('too many documents');
  });

  test('413 without url still produces PineconePayloadTooLargeError', () => {
    const err = mapHttpStatusError({ status: 413 });
    expect(err).toBeInstanceOf(PineconePayloadTooLargeError);
    expect(err.message).toContain('size limit');
  });

  test('422 → PineconeUnprocessableEntityError', () => {
    const err = mapHttpStatusError({ status: 422, url, message: 'invalid' });
    expect(err).toBeInstanceOf(PineconeUnprocessableEntityError);
    expect(err.name).toBe('PineconeUnprocessableEntityError');
    expect(err.message).toContain('422');
    expect(err.message).toContain(url);
  });

  test('422 without url still produces PineconeUnprocessableEntityError', () => {
    const err = mapHttpStatusError({ status: 422 });
    expect(err).toBeInstanceOf(PineconeUnprocessableEntityError);
    expect(err.message).toContain('invalid');
  });

  test('500 → PineconeInternalServerError', () => {
    const err = mapHttpStatusError({ status: 500, url });
    expect(err).toBeInstanceOf(PineconeInternalServerError);
    expect(err.name).toBe('PineconeInternalServerError');
  });

  test('501 → PineconeNotImplementedError', () => {
    const err = mapHttpStatusError({ status: 501, url });
    expect(err).toBeInstanceOf(PineconeNotImplementedError);
    expect(err.name).toBe('PineconeNotImplementedError');
  });

  test('503 → PineconeUnavailableError', () => {
    const err = mapHttpStatusError({ status: 503, url });
    expect(err).toBeInstanceOf(PineconeUnavailableError);
    expect(err.name).toBe('PineconeUnavailableError');
  });

  test('unmapped status returns a PineconeUnmappedHttpError, consistent with every mapped status', () => {
    const err = mapHttpStatusError({ status: 418, url });
    expect(err).toBeInstanceOf(PineconeUnmappedHttpError);
  });

  test('an unmapped status message is spelled correctly and single-spaced', () => {
    const err = mapHttpStatusError({
      status: 429,
      url,
      message: 'Too many requests',
      body: '{"error":"Too many requests"}',
    });
    expect(err.message).toContain('An unexpected error occurred');
    expect(err.message).not.toMatch(/ {2}/);
    expect(mapHttpStatusError({ status: 429, url }).message).not.toMatch(
      / {2}/,
    );
  });

  test.each([
    400, 401, 402, 403, 404, 405, 409, 412, 413, 422, 500, 501, 503, 418,
  ])('%i keeps the server message, with and without a url', (status) => {
    const message = 'srv-msg detail from the server';
    expect(mapHttpStatusError({ status, url, message }).message).toContain(
      message,
    );
    expect(mapHttpStatusError({ status, message }).message).toContain(message);
  });

  test.each([400, 403])(
    '%i names the status and url before the server message',
    (status) => {
      const err = mapHttpStatusError({
        status,
        url,
        message: 'Invalid metric',
      });
      expect(err.message).toBe(
        `A call to ${url} returned HTTP status ${status}. Invalid metric`,
      );
    },
  );

  test.each([400, 403])(
    '%i with an empty body still names the status',
    (status) => {
      expect(mapHttpStatusError({ status, url, message: '' }).message).toBe(
        `A call to ${url} returned HTTP status ${status}.`,
      );
      expect(mapHttpStatusError({ status, message: '' }).message).toBe(
        `The request was rejected with HTTP status ${status}.`,
      );
    },
  );

  test('404 appends the server message to the url and status', () => {
    const err = mapHttpStatusError({
      status: 404,
      url,
      message: "No namespace: 'ns1' found in index idx",
    });
    expect(err.message).toBe(
      `A call to ${url} returned HTTP status 404. No namespace: 'ns1' found in index idx`,
    );
  });

  test('404 without a message keeps the original wording', () => {
    expect(mapHttpStatusError({ status: 404, url }).message).toBe(
      `A call to ${url} returned HTTP status 404.`,
    );
  });

  test('401 keeps the configuration advice and adds the server message', () => {
    const err = mapHttpStatusError({
      status: 401,
      url,
      message: 'API key is disabled for project p1',
    });
    expect(err.message).toContain(
      `The API key you provided was rejected while calling ${url}. API key is disabled for project p1. Please check your configuration values`,
    );
  });

  test.each([500, 503])(
    '%i ends the server message before the status-page help',
    (status) => {
      const err = mapHttpStatusError({ status, url, message: 'shard 3 down' });
      expect(err.message).toContain(
        'shard 3 down. To see overall service health',
      );
    },
  );

  test.each([url, undefined])(
    '402 ends the server message before the billing help (url %s)',
    (requestUrl) => {
      const err = mapHttpStatusError({
        status: 402,
        url: requestUrl,
        message: 'Card declined',
      });
      expect(err.message).toContain('Card declined. You can review your plan');
      expect(err.message).not.toContain('  ');
    },
  );

  test('402 without server text has no doubled space', () => {
    const err = mapHttpStatusError({ status: 402, url });
    expect(err.message).toBe(
      `A call to ${url} returned HTTP status 402 (Payment Required). You can review your plan and billing details in the Pinecone developer console at https://app.pinecone.io/organizations/-/settings/billing`,
    );
  });

  test('an unmapped status ends the server message before the status', () => {
    const err = mapHttpStatusError({
      status: 418,
      url,
      message: 'short and stout',
    });
    expect(err.message).toContain('short and stout. Status: 418.');
  });

  test('server text that already ends a sentence gets no extra period', () => {
    const err = mapHttpStatusError({
      status: 401,
      url,
      message: 'Key revoked!',
    });
    expect(err.message).toContain('Key revoked! Please check');
    expect(err.message).not.toContain('Key revoked!.');
  });

  test('exhausted retries end the server message before the advice', () => {
    const err = new PineconeMaxRetriesExceededError(3, {
      status: 503,
      url,
      message: 'shard 3 down',
    });
    expect(err.message).toContain('shard 3 down. Increase the maxRetries');
  });

  test('401 with a message override keeps the override', () => {
    const err = new PineconeAuthorizationError(
      { status: 401, url, message: 'server text' },
      'Service-account credentials were rejected.',
    );
    expect(err.message).toBe('Service-account credentials were rejected.');
  });

  test.each([
    400, 401, 402, 403, 404, 405, 409, 412, 413, 422, 500, 501, 502, 503, 504,
    418,
  ])('%i sets a numeric status property', (status) => {
    expect(mapHttpStatusError({ status, url })).toHaveProperty(
      'status',
      status,
    );
    expect(mapHttpStatusError({ status })).toHaveProperty('status', status);
  });

  test('a 401 with a message override still sets status', () => {
    const err = new PineconeAuthorizationError({ status: 401 }, 'override');
    expect(err.status).toBe(401);
  });

  test('all returned errors extend BasePineconeError', () => {
    const statuses = [
      400, 401, 402, 403, 404, 405, 409, 412, 422, 500, 501, 503, 418,
    ];
    for (const status of statuses) {
      const err = mapHttpStatusError({ status, url });
      expect(err).toBeInstanceOf(BasePineconeError);
    }
  });
});

describe('handleApiError', () => {
  test('converts ResponseError to the appropriate Pinecone error', async () => {
    const e = buildResponseError(400, 'bad request');
    const result = await handleApiError(e);
    expect(result).toBeInstanceOf(PineconeBadRequestError);
  });

  test('applies customMessage when provided', async () => {
    const e = buildResponseError(400, 'raw error text');
    const result = await handleApiError(e, async (_, raw) => `Custom: ${raw}`);
    expect(result.message).toBe(
      'A call to https://api.pinecone.io/test returned HTTP status 400. Custom: raw error text',
    );
  });

  test('uses response url over passed url', async () => {
    const e = buildResponseError(
      404,
      'not found',
      'https://api.pinecone.io/response-url',
    );
    const result = await handleApiError(
      e,
      undefined,
      'https://api.pinecone.io/fallback-url',
    );
    expect(result.message).toContain('response-url');
  });

  test('falls back to passed url when response url is empty', async () => {
    const e = buildResponseError(404, 'not found', '');
    const result = await handleApiError(
      e,
      undefined,
      'https://api.pinecone.io/fallback-url',
    );
    expect(result.message).toContain('fallback-url');
  });

  test('passes through an existing BasePineconeError unchanged', async () => {
    const original = new PineconeBadRequestError({
      status: 400,
      message: 'already mapped',
    });
    const result = await handleApiError(original);
    expect(result).toBe(original);
  });

  test('passes through PineconeConnectionError unchanged', async () => {
    const original = new PineconeConnectionError(new Error('network failure'));
    const result = await handleApiError(original);
    expect(result).toBe(original);
  });

  test.each([
    ['undici', new TypeError('fetch failed')],
    ['Chromium', new TypeError('Failed to fetch')],
    [
      'Firefox',
      new TypeError('NetworkError when attempting to fetch resource.'),
    ],
    ['Safari', new TypeError('Load failed')],
    [
      'generated runtime',
      Object.assign(new Error('x'), { name: 'FetchError' }),
    ],
    ['abort', Object.assign(new Error('aborted'), { name: 'AbortError' })],
    ['socket', Object.assign(new Error('reset'), { code: 'ECONNRESET' })],
    [
      'socket cause',
      new Error('wrapped', {
        cause: Object.assign(new Error('refused'), { code: 'ECONNREFUSED' }),
      }),
    ],
  ])(
    'wraps a %s transport failure in PineconeConnectionError',
    async (_, e) => {
      const result = await handleApiError(e);
      expect(result).toBeInstanceOf(PineconeConnectionError);
      expect((result as PineconeConnectionError).cause).toBe(e);
    },
  );

  test.each([
    ['a decoder error', new Error('No variant of X exists')],
    ['malformed JSON', new SyntaxError('Unexpected end of JSON input')],
    [
      'a missing field',
      new TypeError("Cannot read properties of undefined (reading 'map')"),
    ],
  ])('reports %s as PineconeResponseParsingError', async (_, e) => {
    const result = await handleApiError(
      e,
      async (_, raw) => `Error listing indexes: ${raw}`,
      'https://api.pinecone.io/indexes',
    );
    expect(result).toBeInstanceOf(PineconeResponseParsingError);
    expect(result).toBeInstanceOf(PineconeUnexpectedResponseError);
    expect(result).not.toBeInstanceOf(PineconeConnectionError);
    expect(result.name).toBe('PineconeResponseParsingError');
    expect(result.message).toBe(
      `Error listing indexes: Pinecone returned a response from https://api.pinecone.io/indexes that the SDK could not decode: ${e.message}`,
    );
    expect((result as PineconeResponseParsingError).cause).toBe(e);
  });

  test('reports a decode failure without operation context', async () => {
    const e = new SyntaxError('Unexpected token <');
    const result = await handleApiError(e);
    expect(result.message).toBe(
      'Pinecone returned a response that the SDK could not decode: Unexpected token <',
    );
  });

  test('maps a generated RequiredError to PineconeArgumentError', async () => {
    const e = Object.assign(new Error('Required parameter indexName'), {
      name: 'RequiredError',
    });
    const result = await handleApiError(e);
    expect(result).toBeInstanceOf(PineconeArgumentError);
    expect(result.message).toBe('Required parameter indexName');
  });

  test('handleTransportError wraps fetch failures and passes Pinecone errors', () => {
    const e = new Error('custom fetchApi failure');
    const wrapped = handleTransportError(e, 'https://h.io/x');
    expect(wrapped).toBeInstanceOf(PineconeConnectionError);
    expect(wrapped.message).toContain('while calling https://h.io/x');
    const original = new PineconeConnectionError(e);
    expect(handleTransportError(original)).toBe(original);
  });

  test('does not re-wrap a PineconeBadRequestError as PineconeConnectionError', async () => {
    const badRequest = new PineconeBadRequestError({
      status: 400,
      message: 'invalid',
    });
    const result = await handleApiError(badRequest);
    expect(result).toBeInstanceOf(PineconeBadRequestError);
    expect(result).not.toBeInstanceOf(PineconeConnectionError);
  });

  test('resolves (rather than rejects) an unmapped status, same as every mapped status', async () => {
    const e = buildResponseError(418, "I'm a teapot");
    const result = await handleApiError(e);
    expect(result).toBeInstanceOf(PineconeUnmappedHttpError);
  });
});
