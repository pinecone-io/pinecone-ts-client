#!/usr/bin/env node
// Post-generation fixup: openapi-generator v7.0.0 emits mapValues as a reduce
// that spreads the accumulator on every key. That copy is quadratic in the
// number of keys and describeIndexStats pays it for every namespace.
// openapi-generator later replaced the helper with a loop
// (https://github.com/OpenAPITools/openapi-generator/pull/21047). Until the
// generator pin moves past that change, rewrite each generated runtime.ts.
//
// The rewrite is idempotent. A runtime that already uses the loop is left
// unchanged.
//
// Usage: node codegen/linear-map-values.mjs <generated-dir>

import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const QUADRATIC = `export function mapValues(data: any, fn: (item: any) => any) {
  return Object.keys(data).reduce(
    (acc, key) => ({ ...acc, [key]: fn(data[key]) }),
    {}
  );
}`;

// Assignment would drop a key named __proto__, because that name invokes the
// prototype setter. defineProperty keeps the same own keys the spread kept.
const LINEAR = `export function mapValues(data: any, fn: (item: any) => any) {
  const result: { [key: string]: any } = {};
  for (const key of Object.keys(data)) {
    Object.defineProperty(result, key, {
      value: fn(data[key]),
      enumerable: true,
      configurable: true,
      writable: true,
    });
  }
  return result;
}`;

const ASSIGN_LOOP = `export function mapValues(data: any, fn: (item: any) => any) {
  const result: { [key: string]: any } = {};
  for (const key of Object.keys(data)) {
    result[key] = fn(data[key]);
  }
  return result;
}`;

export function linearizeMapValues(source) {
  if (source.includes(LINEAR)) {
    return source;
  }
  if (source.includes(QUADRATIC)) {
    return source.replace(QUADRATIC, LINEAR);
  }
  if (source.includes(ASSIGN_LOOP)) {
    return source.replace(ASSIGN_LOOP, LINEAR);
  }
  throw new Error('mapValues helper was not a recognized generated form');
}

function runtimeFiles(generatedDir) {
  return readdirSync(generatedDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => join(generatedDir, entry.name, 'runtime.ts'));
}

const invokedDirectly =
  process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (invokedDirectly) {
  const generatedDir = process.argv[2];
  if (!generatedDir) {
    console.error('Usage: node codegen/linear-map-values.mjs <generated-dir>');
    process.exit(1);
  }
  for (const file of runtimeFiles(generatedDir)) {
    const source = readFileSync(file, 'utf8');
    const next = linearizeMapValues(source);
    if (next !== source) {
      writeFileSync(file, next);
    }
  }
}
