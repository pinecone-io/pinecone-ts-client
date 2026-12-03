/**
 * Index names are strings composed of:
 * - alphanumeric characters
 * - hyphens
 *
 * Index names must be unique within a project and may not start or end with a hyphen.
 *
 * @see [Understanding indexes](https://docs.pinecone.io/docs/indexes)
 */
export type IndexName = string;

/**
 * Collection names are strings composed of:
 * - alphanumeric characters
 * - hyphens
 *
 * Collection names must be unique within a project and may not start or end with a hyphen.
 *
 * @see [Understanding collections](https://docs.pinecone.io/docs/collections)
 */
export type CollectionName = string;

/**
 * The unique identifier representing a backup.
 *
 * @see [Backups overview](https://docs.pinecone.io/guides/manage-data/backups-overview)
 */
export type BackupId = string;

/** The unique identifier representing a restore job. */
export type RestoreJobId = string;

/** The unique identifier representing a backup schedule. */
export type BackupScheduleId = string;

// Values sent to the API are exact unions; values read back also accept
// `string`, so a status added server-side cannot break a pinned client.

/**
 * Whether [deletion protection](http://docs.pinecone.io/guides/manage-data/manage-indexes#configure-deletion-protection)
 * is enabled for an index. An index cannot be deleted while it is `enabled`.
 */
export type DeletionProtection = 'enabled' | 'disabled';

/**
 * The distance metric used for similarity search.
 *
 * @see [Understanding indexes](https://docs.pinecone.io/docs/indexes)
 */
export type IndexMetric = 'cosine' | 'euclidean' | 'dotproduct';

/**
 * The current state of an index.
 *
 * Check `status.ready` before starting data operations. When waiting for an index,
 * {@link Indexes.create} and {@link Indexes.createForModel} throw if its state is
 * `InitializationFailed`, `Failed`, `Terminating`, or `Disabled`.
 */
export type IndexState =
  | 'Initializing'
  | 'InitializationFailed'
  | 'Failed'
  | 'ScalingUp'
  | 'ScalingDown'
  | 'ScalingUpPodSize'
  | 'Terminating'
  | 'Ready'
  | 'Disabled'
  | (string & {});

/**
 * The current status of a collection.
 *
 * @see [Understanding collections](https://docs.pinecone.io/docs/collections)
 */
export type CollectionStatus =
  'Initializing' | 'Ready' | 'Terminating' | (string & {});

/**
 * The current status of a backup.
 *
 * @see [Backups](https://docs.pinecone.io/guides/indexes/backups)
 */
export type BackupStatus =
  'Initializing' | 'Ready' | 'InitializationFailed' | (string & {});

/**
 * The current status of a backup produced by a backup schedule. `Scheduled`
 * means the run is planned but has not started.
 *
 * @see [Backups](https://docs.pinecone.io/guides/indexes/backups)
 */
export type ScheduledBackupStatus = 'Scheduled' | BackupStatus;

/**
 * How often a backup schedule runs. The run time within each period is chosen
 * by the service and reported as `nextScheduledRun`.
 *
 * @see [Backups](https://docs.pinecone.io/guides/indexes/backups)
 */
export type BackupScheduleFrequency = 'daily' | 'weekly' | 'monthly';

/**
 * The state of an index's read capacity.
 *
 * `Scaling` follows a configure that changes dedicated read capacity: the node
 * type, shards, replicas, the `Auto` bounds, or a switch between `Manual` and
 * `Auto`. Replica autoscaling changes the replica count without leaving
 * `Ready`. `Migrating` follows a move from `OnDemand` to `Dedicated`, including
 * an index created with `Dedicated` read capacity. On `Error`, see
 * `errorMessage` for details. While the state is `Scaling` or `Migrating`, a
 * configure that changes read capacity fails with a `409`.
 *
 * @see [Dedicated read nodes](https://docs.pinecone.io/guides/index-data/dedicated-read-nodes)
 */
export type ReadCapacityState =
  'Ready' | 'Scaling' | 'Migrating' | 'Error' | (string & {});

/**
 * @see [Understanding indexes](https://docs.pinecone.io/docs/indexes)
 */
export type PodType =
  | 's1.x1'
  | 's1.x2'
  | 's1.x4'
  | 's1.x8'
  | 'p1.x1'
  | 'p1.x2'
  | 'p1.x4'
  | 'p1.x8'
  | 'p2.x1'
  | 'p2.x2'
  | 'p2.x4'
  | 'p2.x8';

export const ValidPodTypes: PodType[] = [
  's1.x1',
  's1.x2',
  's1.x4',
  's1.x8',
  'p1.x1',
  'p1.x2',
  'p1.x4',
  'p1.x8',
  'p2.x1',
  'p2.x2',
  'p2.x4',
  'p2.x8',
];

// Hand-rolled so the `Dedicated` variant requires the settings it needs.
// Re-check against the spec after each `npm run generate:openapi`.

/**
 * The type of machines to use for dedicated read nodes. `t1` includes increased
 * processing power and memory.
 *
 * @see [Dedicated read nodes](https://docs.pinecone.io/guides/index-data/dedicated-read-nodes)
 */
export type DedicatedNodeType = 'b1' | 't1';

/**
 * The scaling strategy to use for dedicated read capacity:
 *
 * - `Manual`: you set the number of replicas per shard in `manual`.
 * - `Auto`: Pinecone moves the number of replicas per shard between the bounds
 *   in `auto`. Your organization must be enabled for replica autoscaling;
 *   otherwise the request fails with a `403`.
 *
 * Responses may report strategies added after this SDK version, so compare
 * against known values rather than assuming the list is complete.
 */
export type ReadCapacityScaling = 'Manual' | 'Auto' | (string & {});

/**
 * The replica count to use for manually scaled dedicated read capacity.
 *
 * @see [Dedicated read nodes](https://docs.pinecone.io/guides/index-data/dedicated-read-nodes)
 */
export interface ScalingConfigManualInput {
  /**
   * The number of replicas per shard. Replicas duplicate the compute resources
   * and data of an index, allowing higher query throughput and availability.
   * Setting replicas to 0 disables the index but can be used to reduce costs
   * while usage is paused.
   */
  replicas: number;
  /**
   * The number of shards to use.
   *
   * @deprecated Set `dedicated.shards` instead. A value here is sent as
   * `dedicated.shards` when `dedicated.shards` is not set.
   */
  shards?: number;
}

/**
 * The replica bounds to use for automatically scaled dedicated read capacity.
 *
 * @see [Dedicated read nodes](https://docs.pinecone.io/guides/index-data/dedicated-read-nodes)
 */
export interface ScalingConfigAutoInput {
  /**
   * The minimum number of replicas per shard. Must be at least 1. To pause an
   * index, use `Manual` scaling with `replicas` set to 0.
   */
  minReplicas: number;
  /**
   * The maximum number of replicas per shard. Must be at least `minReplicas`.
   */
  maxReplicas: number;
}

/**
 * The configuration for dedicated read capacity. Send `manual` with
 * `scaling: 'Manual'`, or `auto` with `scaling: 'Auto'`; the API rejects a
 * missing block or one that does not match `scaling`.
 *
 * @see [Dedicated read nodes](https://docs.pinecone.io/guides/index-data/dedicated-read-nodes)
 */
export interface ReadCapacityDedicatedSettings {
  /** The type of machines to use. */
  nodeType: DedicatedNodeType;
  /**
   * The number of shards to use. Shards determine the storage capacity of an
   * index. Required when creating an index, unless the deprecated
   * `manual.shards` is set.
   */
  shards?: number;
  /** The scaling strategy to use. */
  scaling: ReadCapacityScaling;
  /** The replica count to use with `Manual` scaling. */
  manual?: ScalingConfigManualInput;
  /** The replica bounds to use with `Auto` scaling. */
  auto?: ScalingConfigAutoInput;
}

/**
 * On-demand read capacity. Compute is allocated per query, with no dedicated
 * read nodes to size or manage. This is the default for a new index.
 */
export interface ReadCapacityOnDemand {
  /** The mode of the index. */
  mode: 'OnDemand';
}

/**
 * Dedicated read capacity. Reserves read nodes for the index, giving
 * predictable throughput and latency.
 *
 * @see [Dedicated read nodes](https://docs.pinecone.io/guides/index-data/dedicated-read-nodes)
 */
export interface ReadCapacityDedicated {
  /** The mode of the index. */
  mode: 'Dedicated';
  /** The node type and scaling configuration for the dedicated read nodes. */
  dedicated: ReadCapacityDedicatedSettings;
}

/**
 * The read capacity configuration for an index. Omit it to use on-demand
 * capacity.
 *
 * ```typescript
 * import type { ReadCapacity } from '@pinecone-database/pinecone';
 *
 * const onDemand: ReadCapacity = { mode: 'OnDemand' };
 *
 * const dedicated: ReadCapacity = {
 *   mode: 'Dedicated',
 *   dedicated: {
 *     nodeType: 't1',
 *     shards: 1,
 *     scaling: 'Manual',
 *     manual: { replicas: 2 },
 *   },
 * };
 *
 * const autoscaled: ReadCapacity = {
 *   mode: 'Dedicated',
 *   dedicated: {
 *     nodeType: 'b1',
 *     shards: 1,
 *     scaling: 'Auto',
 *     auto: { minReplicas: 1, maxReplicas: 3 },
 *   },
 * };
 * ```
 *
 * @see [Dedicated read nodes](https://docs.pinecone.io/guides/index-data/dedicated-read-nodes)
 */
export type ReadCapacity = ReadCapacityOnDemand | ReadCapacityDedicated;

/**
 * The replica count to change on manually scaled dedicated read capacity.
 */
export interface ScalingConfigManualPatchInput {
  /**
   * The number of replicas per shard. The API requires it whenever `manual`
   * is sent.
   */
  replicas?: number;
  /**
   * The number of shards to use.
   *
   * @deprecated Set `dedicated.shards` instead. A value here is sent as
   * `dedicated.shards`; a `manual` block that holds only `shards` is not sent,
   * so the index keeps its current scaling strategy.
   */
  shards?: number;
}

/**
 * The dedicated read capacity settings to change on an existing index. Send
 * only the settings you want to change. A `manual` or `auto` block must come
 * with its matching `scaling`; the API rejects one without it. A `manual`
 * block sent without `scaling` is sent with `scaling: 'Manual'`, as 9.x did.
 *
 * @see [Dedicated read nodes](https://docs.pinecone.io/guides/index-data/dedicated-read-nodes)
 */
export interface ReadCapacityDedicatedPatchSettings {
  /** The type of machines to use. */
  nodeType?: DedicatedNodeType;
  /** The number of shards to use. */
  shards?: number;
  /** The scaling strategy to use. */
  scaling?: ReadCapacityScaling;
  /** The replica count to use with `Manual` scaling. */
  manual?: ScalingConfigManualPatchInput;
  /** The replica bounds to use with `Auto` scaling. */
  auto?: ScalingConfigAutoInput;
}

/**
 * A change to the read capacity of an existing index, passed as `readCapacity`
 * to {@link Indexes.configure}.
 *
 * ```typescript
 * import type { ReadCapacityPatch } from '@pinecone-database/pinecone';
 *
 * const widenBounds: ReadCapacityPatch = {
 *   mode: 'Dedicated',
 *   dedicated: { scaling: 'Auto', auto: { minReplicas: 1, maxReplicas: 5 } },
 * };
 *
 * const addShard: ReadCapacityPatch = {
 *   mode: 'Dedicated',
 *   dedicated: { shards: 2 },
 * };
 * ```
 *
 * @see [Dedicated read nodes](https://docs.pinecone.io/guides/index-data/dedicated-read-nodes)
 */
export type ReadCapacityPatch =
  | ReadCapacityOnDemand
  | {
      /** The mode of the index. */
      mode: 'Dedicated';
      /** The dedicated read capacity settings to change. */
      dedicated: ReadCapacityDedicatedPatchSettings;
    };

/** @deprecated Pass a {@link BackupId} to {@link Backups.describe}. */
export type DescribeBackupOptions = BackupId;

/** @deprecated Pass a {@link BackupId} to {@link Backups.delete}. */
export type DeleteBackupOptions = BackupId;

/** @deprecated Pass a {@link RestoreJobId} to {@link RestoreJobs.describe}. */
export type DescribeRestoreJobOptions = RestoreJobId;

/** @deprecated Pass a {@link IndexName} to {@link Indexes.delete}. */
export type DeleteIndexOptions = IndexName;

/** @deprecated Pass a {@link IndexName} to {@link Indexes.describe}. */
export type DescribeIndexOptions = IndexName;

/** @deprecated Pass a {@link CollectionName} to {@link Collections.delete}. */
export type DeleteCollectionOptions = CollectionName;

/** @deprecated Pass a {@link CollectionName} to {@link Collections.describe}. */
export type DescribeCollectionOptions = CollectionName;
