// @vitest-environment jsdom
/**
 * 261231 第三轮：AI 写作模型选择（设置默认 + 会话覆盖 + 设置变更即时刷新 + 请求快照透传 model）。
 * 断言：默认模型来自设置；选择器选项只含同供应商（懒加载 + 静态兜底 + 默认/当前）；
 * 覆盖不落库/不改设置；切换会话/新建保持；只改 Key/温度保留覆盖；默认模型/供应商变化清覆盖；
 * 发送与重试都带当前生效 model；设置保存事件通知刷新。
 */
import fs from "node:fs";
import { act, useState } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type ProviderView = { id: string; protocol: "openai-compatible"; baseUrl: string; model: string; temperature: number; thinking?: "enabled" | "disabled"; hasApiKey: boolean };
type SettingsView = { version: 1; activeProviderId: string; providers: ProviderView[] };

const h = vi.hoisted(() => ({
  runAiChat: vi.fn(),
  cancelAiChat: vi.fn(async () => undefined),
  settings: null as unknown as { version: 1; activeProviderId: string; providers: Array<Record<string, unknown>> },
  loadAiSettings: vi.fn(async () => h.settings),
  aiListModels: vi.fn(),
  aiSaveSettings: vi.fn(),
  native: {
    aiWritingList: vi.fn(),
    aiWritingGet: vi.fn(),
    aiWritingCreate: vi.fn(),
    aiWritingAppendMessage: vi.fn(),
    aiWritingUpdateMessage: vi.fn(),
    aiWritingDelete: vi.fn(),
    aiWritingDeleteLastAssistant: vi.fn(),
    aiWritingComposer: vi.fn(),
    aiWritingRename: vi.fn(),
    pickAiLocalFiles: vi.fn(async () => []),
    onAiStream: vi.fn(() => () => {}),
    readNoteCaches: vi.fn(async () => ({ markdown: "资料正文", plain: "资料正文" })),
    readNote: vi.fn(async () => ({ content: "" })),
    readQuickNote: vi.fn(async () => ({ content: { text: "小记正文" } })),
  },
}));

vi.mock("../../lib/ai", () => ({
  runAiChat: h.runAiChat,
  cancelAiChat: h.cancelAiChat,
  newAiRequestId: () => "req-1",
  loadAiSettings: h.loadAiSettings,
}));
vi.mock("../../lib/native", () => ({ native: { ...h.native, aiListModels: h.aiListModels, aiSaveSettings: h.aiSaveSettings } }));

import { useAiWriting } from "./useAiWriting";
import { invalidateAiWritingModelCache } from "./aiWritingModels";
import { AI_SETTINGS_CHANGED_EVENT, notifyAiSettingsChanged } from "../../lib/aiSettingsEvents";

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot> | null = null;
const flush = (ms = 30) => act(async () => { await new Promise((resolve) => setTimeout(resolve, ms)); });

const providerView = (id: string, model: string, over: Record<string, unknown> = {}): ProviderView => ({
  id, protocol: "openai-compatible", baseUrl: "https://api.example.com/v1", model, temperature: 0.7,
  hasApiKey: true, ...(id === "deepseek" ? { thinking: "disabled" as const } : {}), ...over,
});

const conversation = (overrides: Record<string, unknown> = {}) => ({
  id: "c1", mode: "chat", title: "旧会话", promptText: null, docRefs: [], createdAt: "2026-12-30T00:00:00.000Z", updatedAt: "2026-12-30T00:00:00.000Z", ...overrides,
});
const message = (overrides: Record<string, unknown> = {}) => ({
  id: "m1", conversationId: "c1", role: "user", content: "问题", reasoning: null, durationMs: null,
  stopped: false, error: null, attachRefs: [], sortOrder: 0, createdAt: "2026-12-30T00:00:00.000Z", ...overrides,
});
const C1_MESSAGES = [
  message({ id: "u1", role: "user", content: "旧提问", sortOrder: 0 }),
  message({ id: "a1", role: "assistant", content: "旧回答", sortOrder: 1, durationMs: 1000 }),
];

function Harness() {
  const [active, setActive] = useState(true);
  const controller = useAiWriting({ active });
  return (
    <div>
      <button type="button" onClick={() => setActive(false)}>away</button>
      <button type="button" onClick={() => setActive(true)}>back</button>
      <output data-testid="state">{JSON.stringify({
        modelName: controller.modelName,
        modelOptions: controller.modelOptions,
        modelListLoading: controller.modelListLoading,
        ready: controller.ready,
        input: controller.input,
        activeId: controller.activeConversation?.id ?? null,
        messages: controller.messages.map((item) => item.id),
      })}</output>
      <button type="button" onClick={() => controller.loadModels()}>load-models</button>
      <button type="button" onClick={() => controller.selectModel("deepseek-v4-pro")}>model-pro</button>
      <button type="button" onClick={() => controller.selectModel("deepseek-chat")}>model-chat</button>
      <button type="button" onClick={() => controller.selectModel(null)}>model-default</button>
      <button type="button" onClick={() => controller.selectConversation("c1")}>select-c1</button>
      <button type="button" onClick={() => controller.newConversation()}>new</button>
      <button type="button" onClick={() => controller.setInput("新问题")}>type</button>
      <button type="button" onClick={() => { controller.send(); }}>send</button>
      <button type="button" onClick={() => { const list = controller.messages; controller.retryInPlace(list[list.length - 1]?.id ?? ""); }}>retry-last</button>
    </div>
  );
}

const state = (): Record<string, any> => JSON.parse(document.querySelector('[data-testid="state"]')!.textContent!);
const click = (label: string) => act(() => {
  [...document.querySelectorAll("button")].find((button) => button.textContent === label)!.click();
});
const dispatchSettingsChanged = () => act(() => { window.dispatchEvent(new Event(AI_SETTINGS_CHANGED_EVENT)); });

const deepseekSettings = (model = "deepseek-flash", over: Record<string, unknown> = {}): SettingsView => ({
  version: 1, activeProviderId: "deepseek", providers: [providerView("deepseek", model, over)],
});
const openaiSettings = (model = "gpt-4o"): SettingsView => ({
  version: 1, activeProviderId: "openai", providers: [providerView("openai", model, { baseUrl: "https://api.openai.com/v1" })],
});

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  localStorage.clear();
  localStorage.setItem("lakex-local-notes-v3.ai.enabled", "1");
  invalidateAiWritingModelCache();
  h.settings = deepseekSettings();
  h.loadAiSettings.mockClear();
  h.runAiChat.mockReset();
  h.runAiChat.mockResolvedValue({ ok: true, text: "回答" });
  h.aiListModels.mockReset();
  h.aiListModels.mockImplementation(async () => {
    const active = h.settings.activeProviderId;
    return active === "openai" ? { ok: true, models: ["gpt-4o", "gpt-4o-mini", "o4-mini"] } : { ok: true, models: ["deepseek-v4-pro", "deepseek-chat"] };
  });
  h.aiSaveSettings.mockReset();
  h.native.aiWritingList.mockReset();
  h.native.aiWritingList.mockResolvedValue([conversation()]);
  h.native.aiWritingGet.mockReset();
  h.native.aiWritingGet.mockImplementation(async (id: string) => ({ conversation: conversation({ id }), messages: C1_MESSAGES }));
  h.native.aiWritingCreate.mockReset();
  h.native.aiWritingCreate.mockImplementation(async (input: Record<string, unknown>) => conversation({ id: "new1", mode: input.mode, title: input.title }));
  h.native.aiWritingAppendMessage.mockReset();
  h.native.aiWritingAppendMessage.mockImplementation(async (input: Record<string, unknown>) => message({
    id: input.role === "user" ? "u-new" : "a-new", conversationId: input.conversationId, role: input.role, content: input.content ?? "",
  }));
  h.native.aiWritingUpdateMessage.mockReset();
  h.native.aiWritingUpdateMessage.mockImplementation(async (id: string, patch: Record<string, unknown>) => message({
    id, conversationId: "c1", role: "assistant", content: patch.content ?? "", reasoning: patch.reasoning ?? null,
    durationMs: patch.durationMs ?? null, stopped: patch.stopped ?? false, error: patch.error ?? null,
  }));
  h.native.aiWritingDelete.mockReset();
  h.native.aiWritingDelete.mockResolvedValue({ ok: true });
  h.native.aiWritingDeleteLastAssistant.mockReset();
  h.native.aiWritingDeleteLastAssistant.mockResolvedValue({ ok: true });
  h.native.aiWritingComposer.mockReset();
  h.native.aiWritingComposer.mockResolvedValue(null);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => { root!.render(<Harness />); });
});

afterEach(() => {
  act(() => { root?.unmount(); });
  host?.remove();
  root = null;
  document.body.innerHTML = "";
  localStorage.clear();
  vi.unstubAllGlobals();
});

describe("模型选择：默认 / 会话覆盖 / 请求透传", () => {
  it("设置里的模型 = 默认；选项 = 同供应商懒加载 + 静态兜底 + 默认值（不混其他供应商）；懒加载缓存 + 在途去重", async () => {
    await flush();
    expect(state().modelName).toBe("deepseek-flash");
    expect(state().modelOptions).toEqual(["deepseek-flash", "deepseek-v4-pro", "deepseek-chat", "deepseek-reasoner"]);
    expect(h.aiListModels).not.toHaveBeenCalled(); // 未打开菜单不拉取
    click("load-models");
    click("load-models"); // 在途/缓存去重
    await flush();
    expect(h.aiListModels).toHaveBeenCalledTimes(1);
    expect(state().modelListLoading).toBe(false);
    expect(state().modelOptions).toEqual(["deepseek-v4-pro", "deepseek-chat", "deepseek-flash", "deepseek-reasoner"]);
    expect(state().modelOptions).not.toContain("gpt-4o");
    expect(state().modelOptions).not.toContain("qwen-plus");
    click("load-models");
    await flush();
    expect(h.aiListModels).toHaveBeenCalledTimes(1); // 缓存命中
  });

  it("写作区选择 = 本次会话覆盖：不落库/不改设置；切换会话/新建保持；发送与重试都带生效 model", async () => {
    await flush();
    click("model-pro");
    expect(state().modelName).toBe("deepseek-v4-pro");
    expect(h.aiSaveSettings).not.toHaveBeenCalled();
    expect(h.settings.activeProviderId === "deepseek" && (h.settings.providers[0] as { model: string }).model).toBe("deepseek-flash");

    click("new");
    expect(state().modelName).toBe("deepseek-v4-pro"); // 新建保持
    click("select-c1");
    await flush();
    expect(state().activeId).toBe("c1");
    expect(state().modelName).toBe("deepseek-v4-pro"); // 切会话保持

    // 重试：带当前生效模型
    click("retry-last");
    await flush(80);
    expect(h.runAiChat).toHaveBeenCalledTimes(1);
    expect(h.runAiChat.mock.calls[0][4]).toMatchObject({ model: "deepseek-v4-pro" });
    expect(state().messages).toEqual(["u1", "a-new"]);

    // 之后发送：同样带当前生效模型
    click("type");
    click("send");
    await flush(80);
    expect(h.runAiChat).toHaveBeenCalledTimes(2);
    expect(h.runAiChat.mock.calls[1][4]).toMatchObject({ model: "deepseek-v4-pro" });

    // 选回默认 = 清空覆盖；不改设置
    click("model-default");
    expect(state().modelName).toBe("deepseek-flash");
    expect(h.aiSaveSettings).not.toHaveBeenCalled();
  });
});

describe("设置变更即时刷新（window 事件）", () => {
  it("只改 Key/温度等：保留会话覆盖并作废模型列表缓存；默认模型变化：清覆盖回到新默认", async () => {
    await flush();
    click("model-pro");
    click("load-models");
    await flush();
    expect(h.aiListModels).toHaveBeenCalledTimes(1);
    expect(state().modelName).toBe("deepseek-v4-pro");

    // 同供应商同默认模型，仅 baseUrl/Key/温度变化 ⇒ 保留覆盖；缓存作废（下次打开重拉）
    h.settings = deepseekSettings("deepseek-flash", { baseUrl: "https://api.deepseek.com/v2", temperature: 0.2 });
    dispatchSettingsChanged();
    await flush();
    expect(state().modelName).toBe("deepseek-v4-pro");
    click("load-models");
    await flush();
    expect(h.aiListModels).toHaveBeenCalledTimes(2);
    expect(state().modelOptions).toContain("deepseek-v4-pro");

    // 默认模型变化 ⇒ 清除会话覆盖，回到新默认
    h.settings = deepseekSettings("deepseek-chat");
    dispatchSettingsChanged();
    await flush();
    expect(state().modelName).toBe("deepseek-chat");
    expect(state().modelOptions).toContain("deepseek-chat");
  });

  it("供应商变化：清覆盖、回到新供应商默认；选项只用新供应商模型（静态 + 新拉取），不残留旧供应商", async () => {
    await flush();
    click("model-pro");
    click("load-models");
    await flush();
    expect(state().modelOptions).toContain("deepseek-v4-pro");

    h.settings = openaiSettings("gpt-4o");
    dispatchSettingsChanged();
    await flush();
    expect(state().modelName).toBe("gpt-4o");
    expect(state().ready).toBe(true);
    expect(state().modelOptions).not.toContain("deepseek-v4-pro");
    expect(state().modelOptions).not.toContain("deepseek-flash");
    expect(state().modelOptions).toEqual(expect.arrayContaining(["gpt-4o-mini", "gpt-4o", "gpt-4.1-mini", "gpt-4.1", "o4-mini"]));

    click("load-models");
    await flush();
    expect(h.aiListModels).toBeCalledTimes(2); // 旧缓存已作废，新供应商重新拉取
    expect(state().modelOptions).toContain("o4-mini");
    expect(state().modelOptions).not.toContain("deepseek-v4-pro");
  });

  it("离开空间期间设置已变：重新进入时作废旧模型列表缓存并重拉（不残留旧供应商/旧 Key 的列表）", async () => {
    await flush();
    h.aiListModels.mockImplementationOnce(async () => ({ ok: true, models: ["deepseek-v4-pro", "deepseek-old-only"] }));
    click("load-models");
    await flush();
    expect(h.aiListModels).toHaveBeenCalledTimes(1);
    expect(state().modelOptions).toContain("deepseek-old-only"); // 仅接口返回、不在静态兜底里

    click("away"); // active=false：事件监听移除，期间设置变化不会派发到本 hook
    h.settings = deepseekSettings("deepseek-flash", { baseUrl: "https://api.deepseek.com/v2" });
    h.aiListModels.mockImplementationOnce(async () => ({ ok: true, models: ["deepseek-v5-preview"] }));
    click("back"); // 重新进入 ⇒ 旧缓存作废、旧 fetched 清空
    await flush();
    expect(state().modelOptions).not.toContain("deepseek-old-only");
    click("load-models");
    await flush();
    expect(h.aiListModels).toHaveBeenCalledTimes(2);
    expect(state().modelOptions).toContain("deepseek-v5-preview");
    expect(state().modelOptions).not.toContain("deepseek-old-only");
  });

  it("设置保存成功会派发事件（settings scope / AI 开关接入同一轻量事件）", () => {
    const listener = vi.fn();
    window.addEventListener(AI_SETTINGS_CHANGED_EVENT, listener);
    notifyAiSettingsChanged();
    window.removeEventListener(AI_SETTINGS_CHANGED_EVENT, listener);
    expect(listener).toHaveBeenCalledTimes(1);
    const read = (rel: string) => fs.readFileSync(new URL(rel, import.meta.url), "utf8");
    const scope = read("../../components/app/settings/useSettingsPanelScope.tsx");
    expect(scope).toMatch(/await native\.aiSaveSettings\(patch\)[\s\S]{0,160}notifyAiSettingsChanged\(\)/);
    const section = read("../../components/app/settings/sections/AiSection.tsx");
    expect(section).toMatch(/saveAiEnabled\(checked\)[\s\S]{0,300}notifyAiSettingsChanged\(\)/);
  });
});
