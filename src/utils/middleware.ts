import { withoutContentType } from './additionalHeaders';
import {
  HTTPHeaders,
  Middleware,
  ResponseError,
} from '../pinecone-generated-ts-fetch/db_control';
import { handleApiError, PineconeMaxRetriesExceededError } from '../errors';
import { handleTransportError } from '../errors/handling';
import { assertRequestPathIsAddressable } from './requestPath';

const toHeaderRecord = (existing: RequestInit['headers']): HTTPHeaders => {
  if (!existing) {
    return {};
  }
  if (Array.isArray(existing)) {
    return Object.fromEntries(existing);
  }
  if (typeof Headers !== 'undefined' && existing instanceof Headers) {
    const record: HTTPHeaders = {};
    existing.forEach((value, name) => {
      record[name] = value;
    });
    return record;
  }
  return { ...(existing as HTTPHeaders) };
};

const mergeHeaders = (
  existing: RequestInit['headers'],
  additionalHeaders: HTTPHeaders,
): HTTPHeaders => {
  const base = toHeaderRecord(existing);
  return { ...base, ...withoutContentType(additionalHeaders) };
};

const additionalHeadersMiddleware = (
  additionalHeaders: HTTPHeaders,
): Middleware => ({
  pre: async ({ url, init }) => ({
    url,
    init: { ...init, headers: mergeHeaders(init.headers, additionalHeaders) },
  }),
});

/**
 * Creates middleware for path safety, header precedence, debug, and error handling.
 *
 * Middleware execution order:
 * 1. Path safety - rejects a request that would resolve to a different route
 * 2. Additional-headers middleware (if any) - applies configured headers last
 * 3. Debug middleware (if enabled) - logs requests/responses
 * 4. Error handling middleware - converts ResponseError to proper Pinecone error types
 *
 * @param additionalHeaders - Headers configured on the client, applied after a generated
 * operation's own headers. Matching is case-sensitive, so an entry keyed exactly
 * `X-Pinecone-Api-Version` takes precedence over the SDK's pinned version. `Content-Type`
 * is the one exception: the body is already encoded by the time these are applied, so the
 * operation's own value stands regardless of the caller's header casing.
 * @returns Array of middleware objects
 */
export const createMiddlewareArray = (
  additionalHeaders?: HTTPHeaders | null,
): Middleware[] => {
  const headerMiddleware: Middleware[] =
    additionalHeaders && Object.keys(additionalHeaders).length > 0
      ? [additionalHeadersMiddleware({ ...additionalHeaders })]
      : [];
  const debugMiddleware: Middleware[] = [];

  const chalk = (str, color) => {
    const colors = {
      blue: '\x1b[34m',
      red: '\x1b[31m',
      green: '\x1b[32m',
      yellow: '\x1b[33m',
    };

    return colors[color] + str + '\x1b[39m';
  };

  /**
   * Enable the `PINECONE_DEBUG` environment variable to print the request and
   * response bodies for each request.
   *
   * Api-Key and Authorization headers will be redacted regardless of casing.
   */
  if (
    typeof process !== 'undefined' &&
    process &&
    process.env &&
    process.env.PINECONE_DEBUG
  ) {
    const debugLogMiddleware = {
      pre: async (context) => {
        console.debug(
          chalk(`>>> Request: ${context.init.method} ${context.url}`, 'blue'),
        );

        // Headers normalizes records, tuples, and Headers instances, including
        // differently cased duplicates. Only redact the copy used for logging.
        const headers: Record<string, string> = Object.create(null);
        new Headers(context.init.headers).forEach((value, name) => {
          headers[name] =
            name === 'api-key' || name === 'authorization'
              ? '***REDACTED***'
              : value;
        });
        console.debug(chalk(`>>> Headers: ${JSON.stringify(headers)}`, 'blue'));

        if (context.init.body) {
          console.debug(chalk(`>>> Body: ${context.init.body}`, 'blue'));
        }
        console.debug('');
      },

      post: async (context) => {
        console.debug(chalk(`<<< Status: ${context.response.status}`, 'green'));
        console.debug(
          chalk(`<<< Body: ${await context.response.text()}`, 'green'),
        );
        console.debug('');
      },
    };

    debugMiddleware.push(debugLogMiddleware);
  }

  /**
   * Enable the `PINECONE_DEBUG_CURL` environment variable to print the equivalent
   * curl commands for each request. Authentication headers reference
   * `$PINECONE_API_KEY`. For bearer authentication, export the access token
   * under that variable before running the command.
   *
   * Request bodies are printed as-is.
   */
  if (
    typeof process !== 'undefined' &&
    process &&
    process.env &&
    process.env.PINECONE_DEBUG_CURL
  ) {
    const debugCurlMiddleware = {
      post: async (context) => {
        const sent = new Headers(context.init.headers);
        const parts: string[] = [];
        if (sent.has('api-key') || !sent.has('authorization')) {
          parts.push('-H "Api-Key: $PINECONE_API_KEY"');
        }
        if (sent.has('authorization')) {
          parts.push('-H "Authorization: Bearer $PINECONE_API_KEY"');
        }
        const contentType = sent.get('content-type');
        if (contentType) {
          parts.push(`-H "Content-Type: ${contentType}"`);
        }
        const headers = parts.join(' ');
        const cmd = `curl -X ${context.init.method} ${context.url} ${headers} ${
          context.init.body ? `-d '${context.init.body}'` : ''
        }`;
        console.debug(chalk(cmd, 'red'));
        console.debug('');
      },
    };
    debugMiddleware.push(debugCurlMiddleware);
  }

  return [
    {
      pre: async (context) => {
        assertRequestPathIsAddressable(context.url);
      },
    },
    ...headerMiddleware,
    ...debugMiddleware,
    // Error handling middleware - converts ResponseErrors to proper Pinecone error types
    {
      onError: async (context) => {
        // Pass through PineconeMaxRetriesExceededError without conversion
        if (context.error instanceof PineconeMaxRetriesExceededError) {
          throw context.error;
        }

        throw handleTransportError(context.error, context.url);
      },

      post: async (context) => {
        const { response } = context;

        // Success: return 2xx responses as-is
        if (response.status >= 200 && response.status < 300) {
          return response;
        }

        // Non-2xx responses: convert to proper Pinecone error
        const err = await handleApiError(
          new ResponseError(response, 'Response returned an error'),
          undefined,
          context.url,
        );
        throw err;
      },
    },
  ];
};
