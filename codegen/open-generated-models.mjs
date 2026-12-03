#!/usr/bin/env node
// Post-generation fixup: makes generated decoders accept response shapes newer
// or older than the spec they were generated from.
//
// 1. Discriminated unions. openapi-generator v7.0.0 emits a `switch` over the
//    discriminator whose `default` branch throws `No variant of X exists ...`.
//    The spec tells clients to accept values it does not list, and a throw
//    there fails the whole response (one index with a new deployment type
//    breaks `indexes.list()`). Request encoders threw the same way, so a
//    caller's value the SDK does not list was refused before sending. The
//    default branches instead pass the object through: an unknown variant
//    decodes to its wire form, and a caller's unknown variant is sent as
//    written for the server to judge. Where the discriminator's property name
//    differs from its wire name (`deploymentType` / `deployment_type`), the
//    decoder also sets the property and the encoder sends the wire name, so
//    both directions round-trip.
//
// 2. Required arrays that older servers, API-version pins, proxies and
//    simulators omit. The generated decoder calls `.map` on the raw value, so
//    an absent `incompatible_*` list (2026-07 shape) or `models` list throws
//    a TypeError. Those decode to an empty array instead. Backup and restore
//    job lists also read the key production servers sent before the rename to
//    `incompatible_data`, when `incompatible_data` is absent, as Go v8 does.
//
// The rewrite is idempotent: running it on already-patched output changes
// nothing.
//
// Usage: node codegen/open-generated-models.mjs <generated-dir>

import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// A union's default branch, as generated (throwing) or as an earlier version
// of this script left it (`return json;` / `return value;`).
const UNION_DEFAULT =
  /(default:\n\s+)(?:throw new Error\(`No variant of \w+ exists with '[^`]*\$\{(json|value)\[[^\]]+\]\}'`\);|return (json|value);)/g;
const DECODE_SWITCH = /switch \(json\['(\w+)'\]\)/;
const ENCODE_SWITCH = /switch \(value\['(\w+)'\]\)/;

function openUnionDefaults(source) {
  const wire = source.match(DECODE_SWITCH)?.[1];
  const property = source.match(ENCODE_SWITCH)?.[1];
  const renamed = wire && property && wire !== property;
  return source.replace(UNION_DEFAULT, (_, prefix, thrown, returned) => {
    const operand = thrown ?? returned;
    if (!renamed) {
      return `${prefix}return ${operand};`;
    }
    return operand === 'json'
      ? `${prefix}return { ...json, ${property}: json['${wire}'] };`
      : `${prefix}{ const { ${property}: discriminator, ...rest } = value as any; ` +
          `return discriminator === undefined ? rest : { ...rest, ${wire}: discriminator }; }`;
  });
}

// Property names (wire form) whose required arrays decode to [] when absent.
const TOLERANT_ARRAY_KEY = /^(incompatible_[a-z_]+|models)$/;
// Matches the generated form and the forms this script writes.
const REQUIRED_ARRAY_DECODE =
  /\(\(\(?json\['([a-z_]+)'\](?: \?\? json\['[a-z_]+'\])?(?: \?\? \[\]\))? as Array<any>\)\.map\((\w+)\)\)/g;
const LEGACY_INCOMPATIBLE_KEY = {
  BackupList: 'incompatible_backups',
  RestoreJobList: 'incompatible_restore_jobs',
};
const MODEL_NAME = /export function (\w+)FromJSONTyped\(/;

export function openGeneratedModel(source) {
  const legacy = LEGACY_INCOMPATIBLE_KEY[source.match(MODEL_NAME)?.[1]];
  return openUnionDefaults(source).replace(
    REQUIRED_ARRAY_DECODE,
    (match, key, decoder) => {
      if (!TOLERANT_ARRAY_KEY.test(key)) return match;
      const fallback =
        legacy && key === 'incompatible_data' ? ` ?? json['${legacy}']` : '';
      return `(((json['${key}']${fallback} ?? []) as Array<any>).map(${decoder}))`;
    },
  );
}

function* typescriptFiles(dir) {
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) {
      yield* typescriptFiles(path);
    } else if (path.endsWith('.ts')) {
      yield path;
    }
  }
}

function main(argv) {
  const [dir] = argv;
  if (!dir) {
    console.error('Usage: open-generated-models.mjs <generated-dir>');
    process.exit(2);
  }
  let changed = 0;
  for (const file of typescriptFiles(dir)) {
    const before = readFileSync(file, 'utf8');
    const after = openGeneratedModel(before);
    if (after !== before) {
      writeFileSync(file, after);
      changed += 1;
    }
  }
  console.log(`open-generated-models: rewrote ${changed} file(s) in ${dir}`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main(process.argv.slice(2));
}
