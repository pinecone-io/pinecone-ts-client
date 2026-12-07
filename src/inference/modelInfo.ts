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
   * `'text'` when `modalities` lists it. Otherwise the sole entry of
   * `modalities`, or `undefined` when it lists none or several.
   *
   * @deprecated Use `modalities`, which lists every kind of input the model
   * accepts. A model that accepts several reports at most one of them here.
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

// The server lists modalities in no particular order; the Python and Go SDKs
// read 'text' first, so a multimodal model reports the same value in each.
const deprecatedModality = (modalities: unknown): string | undefined => {
  if (!Array.isArray(modalities)) return undefined;
  if (modalities.includes('text')) return 'text';
  return modalities.length === 1 ? modalities[0] : undefined;
};

/** @internal */
export function decorateModelInfo(model: GeneratedModelInfo): ModelInfo {
  if (model === null || typeof model !== 'object') return model;
  if (Object.getOwnPropertyDescriptor(model, 'modality')) return model;
  Object.defineProperty(model, 'modality', {
    configurable: true,
    // Enumerable so JSON.stringify and spreads keep modality, as 9.x did.
    enumerable: true,
    get(this: GeneratedModelInfo) {
      return deprecatedModality(this.modalities);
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
