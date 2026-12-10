const inspectCustom = Symbol.for('nodejs.util.inspect.custom');

const REDACTED = '***REDACTED***';

/**
 * @internal
 * Make `console.log`, `util.inspect` and `JSON.stringify` show `apiKey` as redacted.
 *
 * Client objects hold their configuration as a plain field, and TypeScript `private` is not
 * private at runtime, so logging a client printed the key. The key stays a normal enumerable
 * property, so reading it and spreading the object still work. The hooks are non-enumerable,
 * so a spread copy does not carry them: call this again on any copy the SDK keeps.
 *
 * @param config - The object holding `apiKey`; it is changed in place.
 * @returns The same object.
 */
export const redactApiKey = <T extends object>(config: T): T => {
  const redacted = function (this: T) {
    const view: { apiKey?: unknown } = { ...this };
    if (view.apiKey !== undefined) {
      view.apiKey = REDACTED;
    }
    return view;
  };
  Object.defineProperty(config, inspectCustom, {
    value: redacted,
    enumerable: false,
    configurable: true,
    writable: true,
  });
  Object.defineProperty(config, 'toJSON', {
    value: redacted,
    enumerable: false,
    configurable: true,
    writable: true,
  });
  return config;
};
