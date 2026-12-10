import { PineconeArgumentError } from '../../errors';
import { ValidPodTypes } from '../types';
import type {
  DedicatedNodeType,
  IndexMetric,
  ReadCapacity,
  ReadCapacityPatch,
} from '../types';
import type {
  IndexDeploymentRequest,
  PatchIndexDeploymentRequest,
} from '../../pinecone-generated-ts-fetch/db_control';
import type {
  CreateIndexOptions,
  NativeCreateIndexOptions,
  CreateIndexSchema,
} from './createIndex';
import type {
  ConfigureIndexResourceOptions,
  NativeConfigureIndexOptions,
} from './configureIndex';
import {
  RESERVED_DENSE_VECTOR_FIELD,
  RESERVED_SPARSE_VECTOR_FIELD,
} from './legacyConstants';

// MIGRATION.md is not in the npm tarball, so errors link to the published copy.
const GUIDE =
  'https://github.com/pinecone-io/pinecone-ts-client/blob/main/MIGRATION.md';
function fail(message: string): never {
  throw new PineconeArgumentError(message);
}
const isObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
function object(value: unknown, name: string): Record<string, unknown> {
  if (!isObject(value)) return fail(`You must pass an object for ${name}.`);
  return value;
}
function unknownKeys(
  value: Record<string, unknown>,
  allowed: string[],
  name: string,
) {
  const keys = Object.keys(value).filter((key) => !allowed.includes(key));
  if (keys.length)
    fail(`Unknown option(s) in ${name}: ${keys.sort().join(', ')}.`);
}
function clone<T>(value: T): T {
  if (Array.isArray(value)) return value.map(clone) as T;
  if (isObject(value))
    return Object.fromEntries(
      Object.entries(value)
        .filter(([, v]) => v !== undefined)
        .map(([k, v]) => [k, clone(v)]),
    ) as T;
  return value;
}
function requiredString(value: unknown, key: string): string {
  if (typeof value !== 'string' || !value.trim())
    fail(`You must pass a non-empty string for ${key}.`);
  return value as string;
}
function unsupportedSource() {
  return fail(
    `Creating an index from a collection or backup is not supported by pc.indexes.create(). Use pc.backups.createIndex(backupId, { name }) to restore a backup. See ${GUIDE}`,
  );
}
function specPart(spec: unknown) {
  const outer = object(spec, '`spec`');
  if ('integrated' in outer)
    fail(
      `spec.integrated is not supported. Use pc.indexes.createForModel({ name, model, field, deployment }). See ${GUIDE}`,
    );
  const keys = Object.keys(outer);
  if (keys.length !== 1 || !['serverless', 'byoc', 'pod'].includes(keys[0]))
    fail('`spec` must contain exactly one of `serverless`, `pod`, or `byoc`.');
  const kind = keys[0];
  if (kind === 'pod')
    fail(
      `Pod-based indexes cannot be created through pc.indexes.create(). Existing pod indexes can still be queried and rescaled with pc.indexes.configure(name, { deployment: { replicas, podType } }). Use spec.serverless to create a serverless index. See ${GUIDE}`,
    );
  const inner = object(outer[kind], `spec.${kind}`);
  if ('sourceCollection' in inner || 'sourceBackupId' in inner)
    unsupportedSource();
  if ('schema' in inner || 'metadataConfig' in inner)
    fail(
      `The legacy metadata schema in spec.${kind} cannot be translated to the searchable-field schema. Remove the metadata schema; metadata is indexed automatically. See ${GUIDE}`,
    );
  unknownKeys(
    inner,
    kind === 'serverless'
      ? ['cloud', 'region', 'readCapacity']
      : ['environment', 'readCapacity'],
    `spec.${kind}`,
  );
  return { kind, inner };
}

/** Translate a legacy deployment without performing a control-plane request. */
export function specToDeployment(spec: unknown): IndexDeploymentRequest {
  const { kind, inner } = specPart(spec);
  if (kind === 'serverless')
    return {
      deploymentType: 'managed',
      cloud: requiredString(inner.cloud, '`cloud` in spec.serverless'),
      region: requiredString(inner.region, '`region` in spec.serverless'),
    };
  return {
    deploymentType: 'byoc',
    environment: requiredString(
      inner.environment,
      '`environment` in spec.byoc',
    ),
  };
}

function rejectEmptyReadCapacity(
  input: Record<string, unknown>,
  flat: boolean,
): void {
  if (input.mode === undefined && !flat && input.dedicated === undefined)
    fail(
      "readCapacity must set a mode. Pass { mode: 'OnDemand' } or { mode: 'Dedicated', dedicated: { ... } }, or omit readCapacity.",
    );
}

/** Normalize legacy flat capacity while preserving native API settings. */
export function normalizeReadCapacity(
  value: unknown,
): ReadCapacity | undefined {
  if (value === undefined) return undefined;
  const input = object(value, '`readCapacity`');
  const flat = 'nodeType' in input || 'manual' in input;
  rejectEmptyReadCapacity(input, flat);
  const mode = input.mode ?? 'Dedicated';
  if (flat) {
    unknownKeys(input, ['mode', 'nodeType', 'manual'], 'readCapacity');
    if (mode !== 'Dedicated')
      fail('Dedicated read capacity settings require mode Dedicated.');
    if (typeof input.nodeType !== 'string' || input.nodeType === '')
      fail('readCapacity.nodeType must be a non-empty string, such as b1.');
    const manual = object(input.manual, 'readCapacity.manual');
    unknownKeys(manual, ['replicas', 'shards'], 'readCapacity.manual');
    if (
      !Number.isInteger(manual.replicas) ||
      (manual.replicas as number) < 0 ||
      !Number.isInteger(manual.shards) ||
      (manual.shards as number) < 1
    )
      fail(
        'readCapacity.manual requires non-negative integer replicas and positive integer shards.',
      );
    return {
      mode: 'Dedicated',
      dedicated: {
        nodeType: input.nodeType as DedicatedNodeType,
        scaling: 'Manual',
        manual: {
          replicas: manual.replicas as number,
          shards: manual.shards as number,
        },
      },
    };
  }
  // Native shapes remain the API's responsibility; do not narrow future native settings.
  return { ...clone(input), mode } as ReadCapacity;
}

/**
 * Move `dedicated.manual.shards` to `dedicated.shards`, where 2026-10 expects
 * it. The generated serializer writes only `replicas` under `manual`, so an
 * unmoved shard count would be dropped from the request. A `dedicated.shards`
 * that is already set wins. A `manual` block left empty by the move is dropped
 * unless `scaling` is `Manual`: 2026-10 rejects any `manual` beside `Auto`,
 * while a `Manual` create without `replicas` should reach the API so its error
 * names the missing field. Returns a copy.
 *
 * @internal
 */
export function hoistManualShards<T>(
  value: ReadCapacity | ReadCapacityPatch | T | undefined,
): T | undefined {
  if (!isObject(value) || !isObject(value.dedicated)) return value as T;
  const { manual, ...dedicated } = value.dedicated;
  if (!isObject(manual) || !('shards' in manual)) return value as T;
  const { shards, ...rest } = manual;
  const keepManual =
    dedicated.scaling === 'Manual' ||
    Object.values(rest).some((v) => v !== undefined);
  return {
    ...value,
    dedicated: {
      ...dedicated,
      shards: dedicated.shards ?? shards,
      ...(keepManual ? { manual: rest } : {}),
    },
  } as T;
}

/**
 * Applies {@link hoistManualShards} to a create request. Like configure,
 * create requests use `scaling: 'Manual'` when a legacy `manual` block omits
 * the required `scaling` field.
 *
 * @internal
 */
export function hoistManualShardsForCreate<T>(
  value: ReadCapacity | ReadCapacityPatch | T | undefined,
): T | undefined {
  if (
    isObject(value) &&
    isObject(value.dedicated) &&
    value.dedicated.scaling === undefined &&
    isObject(value.dedicated.manual)
  )
    return hoistManualShards<T>({
      ...value,
      dedicated: { ...value.dedicated, scaling: 'Manual' },
    } as T);
  return hoistManualShards<T>(value);
}

/**
 * {@link hoistManualShards} for a configure request, translating patches
 * written for 2026-07, where Manual was the only scaling mode. 2026-10 rejects
 * a `manual` block without `scaling` and a `manual` block without `replicas`.
 * A `manual` holding only `shards`, with `scaling` absent or `'Manual'`, is a
 * shard resize: it is sent as `dedicated.shards` alone, which keeps the
 * index's current scaling. Any other `manual` without `scaling` gets
 * `scaling: 'Manual'`. Any other `scaling` is sent as given;
 * {@link hoistManualShards} has already dropped a `manual` emptied beside a
 * `scaling` other than `Manual`.
 *
 * @internal
 */
export function hoistManualShardsForPatch<T>(
  value: ReadCapacity | ReadCapacityPatch | T | undefined,
): T | undefined {
  const hoisted = hoistManualShards<T>(value);
  if (!isObject(hoisted) || !isObject(hoisted.dedicated)) return hoisted;
  const { manual, scaling, ...dedicated } = hoisted.dedicated;
  if (!isObject(manual)) return hoisted;
  const resizeOnly =
    hoisted !== value && !Object.values(manual).some((v) => v !== undefined);
  if (resizeOnly && (scaling === undefined || scaling === 'Manual'))
    return { ...hoisted, dedicated } as T;
  if (scaling !== undefined) return hoisted;
  return {
    ...hoisted,
    dedicated: { ...dedicated, scaling: 'Manual', manual },
  } as T;
}

/** Lift and copy read capacity from the legacy deployment spec. */
export function specToReadCapacity(spec: unknown): ReadCapacity | undefined {
  return normalizeReadCapacity(specPart(spec).inner.readCapacity);
}

/** Construct exactly one reserved vector field for the vectors API. */
export function legacyVectorSchema(args: {
  dimension?: number;
  metric?: string;
  vectorType?: string;
}): CreateIndexSchema {
  const { dimension, metric, vectorType = 'dense' } = args;
  if (vectorType !== 'dense' && vectorType !== 'sparse')
    fail('Invalid `vectorType` value. Valid values are `dense` or `sparse`.');
  if (vectorType === 'sparse') {
    if (dimension !== undefined)
      fail('Sparse indexes cannot have a `dimension`.');
    if (metric !== undefined && metric !== 'dotproduct')
      fail('Sparse indexes must have a `metric` of `dotproduct`.');
    return {
      fields: { [RESERVED_SPARSE_VECTOR_FIELD]: { type: 'sparse_vector' } },
    };
  }
  if (dimension === undefined)
    fail('You must pass a positive `dimension` when creating a dense index.');
  if (
    typeof dimension !== 'number' ||
    !Number.isInteger(dimension) ||
    dimension < 1
  )
    fail(
      'You must pass a positive integer for `dimension` in order to create an index.',
    );
  if (dimension > 20000)
    fail(
      'You must pass a `dimension` of 20000 or less in order to create an index.',
    );
  return {
    fields: {
      [RESERVED_DENSE_VECTOR_FIELD]: {
        type: 'dense_vector',
        dimension,
        metric: (metric ?? 'cosine') as IndexMetric,
      },
    },
  };
}

/** Translate legacy pod scaling into a sparse PATCH deployment. */
export function legacyPodScaling(args: {
  podReplicas?: number;
  podType?: string;
}): PatchIndexDeploymentRequest {
  const deployment: PatchIndexDeploymentRequest = {};
  if (args.podReplicas !== undefined) {
    if (!Number.isInteger(args.podReplicas) || args.podReplicas < 1)
      fail('You must pass a positive integer for `podReplicas`.');
    deployment.replicas = args.podReplicas;
  }
  if (args.podType !== undefined) {
    // Any non-empty pod type is sent for the server to judge, as
    // `deployment.podType` already is, so a pod type added later works.
    if (typeof args.podType !== 'string' || args.podType === '')
      fail(
        `\`podType\` must be a non-empty string, such as ${ValidPodTypes[0]}.`,
      );
    deployment.podType = args.podType;
  }
  return deployment;
}

/** Normalize either public create shape without changing the caller's object. */
export function translateLegacyCreateOptions(
  options: CreateIndexOptions,
): NativeCreateIndexOptions {
  const input = object(options, 'index creation options');
  if ('sourceCollection' in input || 'sourceBackupId' in input)
    unsupportedSource();
  const legacyKeys = ['dimension', 'metric', 'vectorType', 'spec'].filter(
    (k) => input[k] !== undefined,
  );
  const nativeKeys = ['schema', 'deployment'].filter(
    (k) => input[k] !== undefined,
  );
  if (legacyKeys.length && nativeKeys.length)
    fail(
      `Cannot mix options (${nativeKeys.sort().join(', ')}) with deprecated options (${legacyKeys.sort().join(', ')}). Use schema and deployment, or dimension/metric/vectorType/spec. See ${GUIDE}`,
    );
  unknownKeys(
    input,
    [
      'name',
      'schema',
      'deployment',
      'readCapacity',
      'deletionProtection',
      'tags',
      'cmekId',
      'waitUntilReady',
      'timeout',
      'suppressConflicts',
      'dimension',
      'metric',
      'vectorType',
      'spec',
    ],
    'pc.indexes.create()',
  );
  if (!legacyKeys.length) {
    const native = clone(options) as NativeCreateIndexOptions;
    if (input.readCapacity !== undefined)
      native.readCapacity = normalizeReadCapacity(input.readCapacity);
    return native;
  }
  const deployment = specToDeployment(input.spec);
  const schema = legacyVectorSchema(options);
  const capacity =
    input.readCapacity !== undefined
      ? normalizeReadCapacity(input.readCapacity)
      : specToReadCapacity(input.spec);
  if (deployment.deploymentType === 'byoc' && capacity?.mode !== 'Dedicated')
    fail('BYOC indexes require an explicit readCapacity of mode Dedicated.');
  const rest = Object.fromEntries(
    Object.entries(input).filter(
      ([key]) =>
        !['dimension', 'metric', 'vectorType', 'spec', 'readCapacity'].includes(
          key,
        ),
    ),
  );
  const result = {
    ...clone(rest),
    schema,
    deployment,
  } as NativeCreateIndexOptions;
  if (capacity !== undefined) result.readCapacity = capacity;
  return result;
}

/** Normalize legacy pod scaling and flat read capacity without a describe call. */
export function translateLegacyConfigureOptions(
  options: ConfigureIndexResourceOptions,
): NativeConfigureIndexOptions {
  if (options == null)
    fail('You must pass at least one configuration option to configureIndex.');
  const input = object(options, 'index configuration options');
  if ('name' in input)
    fail(
      'pc.indexes.configure() takes the index name as its first argument. Remove name from the options object.',
    );
  if ('embed' in input)
    fail(
      `Converting an existing index to integrated embedding is not supported. Create a new index through pc.indexes.create() with a string field that declares embed or sparseEmbed, or a legacy integrated index through pc.indexes.createForModel(). See ${GUIDE}`,
    );
  if ('spec' in input)
    fail('spec is not a configurable field. Use deployment or readCapacity.');
  if ('replicas' in input)
    fail('Use deployment.replicas to rescale an existing pod index.');
  unknownKeys(
    input,
    [
      'deployment',
      'schema',
      'readCapacity',
      'tags',
      'deletionProtection',
      'podReplicas',
      'podType',
    ],
    'pc.indexes.configure()',
  );
  const hasPod = input.podReplicas !== undefined || input.podType !== undefined;
  if (hasPod && input.deployment !== undefined)
    fail('Cannot mix deployment with deprecated podReplicas or podType.');
  const capacity = input.readCapacity;
  const rest = Object.fromEntries(
    Object.entries(input).filter(
      ([key]) => !['podReplicas', 'podType', 'readCapacity'].includes(key),
    ),
  );
  const result = clone(rest) as NativeConfigureIndexOptions;
  if (hasPod) result.deployment = legacyPodScaling(options);
  if (capacity !== undefined)
    result.readCapacity = normalizeReadCapacity(capacity);
  if (!Object.keys(result).length)
    fail('You must pass at least one configuration option to configureIndex.');
  return result;
}
