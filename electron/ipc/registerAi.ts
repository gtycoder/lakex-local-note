import type { IpcMainInvokeEvent } from "electron";
import type { IpcRegistrar } from "./registrar.js";
import { Store } from "../store.js";
import { assertMessages } from "../ai/aiChatMessages.js";
import { parseThinkingOverride } from "../ai/aiThinking.js";
import { parseModelOverride } from "../ai/aiModel.js";
import { createAiStreamFramer } from "../ai/aiStreamFramer.js";
import { importColdModule } from "../lazyImport.js";
import { activeAiProvider, aiBaseUrlChangeError, aiSettingsView, mergeAiSettings, validateAiBaseUrl, type AiChatRequestOptions, type AiProviderConfig, type AiProviderPatch, type AiSettings, type AiSettingsPatch } from "../../src/core/aiProviders.js";
import { aiErrorInfo, aiErrorMessage } from "../../src/core/aiErrors.js";
import { perfMessage } from "../../src/core/logFormat.js";
import { IpcInputError } from "../ipcLimits.js";
import { log } from "../logger.js";

/**
 * AI IPC（P0）：设置读写 / 连通性测试 / 流式对话 / 取消。
 *
 * 红线：
 * - 供应商调用只在主进程（渲染层 CSP 挡死外发）；Key 绝不出主进程，设置视图是脱敏的。
 * - 参数设上限（防超长/超多消息），坏输入抛 AppError(InvalidInput) 由 registrar 统一编码。
 * - 流式经 ai:stream 事件推给发起窗口；HTTP 调用方（webApiServer 的 stub event）自动变 no-op。
 */

/** 冷模块懒加载：openai SDK / 内容解析 / 本机附件（unpdf、sharp 经其内部再懒加载）。 */
const loadAiClient = () => importColdModule("AI 客户端模块", () => import("../ai/aiClient.js"));
const loadAiContent = () => importColdModule("AI 内容解析模块", () => import("../ai/aiContentResolver.js"));
const loadLocalAttachments = () => importColdModule("AI 本机附件模块", () => import("../ai/localAttachments.js"));

/**
 * 草稿（未保存值）叠加到当前配置上做测试/拉列表：未给的字段沿用已存值（包括 Key）。
 * SEC-01：先用 aiBaseUrlChangeError 守门——草稿改 baseUrl 时必须自带 apiKey，
 * 否则 mergeAiSettings 会沿用已存 Key 并把它发往渲染层指定的任意地址。
 */
function resolveDraftProvider(settings: AiSettings, draft: unknown): { provider: AiProviderConfig | null; error?: string } {
  const d = (draft && typeof draft === "object" ? draft : {}) as AiProviderPatch;
  const id = typeof d.id === "string" && d.id ? d.id : settings.activeProviderId;
  const error = aiBaseUrlChangeError(settings.providers[id], { ...d, id });
  if (error) return { provider: null, error };
  const merged = mergeAiSettings(settings, { providers: [{ ...d, id }] });
  return { provider: merged.providers[id] ?? null };
}

export function registerAiIpc(ipc: IpcRegistrar, store: Store): void {
  const inflight = new Map<string, { controller: AbortController; flushStream: () => void }>();

  ipc.handle("ai_get_settings", () => aiSettingsView(store.settingsRepository.getAiSettings()));

  ipc.handle("ai_save_settings", (patch: unknown) => {
    const current = store.settingsRepository.getAiSettings();
    const nextPatch = (patch && typeof patch === "object" ? patch : {}) as AiSettingsPatch;
    // SEC-01：保存与草稿同一条准入——改存 baseUrl 后，**每次正常对话**都会把 Key 发往该地址。
    for (const p of nextPatch.providers ?? []) {
      if (!p || typeof p.id !== "string" || !p.id) continue;
      const error = aiBaseUrlChangeError(current.providers[p.id], p);
      if (error) throw new IpcInputError(error);
    }
    const merged = mergeAiSettings(current, nextPatch);
    store.settingsRepository.saveAiSettings(merged);
    return aiSettingsView(merged);
  });

  // 连通测试：可传**未保存的草稿**（baseUrl/model/apiKey/高级项），未给的字段沿用已存值。
  // 返回 retryable 让渲染层实现"分级保存"：鉴权/模型类错误硬拦，网络/限流允许用户仍要保存。
  ipc.handle("ai_test_connection", async (draft: unknown) => {
    const { provider, error } = resolveDraftProvider(store.settingsRepository.getAiSettings(), draft);
    if (error) return { ok: false, error };
    if (!provider) return { ok: false, error: "未配置供应商" };
    const { aiTestProvider } = await loadAiClient();
    return aiTestProvider(provider);
  });

  // 模型列表：OpenAI 兼容 GET /models；端点不实现时返回 ok:false（渲染层回落手填）。
  ipc.handle("ai_list_models", async (draft: unknown) => {
    const { provider, error } = resolveDraftProvider(store.settingsRepository.getAiSettings(), draft);
    if (error) return { ok: false, error };
    if (!provider) return { ok: false, error: "未配置供应商" };
    if (!provider.apiKey) return { ok: false, error: "未配置 API Key" };
    if (!provider.baseUrl) return { ok: false, error: "未配置 Base URL" };
    try {
      const { aiListModels } = await loadAiClient();
      return { ok: true, models: await aiListModels(provider) };
    } catch (err) {
      const info = aiErrorInfo(err);
      return { ok: false, error: info.message, retryable: info.retryable };
    }
  });

  // 第三参 = 可选的请求选项（AiChatRequestOptions）。
  // 坏值不抛错（parseThinkingOverride 收敛成 undefined），避免旧渲染层/历史脏值让对话直接失败。
  ipc.handleEvent("ai_chat", async (event: IpcMainInvokeEvent, requestId: unknown, messages: unknown, requestOptions?: unknown) => {
    const id = typeof requestId === "string" && requestId ? requestId : "ai-" + Date.now();
    const provider = activeAiProvider(store.settingsRepository.getAiSettings());
    if (!provider || !provider.apiKey || !provider.model) return { ok: false, error: "尚未配置 AI 供应商（设置 - AI）" };
    // SEC-01 收尾：A 批之前可能已把异常 baseUrl 存进设置（当时没有准入）⇒ 对话前再校验一次，
    // 避免「已存 Key + 脏地址」在正常对话里继续外发。
    const baseUrlError = validateAiBaseUrl(provider.baseUrl);
    if (baseUrlError) return { ok: false, error: "AI 服务地址无效：" + baseUrlError + "（请到 设置 → AI 助手 重新填写）" };
    const controller = new AbortController();
    // 261227：流式增量按 ~16ms 合帧（每请求独立缓冲；首个 delta 立即发；完成/错误/取消前强制 flush）。
    const stream = createAiStreamFramer({
      requestId: id,
      send: (packet) => {
        try { event.sender.send("ai:stream", packet); } catch { /* 窗口已关 */ }
      },
    });
    inflight.set(id, { controller, flushStream: () => stream.flush() });
    const options = requestOptions as AiChatRequestOptions | undefined;
    const streamReasoning = options?.streamReasoning !== false;
    // 模型请求级覆盖（261231 第三轮 AI 写作模型选择）：只替换本次 provider.model，不改 Key/baseUrl/provider id；
    // 不传 / 非法值 ⇒ chatProvider 就是原 provider 对象（行为逐字节不变）。
    const modelOverride = parseModelOverride(requestOptions);
    const chatProvider = modelOverride ? { ...provider, model: modelOverride } : provider;
    const startedAt = performance.now();
    let prepareMs: number | undefined;
    let firstTextMs: number | undefined;
    let lastTextAt: number | undefined;
    let maxTextGapMs = 0;
    let textChunks = 0;
    let chars = 0;
    let reasoning = "";
    try {
      // 冷模块（openai SDK / 内容解析 / 本机附件）只在真正调用对话时加载。
      const [{ aiChat }, { resolveAiMessages }, { registeredLocalFileReader }] = await Promise.all([
        loadAiClient(), loadAiContent(), loadLocalAttachments(),
      ]);
      const resolved = await resolveAiMessages(assertMessages(messages), store.orphanLifecycle, registeredLocalFileReader);
      prepareMs = performance.now() - startedAt;
      // 「深度思考」开关（261116 用户裁决）：只在 provider 支持 thinking 时生效，否则忽略（不伪造参数）。
      const thinkingOverride = parseThinkingOverride(requestOptions);
      const text = await aiChat({
        provider: chatProvider,
        messages: resolved,
        signal: controller.signal,
        thinkingOverride,
        onDelta: (delta) => {
          const at = performance.now();
          if (firstTextMs === undefined && /\S/.test(delta)) firstTextMs = at - startedAt;
          if (lastTextAt !== undefined) maxTextGapMs = Math.max(maxTextGapMs, at - lastTextAt);
          lastTextAt = at;
          textChunks += 1;
          chars += delta.length;
          stream.pushText(delta);
        },
        onReasoning: (delta) => {
          reasoning += delta;
          if (streamReasoning) stream.pushReasoning(delta);
        },
      });
      return reasoning ? { ok: true, text, reasoning } : { ok: true, text };
    } catch (err) {
      return { ok: false, error: aiErrorMessage(err), ...(!streamReasoning && reasoning ? { reasoning } : {}) };
    } finally {
      inflight.delete(id);
      // 完成/失败前强制 flush 剩余增量（保留到 handler promise resolve 之前）。
      stream.close();
      log.perf.info(perfMessage("ai.chat", performance.now() - startedAt, {
        provider: provider.id, prepareMs, firstTextMs, maxTextGapMs, textChunks, chars, stopped: controller.signal.aborted,
      }));
    }
  });

  ipc.handle("ai_cancel", (requestId: unknown) => {
    if (typeof requestId !== "string") return;
    const pending = inflight.get(requestId);
    if (!pending) return;
    // 取消前先 flush：渲染层收到取消确认时不会漏掉已到主进程的增量。
    pending.flushStream();
    pending.controller.abort();
  });
}
