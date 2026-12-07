import { X_PINECONE_API_VERSION } from '../pinecone-generated-ts-fetch/db_control';

/** @internal */
export interface IncompatibleResource {
  minimumApiVersion: string | null;
  previewApiVersion: string | null;
  message: string;
}

/** @internal */
export type IncompatibleResourceKind =
  'indexes' | 'collections' | 'backups' | 'restore jobs' | 'backup schedules';

/** @internal */
export const SUPPRESS_INCOMPATIBLE_WARNING_ENV =
  'PINECONE_SUPPRESS_INCOMPATIBLE_WARNING';

const warnedKinds = new Set<IncompatibleResourceKind>();

/** @internal */
export const resetIncompatibleResourceWarnings = (): void => {
  warnedKinds.clear();
};

const warningSuppressed = (): boolean => {
  try {
    return (
      typeof process !== 'undefined' &&
      !!process?.env?.[SUPPRESS_INCOMPATIBLE_WARNING_ENV]
    );
  } catch {
    return false;
  }
};

// Backups, restore jobs and schedules have no name; their entries carry an ID.
const IDENTIFIERS: Record<IncompatibleResourceKind, string> = {
  indexes: 'names',
  collections: 'names',
  backups: 'backup IDs',
  'restore jobs': 'restore job IDs',
  'backup schedules': 'schedule IDs',
};

/** @internal */
export const incompatibleWarningMessage = (
  kind: IncompatibleResourceKind,
  field: string,
): string =>
  `Pinecone: this project has ${kind} that API version ${X_PINECONE_API_VERSION} ` +
  `cannot represent. They are not included in list results; their ${IDENTIFIERS[kind]} ` +
  `are in the \`${field}\` field of the result. Upgrade @pinecone-database/pinecone to ` +
  `work with them. Set ${SUPPRESS_INCOMPATIBLE_WARNING_ENV}=1 to silence this warning.`;

// Suppression is read on every call, before the kind counts as warned, so
// unsetting the variable later still lets the first warning through.
const warnOnce = (kind: IncompatibleResourceKind, field: string): void => {
  if (warnedKinds.has(kind) || warningSuppressed()) return;
  warnedKinds.add(kind);
  console.warn(incompatibleWarningMessage(kind, field));
};

const asText = (value: unknown): string | null =>
  typeof value === 'string' ? value : null;

// The generated decoder maps fields by name, so a missing field arrives as
// `undefined` and a malformed entry can be any JSON value.
const normalizeEntry = (
  entry: unknown,
  idField: string,
): IncompatibleResource & Record<string, unknown> => {
  const raw = (
    entry !== null && typeof entry === 'object' ? entry : {}
  ) as Record<string, unknown>;
  return {
    ...raw,
    [idField]: String(raw[idField] ?? ''),
    minimumApiVersion: asText(raw.minimumApiVersion),
    previewApiVersion: asText(raw.previewApiVersion),
    message: asText(raw.message) ?? '',
  };
};

const NAMES_SHOWN = 10;

/** @internal */
export const describeIncompatible = (
  entries: ReadonlyArray<Record<string, unknown>>,
  idField: string,
): string => {
  if (entries.length === 0) return '';
  const names = entries
    .slice(0, NAMES_SHOWN)
    .map((entry) => JSON.stringify(String(entry[idField] ?? '')));
  const more =
    entries.length > NAMES_SHOWN
      ? `, …${entries.length - NAMES_SHOWN} more`
      : '';
  return `+${entries.length} incompatible: ${names.join(', ')}${more}`;
};

const INSPECT = Symbol.for('nodejs.util.inspect.custom');

type Inspect = (value: unknown, options?: unknown) => string;

/** @internal */
export interface IncompatibleListSpec {
  label: string;
  kind: IncompatibleResourceKind;
  itemsField: string;
  incompatibleField: string;
  idField: 'name' | 'backupId' | 'restoreJobId' | 'scheduleId';
}

/**
 * Normalizes a list response's incompatible entries to an array (empty when
 * the server sent none), warns once per resource kind when any are present,
 * and installs non-enumerable `toString` and Node `inspect` hooks that show
 * them. Printing never throws.
 * @internal
 */
export function withIncompatibleResources<T extends object>(
  list: T,
  spec: IncompatibleListSpec,
): T {
  const record = list as Record<string, unknown>;
  const rawEntries = record[spec.incompatibleField];
  const entries = Array.isArray(rawEntries)
    ? rawEntries.map((entry) => normalizeEntry(entry, spec.idField))
    : [];
  record[spec.incompatibleField] = entries;

  if (entries.length > 0) {
    warnOnce(spec.kind, spec.incompatibleField);
  }

  const summary = (): string => {
    try {
      const current = record[spec.incompatibleField];
      const shown = Array.isArray(current)
        ? current.map((entry) => normalizeEntry(entry, spec.idField))
        : [];
      const items = record[spec.itemsField];
      const count = Array.isArray(items) ? items.length : 0;
      const extra = describeIncompatible(shown, spec.idField);
      return `${spec.label}(${count} ${spec.kind}${extra ? `, ${extra}` : ''})`;
    } catch {
      return spec.label;
    }
  };

  Object.defineProperty(list, 'toString', {
    configurable: true,
    enumerable: false,
    writable: true,
    value: summary,
  });
  Object.defineProperty(list, INSPECT, {
    configurable: true,
    enumerable: false,
    writable: true,
    value: (_depth: number, options: unknown, inspect?: Inspect) => {
      const header = summary();
      if (typeof inspect !== 'function') return header;
      try {
        return `${header} ${inspect({ ...record }, options)}`;
      } catch {
        return header;
      }
    },
  });
  return list;
}
