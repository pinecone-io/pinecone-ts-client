import type { IndexModel, IndexModelData, IndexList } from './listIndexes';
import type { IndexModel as GeneratedIndexModel } from '../../pinecone-generated-ts-fetch/db_control';
import type { Derived } from './legacyAccessors';
import {
  deriveDimension,
  deriveMetric,
  deriveVectorType,
  deriveSpec,
  deriveEmbed,
} from './legacyAccessors';
import { PineconeIndexPropertyError } from '../../errors/indexProperty';

function read<T>(result: Derived<T>): T | undefined {
  if (result.outcome === 'error')
    throw new PineconeIndexPropertyError(result.failure);
  return result.outcome === 'value' ? result.value : undefined;
}
/**
 * 2026-10 reports the shard count as `dedicated.shards`; 9.x callers read
 * `dedicated.manual.shards`. Mirror it there without adding a key that
 * serialization or equality checks would see.
 */
function installManualShards(model: IndexModelData) {
  const capacity = model.readCapacity;
  if (capacity?.mode !== 'Dedicated') return;
  const { dedicated } = capacity;
  const manual = dedicated?.manual;
  if (!manual || Object.getOwnPropertyDescriptor(manual, 'shards')) return;
  Object.defineProperty(manual, 'shards', {
    configurable: true,
    enumerable: false,
    get: () => dedicated.shards,
  });
}

/** Install lazy, non-enumerable legacy accessors on a plain API response. */
export function decorateIndexModel(
  response: IndexModelData | GeneratedIndexModel,
): IndexModel {
  const model = response as IndexModelData;
  installManualShards(model);
  const getters = {
    dimension: () => read(deriveDimension(model)),
    metric: () => read(deriveMetric(model)),
    vectorType: () => read(deriveVectorType(model)),
    embed: () => read(deriveEmbed(model)),
    spec: () => read(deriveSpec(model)),
  };
  for (const [property, get] of Object.entries(getters)) {
    // Preserve already-decorated objects, including a cached response instance.
    if (!Object.getOwnPropertyDescriptor(model, property)?.get)
      Object.defineProperty(model, property, {
        configurable: true,
        enumerable: false,
        get,
      });
  }
  return model as IndexModel;
}
/** Decorate every index independently without changing the list envelope. */
export function decorateIndexList(list: {
  indexes?: Array<IndexModelData | GeneratedIndexModel>;
}): IndexList {
  list.indexes?.forEach(decorateIndexModel);
  return list as IndexList;
}
