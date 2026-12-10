import { PineconeArgumentError } from '../errors';

/** @internal */
export type JsonValueCheckOptions = {
  refuseUndefinedProperties: boolean;
  refuseDates: boolean;
};

const describe = (value: unknown): string => {
  if (value === undefined) return 'undefined';
  if (typeof value === 'number') return String(value);
  if (typeof value === 'function') return 'a function';
  if (typeof value === 'symbol') return 'a Symbol';
  if (typeof value === 'bigint') return 'a BigInt';
  if (value instanceof Map) return 'a Map';
  if (value instanceof Set) return 'a Set';
  if (value !== null && typeof value === 'object') {
    const name = Object.getPrototypeOf(value)?.constructor?.name;
    return typeof name === 'string' && name !== '' ? `a ${name}` : 'an object';
  }
  return typeof value;
};

// `JSON.stringify` sends these as `{}` or as an object keyed by index, losing
// their contents. Other objects, including class instances, are sent by their
// own enumerable properties, so they are walked like plain objects.
const isLossyBuiltIn = (value: object): boolean =>
  value instanceof Map ||
  value instanceof Set ||
  value instanceof RegExp ||
  value instanceof Error ||
  value instanceof ArrayBuffer ||
  ArrayBuffer.isView(value) ||
  value instanceof Promise ||
  value instanceof WeakMap ||
  value instanceof WeakSet;

const fail = (
  path: string,
  value: unknown,
  methodName: string,
  hint: string,
): never => {
  throw new PineconeArgumentError(
    `\`${path}\` is ${describe(value)} in ${methodName}, which cannot be sent as JSON. ${hint}`,
  );
};

const childPath = (path: string, key: string): string =>
  /^[A-Za-z_$][\w$]*$/.test(key)
    ? `${path}.${key}`
    : `${path}[${JSON.stringify(key)}]`;

const walk = (
  value: unknown,
  path: string,
  methodName: string,
  options: JsonValueCheckOptions,
  hint: string,
  ancestors: Set<object> = new Set(),
): void => {
  if (value === null) return;
  switch (typeof value) {
    case 'string':
    case 'boolean':
      return;
    case 'number':
      if (!Number.isFinite(value)) fail(path, value, methodName, hint);
      return;
    case 'object':
      break;
    default:
      fail(path, value, methodName, hint);
  }
  if (options.refuseDates && value instanceof Date) {
    throw new PineconeArgumentError(
      `\`${path}\` is a Date in ${methodName}, which would be stored as an ISO string. Convert it yourself, for example with \`toISOString()\` or \`getTime()\`.`,
    );
  }
  // `JSON.stringify` serializes a value with `toJSON` (such as a `Date`)
  // through that method, so its own properties are not what gets sent.
  if (typeof (value as { toJSON?: unknown }).toJSON === 'function') return;
  const node = value as object;
  if (isLossyBuiltIn(node)) fail(path, value, methodName, hint);
  // Only the objects on the current path count, so one object shared by two
  // siblings is allowed, as it serializes twice without a cycle.
  if (ancestors.has(node)) {
    throw new PineconeArgumentError(
      `\`${path}\` is a circular reference in ${methodName}, which cannot be sent as JSON. ${hint}`,
    );
  }
  ancestors.add(node);
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      const element = i in value ? value[i] : undefined;
      if (element === undefined) {
        fail(`${path}[${i}]`, element, methodName, hint);
      }
      walk(element, `${path}[${i}]`, methodName, options, hint, ancestors);
    }
  } else {
    for (const [key, child] of Object.entries(value as object)) {
      if (child === undefined && !options.refuseUndefinedProperties) continue;
      walk(child, childPath(path, key), methodName, options, hint, ancestors);
    }
  }
  ancestors.delete(node);
};

/**
 * An `undefined` operand is dropped by `JSON.stringify`, which removes its
 * condition and widens what a delete matches, so filters refuse it.
 *
 * @internal
 */
export const assertJsonFilter = (
  filter: unknown,
  argumentName: string,
  methodName: string,
): void => {
  if (filter === undefined) return;
  walk(
    filter,
    argumentName,
    methodName,
    { refuseUndefinedProperties: true, refuseDates: false },
    'Remove the condition or give it a string, number, boolean, or array value.',
  );
};

/**
 * An `undefined` property is allowed here: dropping it is the same as leaving
 * the field out, which callers rely on. A `Date` is refused because it would be
 * stored as a string, which range filters can't compare.
 *
 * @internal
 */
export const assertJsonFields = (
  fields: unknown,
  argumentName: string,
  methodName: string,
): void => {
  if (fields === undefined) return;
  walk(
    fields,
    argumentName,
    methodName,
    { refuseUndefinedProperties: false, refuseDates: true },
    'Use a string, number, boolean, null, array, or plain object value.',
  );
};

/** @internal */
export const assertFiniteValues = (
  values: ReadonlyArray<number> | undefined,
  argumentName: string,
  methodName: string,
): void => {
  if (values === undefined) return;
  for (let i = 0; i < values.length; i++) {
    const value = i in values ? values[i] : undefined;
    if (
      value === undefined ||
      (typeof value === 'number' && !Number.isFinite(value))
    ) {
      throw new PineconeArgumentError(
        `\`${argumentName}[${i}]\` is ${describe(value)} in ${methodName}; vector values must be finite numbers.`,
      );
    }
  }
};
