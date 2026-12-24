// converts keys of a json payload from snake_case to camelCase
//
// The value of a `metadata` key is left as is: it holds fields the user chose when
// uploading a file, not names defined by the API.
export const convertKeysToCamelCase = (object: any) => {
  if (Array.isArray(object)) {
    return object.map((item) => convertKeysToCamelCase(item));
  } else if (object !== null && typeof object === 'object') {
    return Object.entries(object).reduce((acc, [key, value]) => {
      const camelKey = toCamelCase(key);
      acc[camelKey] =
        key === 'metadata' ? value : convertKeysToCamelCase(value);
      return acc;
    }, {});
  }
  return object; // return primitives as is
};

// converts snake-case keys to camelCase
const toCamelCase = (str: string) =>
  str.replace(/_([a-z])/g, (_, letter) => letter.toUpperCase());
