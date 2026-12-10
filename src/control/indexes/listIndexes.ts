import type { LegacyIndexProperties } from './legacyAccessors';
import { decorateIndexList } from './decorateIndexModel';
import type {
  ManageIndexesApi,
  IndexList as GeneratedIndexList,
  IndexModel as GeneratedIndexModel,
  IndexModelStatus as GeneratedIndexModelStatus,
  IndexSchema as GeneratedIndexSchema,
  IndexSchemaField as GeneratedIndexSchemaField,
  ReadCapacityStatus as GeneratedReadCapacityStatus,
  ReadCapacityResponse as GeneratedReadCapacityResponse,
  ResponseFullTextSearchConfig,
  ResponseNgramConfig,
  DenseVectorField,
  SparseVectorField,
} from '../../pinecone-generated-ts-fetch/db_control';
import { X_PINECONE_API_VERSION } from '../../pinecone-generated-ts-fetch/db_control';
import { handleApiError } from '../../errors/handling';
import type {
  DeletionProtection,
  IndexMetric,
  IndexState,
  ReadCapacityScaling,
  ReadCapacityState,
} from '../types';

export type {
  ResponseEmbedConfig,
  ResponseSparseEmbedConfig,
} from '../../pinecone-generated-ts-fetch/db_control';
import { withIncompatibleResources } from '../incompatibleResources';
import type { IndexDeployment } from './createIndex';

/**
 * The replica count of manually scaled dedicated read capacity.
 */
export interface ScalingConfigManual {
  /** The configured number of replicas per shard. */
  replicas: number;
  /**
   * The configured number of shards, copied from `dedicated.shards`.
   *
   * @deprecated Read `dedicated.shards`. The API reports the shard count
   * beside the scaling strategy, not inside `manual`.
   */
  shards?: number;
}

/**
 * The replica bounds of automatically scaled dedicated read capacity.
 * `status.currentReplicas` reports the live replica count.
 */
export interface ScalingConfigAuto {
  /** The minimum number of replicas per shard. */
  minReplicas: number;
  /** The maximum number of replicas per shard. */
  maxReplicas: number;
}

/**
 * The dedicated read node configuration of an index. Check `scaling` to find
 * which of `manual` and `auto` is set.
 *
 * ```typescript
 * import { Pinecone } from '@pinecone-database/pinecone';
 *
 * const pc = new Pinecone();
 * const index = await pc.indexes.describe('product-catalog');
 * if (index.readCapacity?.mode === 'Dedicated') {
 *   const { dedicated, status } = index.readCapacity;
 *   if (dedicated.scaling === 'Auto' && dedicated.auto) {
 *     console.log(
 *       `${status.currentReplicas} replicas, between ${dedicated.auto.minReplicas} and ${dedicated.auto.maxReplicas}`,
 *     );
 *   }
 * }
 * ```
 *
 * @see [Dedicated read nodes](https://docs.pinecone.io/guides/index-data/dedicated-read-nodes)
 */
export interface ReadCapacityDedicatedConfig {
  /**
   * The type of machines in use: `b1` or `t1`. Newer node types may be
   * reported.
   */
  nodeType: string;
  /**
   * The configured number of shards. `status.currentShards` reports the live
   * count. Always present today, but treat it as optional.
   */
  shards?: number;
  /**
   * The scaling strategy in use. Newer strategies may be reported.
   */
  scaling: ReadCapacityScaling;
  /** The replica count, set when `scaling` is `Manual`. */
  manual?: ScalingConfigManual;
  /** The replica bounds, set when `scaling` is `Auto`. */
  auto?: ScalingConfigAuto;
}

/**
 * The status of an index.
 */
export interface IndexModelStatus extends Omit<
  GeneratedIndexModelStatus,
  'state'
> {
  /** The current state of the index. */
  state: IndexState;
}

/**
 * The state of an index's read capacity, including its current replica and
 * shard counts.
 */
export interface ReadCapacityStatus extends Omit<
  GeneratedReadCapacityStatus,
  'state'
> {
  /** The current state of the read capacity configuration. */
  state: ReadCapacityState;
}

/**
 * The dedicated read capacity of an index, with its current state.
 */
export interface ReadCapacityDedicatedSpecResponse extends Omit<
  GeneratedReadCapacityResponse,
  'status' | 'dedicated'
> {
  /** The dedicated read node configuration. */
  dedicated: ReadCapacityDedicatedConfig;
  /** The current state of the read capacity configuration. */
  status: ReadCapacityStatus;
}

/**
 * The on-demand read capacity of an index, with its current state.
 */
export interface ReadCapacityOnDemandSpecResponse extends Omit<
  GeneratedReadCapacityResponse,
  'status' | 'dedicated'
> {
  /** The current state of the read capacity configuration. */
  status: ReadCapacityStatus;
}

/** A `boolean` metadata field in the schema of an existing index. */
export type BooleanField = Pick<
  GeneratedIndexSchemaField,
  'description' | 'filterable'
> & {
  /** Field kind. */
  type: 'boolean';
};

/** A `float` metadata field in the schema of an existing index. */
export type FloatField = Pick<
  GeneratedIndexSchemaField,
  'description' | 'filterable'
> & {
  /** Field kind. */
  type: 'float';
};

/** A `string_list` metadata field in the schema of an existing index. */
export type StringListField = Pick<
  GeneratedIndexSchemaField,
  'description' | 'filterable'
> & {
  /** Field kind. */
  type: 'string_list';
};

/**
 * The embedded text field of an integrated index created with
 * `createForModel`.
 */
export type SemanticTextField = Pick<
  GeneratedIndexSchemaField,
  'description' | 'dimension' | 'metric' | 'writeParameters' | 'readParameters'
> & {
  /** Field kind. */
  type: 'semantic_text';
  /** The hosted embedding model that embeds the field's text. */
  model: string;
};

/**
 * A metadata field from an index created before typed schema fields were
 * introduced. It carries no `type`.
 */
export interface LegacyMetadataField {
  /** Whether this field is indexed for metadata filtering. */
  filterable: boolean;
}

/** An `integer` metadata field in the schema of an existing index. */
export type IntegerField = Pick<
  GeneratedIndexSchemaField,
  'description' | 'filterable'
> & {
  /** Field kind. */
  type: 'integer';
};

/** The full-text search settings of a `string` field in an existing index. */
export type ResponseStringFieldFullTextSearch = ResponseFullTextSearchConfig;

/** The n-gram settings of a `string` field's full-text search. */
export type ResponseStringFieldFullTextSearchNgram = ResponseNgramConfig;

/** A `string` field in the schema of an existing index. */
export type ResponseStringField = Pick<
  GeneratedIndexSchemaField,
  | 'description'
  | 'fullTextSearch'
  | 'storeText'
  | 'embed'
  | 'sparseEmbed'
  | 'filterable'
> & {
  /** Field kind. */
  type: 'string';
};

/**
 * The read capacity of an index. Check `mode` to reach the dedicated
 * configuration.
 *
 * The type lists only the modes this SDK version knows, so that checking
 * `mode` narrows to the right shape. At runtime the API may report a newer
 * mode, which is passed through as reported, and a response may lack the
 * `dedicated` or `status` block. Code that must not break on those cases
 * should compare `mode` as a string and guard both blocks:
 *
 * ```typescript
 * import { Pinecone } from '@pinecone-database/pinecone';
 *
 * const pc = new Pinecone();
 * const index = await pc.indexes.describe('product-catalog');
 * const capacity = index.readCapacity;
 * if (capacity?.mode === 'Dedicated') {
 *   console.log(capacity.dedicated?.nodeType, capacity.status?.state);
 * } else if (capacity && (capacity.mode as string) !== 'OnDemand') {
 *   console.log(`Read capacity mode ${capacity.mode} is newer than this SDK.`);
 * }
 * ```
 *
 * @see [Dedicated read nodes](https://docs.pinecone.io/guides/index-data/dedicated-read-nodes)
 */
export type ReadCapacityResponse =
  | ({
      /** Read capacity provisioning mode. */
      mode: 'Dedicated';
    } & ReadCapacityDedicatedSpecResponse)
  | ({
      /** Read capacity provisioning mode. */
      mode: 'OnDemand';
    } & ReadCapacityOnDemandSpecResponse);

/**
 * A field in the schema of an existing index. Check `type` to narrow to a
 * specific field.
 *
 * Alongside the searchable fields you declared at creation, this covers the
 * metadata field types (`boolean`, `float`, `integer`, `string_list`, and
 * `string` without full-text search) that Pinecone adds automatically from
 * document metadata at upsert time. See {@link CreateIndexSchemaField} for the
 * set you can declare yourself.
 */
export type TypedIndexSchemaField =
  | ({
      /** Field kind used to narrow this schema variant. */
      type: 'boolean';
    } & BooleanField)
  | ({
      /** Field kind used to narrow this schema variant. */
      type: 'dense_vector';
    } & DenseVectorField & {
        /** Similarity metric used by this field. */
        metric: IndexMetric | (string & {});
      })
  | ({
      /** Field kind used to narrow this schema variant. */
      type: 'float';
    } & FloatField)
  | ({
      /** Field kind used to narrow this schema variant. */
      type: 'integer';
    } & IntegerField)
  | ({
      /** Field kind used to narrow this schema variant. */
      type: 'semantic_text';
    } & SemanticTextField & {
        /** Similarity metric used by this field. */
        metric?: IndexMetric | (string & {});
      })
  | ({
      /** Field kind used to narrow this schema variant. */
      type: 'sparse_vector';
    } & SparseVectorField)
  | ({
      /** Field kind used to narrow this schema variant. */
      type: 'string';
    } & ResponseStringField)
  | ({
      /** Field kind used to narrow this schema variant. */
      type: 'string_list';
    } & StringListField);

/**
 * A field in the schema of an existing index.
 *
 * Fields on indexes created before typed schemas were introduced carry no
 * `type` and appear as {@link LegacyMetadataField}, so check for `type` before
 * narrowing on it.
 */
export type IndexSchemaField = TypedIndexSchemaField | LegacyMetadataField;

/**
 * The schema of an existing index: a map of field names to their configurations.
 *
 * ```typescript
 * import { Pinecone } from '@pinecone-database/pinecone';
 *
 * const pc = new Pinecone();
 * const index = await pc.indexes.describe('product-catalog');
 * const field = index.schema.fields['embedding'];
 * if (field && 'type' in field && field.type === 'dense_vector') {
 *   console.log(field.dimension, field.metric);
 * }
 * ```
 */
export interface IndexSchema extends Omit<GeneratedIndexSchema, 'fields'> {
  /** Map of field names to their schema configurations. */
  fields: { [fieldName: string]: IndexSchemaField };
}

/**
 * The configuration and status of an index, as returned by
 * {@link Indexes.describe}, {@link Indexes.create}, and {@link Indexes.configure}.
 */
export interface IndexModelData extends Omit<
  GeneratedIndexModel,
  'status' | 'schema' | 'readCapacity' | 'deletionProtection' | 'deployment'
> {
  /** Where the index runs. Narrow on `deploymentType` to read each kind's fields. */
  deployment: IndexDeployment;
  /** The current status of the index. */
  status: IndexModelStatus;
  /** The typed fields stored in each document. */
  schema: IndexSchema;
  /** The read capacity configuration of the index. */
  readCapacity?: ReadCapacityResponse;
  /** Whether deletion protection is enabled for the index. */
  deletionProtection: DeletionProtection | (string & {});
}

/** An index response with non-enumerable legacy compatibility accessors. */
export interface IndexModel extends IndexModelData, LegacyIndexProperties {}

/**
 * The indexes in a project, as returned by {@link Indexes.list}.
 */
export interface IndexList extends Omit<GeneratedIndexList, 'indexes'> {
  /** Indexes in the project. */
  indexes?: Array<IndexModel>;
}

/**
 * Lists all indexes in the project.
 *
 */
export async function listIndexes(api: ManageIndexesApi): Promise<IndexList> {
  try {
    return withIncompatibleResources(
      decorateIndexList(
        await api.listIndexes({
          xPineconeApiVersion: X_PINECONE_API_VERSION,
        }),
      ),
      {
        label: 'IndexList',
        kind: 'indexes',
        itemsField: 'indexes',
        incompatibleField: 'incompatibleIndexes',
        idField: 'name',
      },
    );
  } catch (e) {
    throw await handleApiError(
      e,
      async (_, rawMessageText) => `Error listing indexes: ${rawMessageText}`,
    );
  }
}
