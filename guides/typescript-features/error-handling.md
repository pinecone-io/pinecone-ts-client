# Error Handling

The Pinecone TypeScript SDK provides a hierarchy of error classes to help you handle different failure scenarios appropriately. All custom errors extend `Errors.BasePineconeError`.

For more information on error handling in production, see [Error handling](https://docs.pinecone.io/guides/production/error-handling).

## Importing error classes

The error classes are not top-level exports. They are grouped under a single `Errors` namespace, which _is_ a top-level export of the package:

```typescript
import { Errors } from '@pinecone-database/pinecone';

function isNotFound(error: unknown): boolean {
  return error instanceof Errors.PineconeNotFoundError;
}
```

Every class listed below is reached through that namespace, for example `Errors.PineconeNotFoundError`. The examples in this guide follow that convention.

Note also that under TypeScript's `strict` mode a `catch (error)` binding has type `unknown`, so you cannot read `error.message` or `error.name` until you have narrowed the type. An `instanceof` check against one of these classes performs that narrowing, which is why every example below reads error properties only inside an `instanceof` branch.

## Error class hierarchy

The SDK includes the following error classes, all reachable as `Errors.<ClassName>`:

### HTTP Errors

Every HTTP error the classes below name extends **`PineconeApiError`**, which carries the HTTP status and the API's error code, reason, and details. See [API error code, reason, and details](#api-error-code-reason-and-details). A 5xx that persists through the client's retries raises `PineconeMaxRetriesExceededError` instead, which is not a `PineconeApiError` but repeats the last response's `status`, `code`, `reason`, and `details`; see [Retry strategies](#retry-strategies).

- **`PineconeBadRequestError`** (400, 403) - Invalid request parameters or insufficient quota. A 400 whose `code` is `FAILED_PRECONDITION`, such as deleting a namespace that an alias points at, also raises this class
- **`PineconeAuthorizationError`** (401) - Invalid or missing API key
- **`PineconePaymentRequiredError`** (402) - Billing problem, such as quota exhaustion or a declined card
- **`PineconeNotFoundError`** (404) - Resource not found
- **`PineconeMethodNotAllowedError`** (405) - HTTP method not supported for this endpoint
- **`PineconeConflictError`** (409) - Resource already exists
- **`PineconeFailedPreconditionError`** (412) - A precondition the request depended on no longer holds
- **`PineconePayloadTooLargeError`** (413) - Request exceeded a size limit, such as the 96-document limit for integrated embedding
- **`PineconeUnprocessableEntityError`** (422) - Request was well-formed but semantically invalid
- **`PineconeInternalServerError`** (500) - Pinecone server error
- **`PineconeNotImplementedError`** (501) - Feature not available on your plan
- **`PineconeUnavailableError`** (503) - Service temporarily unavailable
- **`PineconeUnmappedHttpError`** - Unexpected HTTP error

Each HTTP error has a numeric `status` property holding the response's HTTP status. Its message includes the server's own message, when the response has one. Most messages also name the request URL and the status, so a 400 reads `A call to <url> returned HTTP status 400. <server message>`.

### Configuration Errors

- **`PineconeConfigurationError`** - Invalid client configuration
- **`PineconeEnvironmentVarsNotSupportedError`** - Environment variable issue
- **`PineconeUnableToResolveHostError`** - Cannot resolve index host
- **`PineconeUnexpectedResponseError`** - Pinecone returned a response the SDK could not interpret
- **`PineconeResponseParsingError`** - A subclass of `PineconeUnexpectedResponseError`: the request completed, but its response body could not be decoded. This is not a network problem, and the request may have taken effect

### Request Errors

- **`PineconeConnectionError`** - The request never got a complete response (network failure, a connection dropped while the response body was being read, or an outage)
- **`PineconeRequestError`** - General request failure
- **`PineconeMaxRetriesExceededError`** - A 5xx response or transient failure persisted through every retry

### Validation Errors

- **`PineconeArgumentError`** - Invalid function arguments

## Catching specific error types

Catch and handle specific errors to implement appropriate recovery strategies:

```typescript
import { Pinecone, Errors } from '@pinecone-database/pinecone';

async function handleSpecificErrors() {
  const pc = new Pinecone({ apiKey: 'YOUR_API_KEY' });

  try {
    const indexModel = await pc.indexes.describe('my-index');
    const index = pc.index({ host: indexModel.host });
    const results = await index.query({
      vector: [0.1, 0.2, 0.3],
      topK: 10,
    });
    console.log(results);
  } catch (error) {
    if (error instanceof Errors.PineconeAuthorizationError) {
      console.error('Invalid API key. Please check your credentials.');
      // Prompt user to update API key
    } else if (error instanceof Errors.PineconeNotFoundError) {
      console.error('Index not found. Please create the index first.');
      // Create the index or use different index name
    } else if (error instanceof Errors.PineconeConnectionError) {
      console.error('Connection failed. Retrying...');
      // Implement retry logic
    } else if (error instanceof Errors.PineconeBadRequestError) {
      console.error('Invalid request parameters:', error.message);
      // Fix request parameters
    } else {
      console.error('Unexpected error:', error);
      throw error; // Re-throw if unhandled
    }
  }
}

handleSpecificErrors();
```

## Error properties

All Pinecone errors include helpful properties:

```typescript
import { Pinecone, Errors } from '@pinecone-database/pinecone';

async function examineErrorProperties() {
  const pc = new Pinecone({ apiKey: 'INVALID_KEY' });

  try {
    await pc.indexes.list();
  } catch (error) {
    if (error instanceof Errors.BasePineconeError) {
      console.error('Error name:', error.name);
      console.error('Error message:', error.message);
      console.error('Error stack:', error.stack);

      // Access the cause if the error was wrapped
      if (error.cause) {
        console.error('Underlying cause:', error.cause);
      }
    }
  }
}

examineErrorProperties();
```

## API error code, reason, and details

An error built from an API response is a `PineconeApiError`. It carries the HTTP status and the `error` object from the response body as flat properties:

| Property  | Type                                   | Description                                                                                                                                                                                                                                        |
| --------- | -------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `status`  | `number`                               | The response's HTTP status, such as `400` or `429`. Use it to tell apart statuses that share a class, such as 400 and 403.                                                                                                                         |
| `code`    | `string \| undefined`                  | The API's error code, such as `INVALID_ARGUMENT` or `NOT_FOUND`. This is not the HTTP status.                                                                                                                                                      |
| `reason`  | `string \| undefined`                  | The exact cause, such as `FIELD_VALUE_OUT_OF_RANGE`, when the API names one. Sent for some errors: on control-plane errors at this SDK's API version, and on vector, namespace, and bulk import errors even when an earlier API version is pinned. |
| `details` | `Record<string, unknown> \| undefined` | Machine-readable facts that go with `reason`, such as the field path and the allowed range.                                                                                                                                                        |

`details` is kept only when the response sends a JSON object; any other shape reads `undefined`.

The SDK preserves the API's snake_case keys in `details`. For example, a `RESOURCE_INCOMPATIBLE_WITH_API_VERSION` error can carry `details.minimum_api_version`. The matching entry in a list's `incompatibleIndexes` uses `minimumApiVersion`.

Vector, namespace, and bulk import operations answer with a `google.rpc.Status` body (a numeric gRPC `code`, a `message`, and a `details` list) instead of an `error` object. For those, `code` is the gRPC code's name, such as `ALREADY_EXISTS` for 6 or `FAILED_PRECONDITION` for 9, and `reason` and `details` are the `reason` and `metadata` of the list's first `google.rpc.ErrorInfo` entry. For example, `index.namespaces.create` with a name an alias already holds raises `PineconeConflictError` with `reason` `NAME_IN_USE_BY_ALIAS`, and `index.namespaces.delete` on a namespace an alias points at raises `PineconeBadRequestError` with `status` 400, `code` `FAILED_PRECONDITION`, and `reason` `NAMESPACE_TARGETED_BY_ALIAS`. The class follows the HTTP status, not `code`.

Each of `code`, `reason`, and `details` is `undefined` when the response doesn't carry it. A `reason` that `Errors.ErrorReason` doesn't list still arrives as a plain string, because the API can add reasons at any time, so treat an unknown reason as if there were none and act on `code`.

```typescript
import { Pinecone, Errors } from '@pinecone-database/pinecone';

async function describeOrExplain(name: string) {
  const pc = new Pinecone({ apiKey: 'YOUR_API_KEY' });

  try {
    return await pc.indexes.describe(name);
  } catch (error) {
    if (
      error instanceof Errors.PineconeApiError &&
      error.reason === Errors.ErrorReason.RESOURCE_INCOMPATIBLE_WITH_API_VERSION
    ) {
      console.error(
        `Index ${name} needs a newer SDK. Minimum API version:`,
        error.details?.minimum_api_version,
      );
    } else if (error instanceof Errors.PineconeApiError) {
      console.error(error.code, error.reason, error.details);
    }
    throw error;
  }
}
```

`String(error)` and Node's `console.error(error)` include whichever of `code`, `reason`, and `details` are set, and `JSON.stringify(error)` also includes `status`. For example:

```
PineconeBadRequestError: ... (code: INVALID_ARGUMENT, reason: FIELD_VALUE_OUT_OF_RANGE, details: {"field_path":"schema.fields.embedding.dimension","minimum":1,"actual_value":0})
```

## Retry strategies

Implement retry logic for transient failures. A client with the default `maxRetries` already retries 5xx responses, then raises `Errors.PineconeMaxRetriesExceededError` with the last response's error as its `cause`. A client with `maxRetries: 0` raises the 5xx status class directly. Check for both:

```typescript
import { Pinecone, Errors } from '@pinecone-database/pinecone';

function isServerError(error: unknown): boolean {
  return (
    error instanceof Errors.PineconeInternalServerError ||
    error instanceof Errors.PineconeNotImplementedError ||
    error instanceof Errors.PineconeUnavailableError ||
    (error instanceof Errors.PineconeUnmappedHttpError && error.status >= 500)
  );
}

async function retryableOperation<T>(
  operation: () => Promise<T>,
  maxRetries: number = 3,
): Promise<T> {
  let lastError: Error;

  for (let attempt = 0; attempt < maxRetries; attempt++) {
    try {
      return await operation();
    } catch (error) {
      lastError = error as Error;

      // Only retry on transient errors
      const isRetryable =
        error instanceof Errors.PineconeConnectionError ||
        isServerError(error) ||
        (error instanceof Errors.PineconeMaxRetriesExceededError &&
          isServerError(error.cause));

      if (isRetryable && attempt < maxRetries - 1) {
        const delay = Math.pow(2, attempt) * 1000; // Exponential backoff
        console.log(`Attempt ${attempt + 1} failed. Retrying in ${delay}ms...`);
        await new Promise((resolve) => setTimeout(resolve, delay));
      } else {
        throw error;
      }
    }
  }

  throw lastError!;
}

// Usage
async function queryWithRetry() {
  const pc = new Pinecone({ apiKey: 'YOUR_API_KEY' });
  const indexModel = await pc.indexes.describe('my-index');
  const index = pc.index({ host: indexModel.host });

  const results = await retryableOperation(() =>
    index.query({
      vector: [0.1, 0.2, 0.3],
      topK: 10,
    }),
  );

  return results;
}

queryWithRetry();
```

## Built-in retry configuration

The Pinecone client supports automatic retries for certain operations. Configure this when creating the client:

```typescript
import { Pinecone } from '@pinecone-database/pinecone';

const pc = new Pinecone({
  apiKey: 'YOUR_API_KEY',
  maxRetries: 5, // Retry up to 5 times (default is 3)
});

// Operations like upsert, update, and configureIndex will automatically retry
const indexModel = await pc.indexes.describe('my-index');
const index = pc.index({ host: indexModel.host });
await index.upsert({
  records: [{ id: '1', values: [0.1, 0.2, 0.3] }],
});
```

The client retries 5xx responses. Which error you get when a 5xx persists depends on `maxRetries`:

- With `maxRetries: 0` nothing is retried, so the response raises its status class: `Errors.PineconeInternalServerError` for 500, `Errors.PineconeNotImplementedError` for 501, `Errors.PineconeUnavailableError` for 503, and `Errors.PineconeUnmappedHttpError` for other 5xx statuses. The message carries the status, the request URL and the server's message, followed by `Body:` and the raw response body when the body holds more than that message.
- When retries run out, the client raises `Errors.PineconeMaxRetriesExceededError`. Its message names the last status and the server's message, its `status` property holds that status, and its `cause` holds the status class error for that last response. Its `code`, `reason`, and `details` repeat the cause's, so a handler reads them the same way whatever `maxRetries` is.

```typescript
import { Pinecone, Errors } from '@pinecone-database/pinecone';

const pc = new Pinecone({ apiKey: 'YOUR_API_KEY' });

try {
  await pc.indexes.describe('my-index');
} catch (error) {
  if (error instanceof Errors.PineconeMaxRetriesExceededError) {
    const lastError = error.cause;
    if (lastError instanceof Errors.PineconeUnavailableError) {
      console.error('Pinecone is unavailable:', lastError.message);
    }
  }
}
```

## Validation errors

`Errors.PineconeArgumentError` is thrown when arguments fail the client's runtime validation. Many of those same mistakes are also caught by the type system before the code ever runs, so the example below has to defeat the compiler deliberately in order to reach the runtime check. Keep the runtime handler for arguments that TypeScript cannot see, such as records assembled from JSON or from a JavaScript caller.

```typescript
import { Pinecone, Errors } from '@pinecone-database/pinecone';

async function handleValidationErrors() {
  const pc = new Pinecone({ apiKey: 'YOUR_API_KEY' });
  const indexModel = await pc.indexes.describe('my-index');
  const index = pc.index({ host: indexModel.host });

  try {
    // Missing required 'id' field
    await index.upsert({
      records: [
        // @ts-expect-error - missing id
        {
          values: [0.1, 0.2, 0.3],
        },
      ],
    });
  } catch (error) {
    if (error instanceof Errors.PineconeArgumentError) {
      console.error('Invalid arguments:', error.message);
      // Fix the arguments and retry
    }
  }
}

handleValidationErrors();
```

## Complete error handling example

Here's a comprehensive example showing robust error handling:

```typescript
import { Pinecone, Errors } from '@pinecone-database/pinecone';

async function robustIndexOperation() {
  const pc = new Pinecone({ apiKey: 'YOUR_API_KEY', maxRetries: 3 });

  try {
    // Try to create an index
    await pc.indexes.create({
      name: 'my-index',
      dimension: 1536,
      spec: {
        serverless: {
          cloud: 'aws',
          region: 'us-east-1',
        },
      },
      suppressConflicts: true, // Don't throw if index exists
    });

    const indexModel = await pc.indexes.describe('my-index');
    const index = pc.index({ host: indexModel.host });

    // Perform operations with proper error handling
    const results = await index.query({
      vector: [0.1, 0.2, 0.3],
      topK: 10,
    });

    return results;
  } catch (error) {
    if (error instanceof Errors.PineconeAuthorizationError) {
      console.error('Authentication failed. Check your API key.');
      process.exit(1);
    } else if (error instanceof Errors.PineconeNotFoundError) {
      console.error('Resource not found.');
      // Could create the resource here
    } else if (error instanceof Errors.PineconeConnectionError) {
      console.error('Connection failed. Check your network.');
      // Could retry or use fallback
    } else if (error instanceof Errors.PineconeBadRequestError) {
      console.error('Invalid request:', error.message);
      // Fix request parameters
    } else if (error instanceof Errors.PineconeConflictError) {
      console.log('Resource already exists, continuing...');
      // Not necessarily an error
    } else if (error instanceof Errors.BasePineconeError) {
      console.error('Pinecone error:', error.message);
      throw error;
    } else {
      console.error('Unexpected error:', error);
      throw error;
    }
  }
}

robustIndexOperation();
```

## Logging and debugging

Enable debug logging to troubleshoot issues:

```typescript
import { Pinecone } from '@pinecone-database/pinecone';

// Set environment variable for debug logging
process.env.PINECONE_DEBUG = 'true';

const pc = new Pinecone({ apiKey: 'YOUR_API_KEY' });

// Operations will now log detailed information
await pc.indexes.list();
```

You can also enable CURL command logging:

```typescript
// Log equivalent CURL commands for all requests
process.env.PINECONE_DEBUG_CURL = 'true';
```

The printed commands never contain your API key. They reference the shell
variable instead (`-H "Api-Key: $PINECONE_API_KEY"`), so a pasted command runs
in any shell where `PINECONE_API_KEY` is exported.

`AdminClient` requests authenticate with a bearer token, so their commands reference
`-H "Authorization: Bearer $PINECONE_API_KEY"`. Export an access token as
`PINECONE_API_KEY` before running one. Request bodies are printed as-is.

## Best practices

1. **Catch specific errors**: Handle different error types appropriately
2. **Retry transient failures**: Implement exponential backoff for connection errors
3. **Use suppressConflicts**: For idempotent operations like `pc.indexes.create`
4. **Log errors**: Log errors with context for debugging
5. **Wrap errors**: When wrapping errors, preserve the original cause
6. **Check status page**: For 500/503 errors, check [status.pinecone.io](https://status.pinecone.io/)
7. **Validate early**: Catch validation errors before making API calls

## Error recovery patterns

### Create index with fallback

```typescript
import { Pinecone, Errors } from '@pinecone-database/pinecone';

async function createOrUseExisting(name: string) {
  const pc = new Pinecone({ apiKey: 'YOUR_API_KEY' });

  try {
    await pc.indexes.create({
      name,
      dimension: 1536,
      spec: {
        serverless: {
          cloud: 'aws',
          region: 'us-east-1',
        },
      },
    });
    console.log('Index created successfully');
  } catch (error) {
    if (error instanceof Errors.PineconeConflictError) {
      console.log('Index already exists, using existing index');
    } else {
      throw error;
    }
  }

  return pc.index({ name });
}
```

### Graceful degradation

```typescript
import { Pinecone, Errors } from '@pinecone-database/pinecone';

async function queryWithFallback() {
  const pc = new Pinecone({ apiKey: 'YOUR_API_KEY' });
  const indexModel = await pc.indexes.describe('my-index');
  const index = pc.index({ host: indexModel.host });

  try {
    const results = await index.query({
      vector: [0.1, 0.2, 0.3],
      topK: 10,
    });
    return results;
  } catch (error) {
    if (error instanceof Errors.PineconeConnectionError) {
      console.warn('Pinecone unavailable, using cached results');
      // Return cached results or empty response
      return { matches: [], namespace: '', usage: { readUnits: 0 } };
    }
    throw error;
  }
}
```

For more information on async patterns, see [Async Patterns](./async-patterns.md).
