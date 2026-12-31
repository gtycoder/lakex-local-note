/**
 * AI 写作模型选择（261231 第三轮）：同供应商模型清单合并 + 懒加载缓存 / 在途去重。
 *
 * 口径：
 * - 只允许当前供应商：静态 `aiProviderDef(providerId).models` + 当前已保存供应商的 `native.aiListModels()`；
 *   绝不混入其他供应商的模型；
 * - 始终包含当前默认模型与当前选中模型（接口列表没有也能选到）；
 * - 懒加载：打开模型菜单时才拉取；成功后按 providerId 缓存；同 provider 在途请求共享同一个 promise；
 *   失败静默回落（返回 []，不抛错；不缓存失败，下次打开可重试）；
 * - 设置保存后由调用方 `invalidateAiWritingModelCache()` 清缓存（Key / BaseURL / 供应商 / 默认模型都可能变）。
 */
import { aiProviderDef, type AiListModelsResult } from "../../core/aiProviders";
import { native } from "../../lib/native";

export interface AiWritingModelOptionInput {
  providerId: string;
  /** 懒加载拿到的模型（可为空 / 失败回落）。 */
  fetched?: readonly string[];
  /** 设置里的默认模型（同供应商）。 */
  defaultModel?: string | null;
  /** 当前选中模型（会话覆盖，可能不在接口列表里）。 */
  selectedModel?: string | null;
}

/** 清洗接口返回的模型列表：只收非空字符串、trim、去重、长度上限 500（与设置模型字段同口径）。 */
export function normalizeAiWritingModelList(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== "string") continue;
    const value = item.trim();
    if (!value || value.length > 500 || seen.has(value)) continue;
    seen.add(value);
    out.push(value);
  }
  return out;
}

/**
 * 合并同供应商模型选项：懒加载结果 → 静态 models 兜底 → 默认模型 → 当前选中模型；去重保序。
 * 只涉及传入的 providerId 与调用方给的 fetched（fetched 必须来自同一已保存供应商）。
 */
export function mergeAiWritingModelOptions(input: AiWritingModelOptionInput): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  const push = (model: unknown): void => {
    if (typeof model !== "string") return;
    const value = model.trim();
    if (!value || value.length > 500 || seen.has(value)) return;
    seen.add(value);
    out.push(value);
  };
  for (const model of normalizeAiWritingModelList(input.fetched ?? [])) push(model);
  for (const model of aiProviderDef(input.providerId)?.models ?? []) push(model);
  push(input.defaultModel ?? "");
  push(input.selectedModel ?? "");
  return out;
}

interface CachedModelList { providerId: string; models: string[]; }
let modelListCache: CachedModelList | null = null;
let inflightModelList: { providerId: string; promise: Promise<string[]> } | null = null;
let cacheGeneration = 0;

export type AiWritingModelLoader = () => Promise<AiListModelsResult>;

/** 取当前 provider 的缓存模型（无缓存 / 缓存属于别的供应商 ⇒ []；返回副本）。 */
export function cachedAiWritingModels(providerId: string): string[] {
  return modelListCache?.providerId === providerId ? [...modelListCache.models] : [];
}

/**
 * 懒加载当前已保存供应商的模型列表：缓存命中直接返回；同 provider 在途请求去重；失败静默 []。
 * `load` 可注入便于单测（缺省 = native.aiListModels()，不传 draft = 用已保存配置）。
 */
export async function fetchAiWritingModels(
  providerId: string,
  load: AiWritingModelLoader = () => native.aiListModels(),
): Promise<string[]> {
  const cached = cachedAiWritingModels(providerId);
  if (cached.length > 0) return cached;
  if (inflightModelList && inflightModelList.providerId === providerId) return inflightModelList.promise;
  const generation = cacheGeneration;
  const request = Promise.resolve()
    .then(() => load())
    .then((result) => {
      if (!result?.ok) return [];
      const models = normalizeAiWritingModelList(result.models);
      // 设置保存 / 供应商切换导致缓存作废后，旧请求的结果不再写回缓存。
      if (models.length > 0 && generation === cacheGeneration) modelListCache = { providerId, models };
      return models;
    })
    .catch(() => []);
  const entry = { providerId, promise: request };
  inflightModelList = entry;
  void request.finally(() => { if (inflightModelList === entry) inflightModelList = null; });
  return request;
}

/** 设置保存 / 供应商切换后作废缓存与在途登记；下一次打开菜单重新拉取。 */
export function invalidateAiWritingModelCache(): void {
  modelListCache = null;
  inflightModelList = null;
  cacheGeneration += 1;
}
