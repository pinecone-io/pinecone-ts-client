import { PineconeArgumentError } from '../../errors';

// Only the shape is checked here. Length, character, reserved-name and
// alias-to-alias rules belong to the server, so they stay in one place.
export const validateAliasName = (name: unknown, action: string) => {
  if (typeof name !== 'string' || name.length === 0) {
    throw new PineconeArgumentError(
      `You must pass a non-empty string for \`name\` in order to ${action} a namespace alias.`,
    );
  }
};

export const validateTargetNamespace = (target: unknown, action: string) => {
  if (typeof target !== 'string') {
    throw new PineconeArgumentError(
      `You must pass a string for \`targetNamespace\` in order to ${action} a namespace alias. Use '__default__' for the default namespace.`,
    );
  }
};
