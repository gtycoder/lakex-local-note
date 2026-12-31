import { describe, expect, it, vi } from "vitest";

// registerAi 的 ai_chat 处理器调的就是这个函数：mock 掉它才能断言「请求级模型有没有替换 provider.model」。
vi.mock("./aiClient.js", () => ({
  aiChat: vi.fn(async () => "回复"),
  aiTestProvider: vi.fn(async () => ({ ok: true })),
  aiListModels: vi.fn(async () => []),
  defaultAiClientFactory: vi.fn(),
}));
vi.mock("electron", () => ({
  safeStorage: {
    isEncryptionAvailable: () => false,
    encryptString: (value: Buffer) => Buffer.from(value),
    decryptString: (buf: Buffer) => buf.toString(),
  },
  net: { fetch: vi.fn() },
}));

import type { IpcMainInvokeEvent } from "electron";
import { aiChat } from "./aiClient.js";
import { registerAiIpc } from "../ipc/registerAi.js";
import type { IpcRegistrar } from "../ipc/registrar.js";
import type { Store } from "../store.js";
import { defaultAiProviderConfig, type AiSettings } from "../../src/core/aiProviders.js";

/**
 * ai_chat IPC：请求级 model 覆盖接线（261231 第三轮 AI 写作模型选择）。
 * 只替换本次调用的 provider.model；Key / baseUrl / provider id 不动；不传/非法值行为不变。
 */
interface Captured {
  channel: string;
  handler: (event: IpcMainInvokeEvent, ...args: unknown[]) => unknown;
}

function captureIpc(): { ipc: IpcRegistrar; events: Captured[] } {
  const events: Captured[] = [];
  const ipc = {
    handle: () => {},
    handleEvent: (channel: string, handler: Captured["handler"]) => { events.push({ channel, handler }); },
    registry: new Map(),
  } as unknown as IpcRegistrar;
  return { ipc, events };
}

function settingsFor(id: string, over: Record<string, unknown> = {}): AiSettings {
  const provider = { ...defaultAiProviderConfig(id), baseUrl: "https://api.deepseek.com/v1", apiKey: "sk-test", model: "test-model", ...over };
  return { version: 1, activeProviderId: id, providers: { [id]: provider } };
}

async function invokeChat(settings: AiSettings, requestId: string, messages: unknown, options?: unknown) {
  const { ipc, events } = captureIpc();
  registerAiIpc(ipc, { settingsRepository: { getAiSettings: () => settings } } as unknown as Store);
  const entry = events.find((e) => e.channel === "ai_chat");
  expect(entry, "必须注册 ai_chat 通道").toBeTruthy();
  const args = options === undefined ? [requestId, messages] : [requestId, messages, options];
  const send = vi.fn();
  const event = { sender: { send } } as unknown as IpcMainInvokeEvent;
  return { result: await entry?.handler(event, ...args) };
}

describe("ai_chat IPC：请求级 model 覆盖", () => {
  it("{ model } ⇒ 只替换本次 provider.model；Key / baseUrl / provider id 不动，设置不落盘", async () => {
    vi.mocked(aiChat).mockClear();
    const settings = settingsFor("deepseek");
    const snapshot = JSON.stringify(settings);
    const { result } = await invokeChat(settings, "ai-1", [{ role: "user", content: "hi" }], { model: "  deepseek-v4-pro  " });
    expect(result).toEqual({ ok: true, text: "回复" });
    const call = vi.mocked(aiChat).mock.calls[0][0];
    expect(call.provider.model).toBe("deepseek-v4-pro");
    expect(call.provider.id).toBe("deepseek");
    expect(call.provider.baseUrl).toBe("https://api.deepseek.com/v1");
    expect(call.provider.apiKey).toBe("sk-test");
    expect(call.provider.temperature).toBe(settings.providers.deepseek.temperature);
    expect(JSON.stringify(settings), "不修改设置对象").toBe(snapshot);
  });

  it("不传 model（含只传 thinking）⇒ provider.model 为空设置值，行为不变", async () => {
    vi.mocked(aiChat).mockClear();
    await invokeChat(settingsFor("deepseek"), "ai-2", [{ role: "user", content: "hi" }]);
    expect(vi.mocked(aiChat).mock.calls[0][0].provider.model).toBe("test-model");
    expect(vi.mocked(aiChat).mock.calls[0][0].provider).toMatchObject({ id: "deepseek", model: "test-model" });

    vi.mocked(aiChat).mockClear();
    await invokeChat(settingsFor("deepseek"), "ai-3", [{ role: "user", content: "hi" }], { thinking: "enabled" });
    expect(vi.mocked(aiChat).mock.calls[0][0].provider.model).toBe("test-model");
    expect(vi.mocked(aiChat).mock.calls[0][0].thinkingOverride).toBe("enabled");
  });

  it("坏 model 值 ⇒ 忽略覆盖（不抛错，仍用 provider.model）", async () => {
    for (const bad of ["", "   ", 42, null, {}, { model: 1 }, { model: null }, { model: "a\nb" }, { model: "x".repeat(501) }]) {
      vi.mocked(aiChat).mockClear();
      const { result } = await invokeChat(settingsFor("deepseek"), "ai-4", [{ role: "user", content: "hi" }], bad);
      expect(result).toEqual({ ok: true, text: "回复" });
      expect(vi.mocked(aiChat).mock.calls[0][0].provider.model, "坏值必须回落 provider.model：" + JSON.stringify(bad)).toBe("test-model");
    }
  });

  it("与 thinking 覆盖共存：provider.model 被替换、thinkingOverride 照常传", async () => {
    vi.mocked(aiChat).mockClear();
    await invokeChat(settingsFor("deepseek"), "ai-5", [{ role: "user", content: "hi" }], { model: "deepseek-reasoner", thinking: "disabled", streamReasoning: false });
    const call = vi.mocked(aiChat).mock.calls[0][0];
    expect(call.provider.model).toBe("deepseek-reasoner");
    expect(call.thinkingOverride).toBe("disabled");
  });
});
