import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AiListModelsResult } from "../../core/aiProviders";
import {
  cachedAiWritingModels,
  fetchAiWritingModels,
  invalidateAiWritingModelCache,
  mergeAiWritingModelOptions,
  normalizeAiWritingModelList,
} from "./aiWritingModels";

beforeEach(() => { invalidateAiWritingModelCache(); });

describe("AI 写作模型选项合并（同供应商）", () => {
  it("懒加载 + 静态兜底 + 默认/当前：去重保序，不混其他供应商", () => {
    const options = mergeAiWritingModelOptions({
      providerId: "deepseek",
      fetched: ["deepseek-v4-pro", "deepseek-chat", "deepseek-chat", "  deepseek-flash  "],
      defaultModel: "deepseek-flash",
      selectedModel: "my-custom-model",
    });
    expect(options).toEqual(["deepseek-v4-pro", "deepseek-chat", "deepseek-flash", "deepseek-reasoner", "my-custom-model"]);
    expect(options).not.toContain("gpt-4o");
    expect(options).not.toContain("qwen-plus");
    expect(options).not.toContain("glm-5.3");
  });

  it("自定义供应商无静态列表：至少包含默认/当前模型；空值忽略", () => {
    expect(mergeAiWritingModelOptions({ providerId: "custom", fetched: [], defaultModel: "my-model", selectedModel: "my-model" })).toEqual(["my-model"]);
    expect(mergeAiWritingModelOptions({ providerId: "custom", fetched: [], defaultModel: "", selectedModel: "" })).toEqual([]);
    expect(mergeAiWritingModelOptions({ providerId: "custom", fetched: ["  "], defaultModel: null, selectedModel: null })).toEqual([]);
  });

  it("normalize 清洗：非字符串/空/重复/超长丢弃", () => {
    expect(normalizeAiWritingModelList([1, " a ", "", null, "a", "b", "x".repeat(501)])).toEqual(["a", "b"]);
    expect(normalizeAiWritingModelList(null)).toEqual([]);
    expect(normalizeAiWritingModelList({})).toEqual([]);
  });
});

describe("AI 写作模型列表懒加载（缓存 / 在途去重 / 失败回落）", () => {
  it("同 provider 在途请求共享一个 promise；成功后按 provider 缓存；别的 provider 无缓存", async () => {
    let resolveModels!: (value: AiListModelsResult) => void;
    const loader = vi.fn(() => new Promise<AiListModelsResult>((resolve) => { resolveModels = resolve; }));
    const first = fetchAiWritingModels("deepseek", loader);
    const second = fetchAiWritingModels("deepseek", loader);
    await Promise.resolve(); // loader 在微任务里发起；在途登记是同步的
    expect(loader).toHaveBeenCalledTimes(1);
    resolveModels({ ok: true, models: ["deepseek-v4-pro", "deepseek-chat", "deepseek-chat"] });
    await expect(first).resolves.toEqual(["deepseek-v4-pro", "deepseek-chat"]);
    await expect(second).resolves.toEqual(["deepseek-v4-pro", "deepseek-chat"]);
    expect(cachedAiWritingModels("deepseek")).toEqual(["deepseek-v4-pro", "deepseek-chat"]);
    expect(cachedAiWritingModels("openai")).toEqual([]);
    // 缓存命中：不再调用 loader
    await expect(fetchAiWritingModels("deepseek", loader)).resolves.toEqual(["deepseek-v4-pro", "deepseek-chat"]);
    expect(loader).toHaveBeenCalledTimes(1);
  });

  it("失败 / 抛错静默回落 []，不缓存；下次可重试；invalidate 后重新拉取", async () => {
    const failing = vi.fn(async (): Promise<AiListModelsResult> => ({ ok: false, error: "not found" }));
    await expect(fetchAiWritingModels("deepseek", failing)).resolves.toEqual([]);
    expect(cachedAiWritingModels("deepseek")).toEqual([]);
    const throwing = vi.fn(async (): Promise<AiListModelsResult> => { throw new Error("network"); });
    await expect(fetchAiWritingModels("deepseek", throwing)).resolves.toEqual([]);
    const ok = vi.fn(async (): Promise<AiListModelsResult> => ({ ok: true, models: ["deepseek-v4-pro"] }));
    await expect(fetchAiWritingModels("deepseek", ok)).resolves.toEqual(["deepseek-v4-pro"]);
    expect(cachedAiWritingModels("deepseek")).toEqual(["deepseek-v4-pro"]);
    invalidateAiWritingModelCache();
    expect(cachedAiWritingModels("deepseek")).toEqual([]);
    const again = vi.fn(async (): Promise<AiListModelsResult> => ({ ok: true, models: ["deepseek-chat"] }));
    await expect(fetchAiWritingModels("deepseek", again)).resolves.toEqual(["deepseek-chat"]);
    expect(again).toHaveBeenCalledTimes(1);
  });

  it("invalidate 后旧请求晚到不写回缓存（设置保存/供应商切换后不残留旧列表）", async () => {
    let resolveOld!: (value: AiListModelsResult) => void;
    const oldRequest = fetchAiWritingModels("deepseek", () => new Promise<AiListModelsResult>((resolve) => { resolveOld = resolve; }));
    invalidateAiWritingModelCache();
    const fresh = await fetchAiWritingModels("deepseek", async () => ({ ok: true, models: ["fresh-model"] }));
    expect(fresh).toEqual(["fresh-model"]);
    resolveOld({ ok: true, models: ["stale-model"] });
    await oldRequest;
    expect(cachedAiWritingModels("deepseek")).toEqual(["fresh-model"]);
  });
});
