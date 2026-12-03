import type {
  ModelInfo as GeneratedModelInfo,
  ModelInfoList as GeneratedModelInfoList,
} from '../pinecone-generated-ts-fetch/inference';

/**
 * Details of a hosted model, as returned by {@link Inference.getModel} and
 * {@link Inference.listModels}.
 */
export interface ModelInfo extends GeneratedModelInfo {
  /**
   * The first entry of `modalities`, or `undefined` when there is none.
   *
   * @deprecated Use `modalities`, which lists every kind of input the model
   * accepts. A model that accepts several reports only one of them here.
   *
   * @example
   * ```typescript
   * import { Pinecone } from '@pinecone-database/pinecone';
   *
   * const pc = new Pinecone();
   * const model = await pc.inference.getModel('multilingual-e5-large');
   * console.log(model.modalities.includes('text'));
   * ```
   */
  modality?: string;
}

/** The models returned by {@link Inference.listModels}. */
export interface ModelInfoList extends Omit<GeneratedModelInfoList, 'models'> {
  /** The models matching the filters. */
  models: Array<ModelInfo>;
}

/** @internal */
export function decorateModelInfo(model: GeneratedModelInfo): ModelInfo {
  if (model === null || typeof model !== 'object') return model;
  if (Object.getOwnPropertyDescriptor(model, 'modality')) return model;
  Object.defineProperty(model, 'modality', {
    configurable: true,
    // Enumerable so JSON.stringify and spreads keep modality, as 9.x did.
    enumerable: true,
    get(this: GeneratedModelInfo) {
      return Array.isArray(this.modalities) ? this.modalities[0] : undefined;
    },
    set(this: GeneratedModelInfo, value: string | undefined) {
      Object.defineProperty(this, 'modality', {
        configurable: true,
        enumerable: true,
        writable: true,
        value,
      });
    },
  });
  return model;
}

/** @internal */
export function decorateModelInfoList(
  list: GeneratedModelInfoList,
): ModelInfoList {
  if (Array.isArray(list?.models)) list.models.forEach(decorateModelInfo);
  return list;
}
