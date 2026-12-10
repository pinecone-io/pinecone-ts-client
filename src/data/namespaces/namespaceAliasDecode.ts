import {
  ListNamespaceAliasesResult,
  ListNamespaceAliasesResultFromJSON,
  NamespaceAliasDescription,
  NamespaceAliasDescriptionFromJSON,
} from '../../pinecone-generated-ts-fetch/db_data';
import type { ApiResponse } from '../../pinecone-generated-ts-fetch/db_data';
import { handleApiError, PineconeResponseParsingError } from '../../errors';

// The generated decoders turn a null timestamp into 1970-01-01 and a missing
// one into an Invalid Date, and pass a missing total_count through as
// undefined. The spec marks all three required, so the raw JSON is checked
// before it is decoded.

const readJson = async (
  operation: string,
  response: ApiResponse<unknown>,
): Promise<unknown> => {
  try {
    return await response.raw.json();
  } catch (e) {
    throw await handleApiError(
      e,
      async () => `${operation}: the response body is not valid JSON.`,
      response.raw.url,
    );
  }
};

const checkDescription = (operation: string, json: unknown) => {
  if (typeof json !== 'object' || json === null) {
    throw new PineconeResponseParsingError(
      `${operation}: the response does not contain a namespace alias description.`,
    );
  }
  for (const field of ['created_at', 'updated_at']) {
    const value = (json as Record<string, unknown>)[field];
    if (typeof value !== 'string' || Number.isNaN(Date.parse(value))) {
      throw new PineconeResponseParsingError(
        `${operation}: the response is missing a valid \`${field}\` timestamp.`,
      );
    }
  }
};

export const decodeAliasDescription = async (
  operation: string,
  response: ApiResponse<NamespaceAliasDescription>,
): Promise<NamespaceAliasDescription> => {
  const json = await readJson(operation, response);
  checkDescription(operation, json);
  return NamespaceAliasDescriptionFromJSON(json);
};

export const decodeAliasList = async (
  operation: string,
  response: ApiResponse<ListNamespaceAliasesResult>,
): Promise<ListNamespaceAliasesResult> => {
  const json = await readJson(operation, response);
  const body = (json ?? {}) as Record<string, unknown>;
  if (typeof body.total_count !== 'number') {
    throw new PineconeResponseParsingError(
      `${operation}: the response is missing the required \`total_count\` field.`,
    );
  }
  const aliases = body.namespace_aliases;
  if (aliases !== undefined) {
    if (!Array.isArray(aliases)) {
      throw new PineconeResponseParsingError(
        `${operation}: \`namespace_aliases\` in the response is not a list.`,
      );
    }
    aliases.forEach((alias) => checkDescription(operation, alias));
  }
  return ListNamespaceAliasesResultFromJSON(json);
};
