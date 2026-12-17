// @vitest-environment jsdom
/**
 * 261217：配置 AI 助手并开启后，已挂载的 AI 页要立刻可用（旧实现必须重启 App）。
 * 锁：refreshSettings 同时刷新 enabled（localStorage）与 settings（原生配置）。
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ aiGetSettings: vi.fn() }));
vi.mock("../bridge", () => ({ bridge: { aiGetSettings: h.aiGetSettings } }));

import { getSnapshot, refreshSettings } from "./aiChatStore";

const SETTINGS = { baseUrl: "https://api.deepseek.com/v1", model: "deepseek-chat", temperature: 0.7, reasoningEffort: null, thinking: null, hasKey: true, keyTail: "****abcd" };

describe("aiChatStore.refreshSettings（261217）", () => {
  beforeEach(() => { localStorage.clear(); h.aiGetSettings.mockReset(); h.aiGetSettings.mockResolvedValue(SETTINGS); });

  it("开启开关 + 保存配置后立刻生效：enabled=true 且 settings 更新（不重启）", async () => {
    localStorage.setItem("lakex-local-notes-mobile.ai.enabled", "0");
    refreshSettings();
    await Promise.resolve(); await Promise.resolve();
    expect(getSnapshot().enabled).toBe(false);

    localStorage.setItem("lakex-local-notes-mobile.ai.enabled", "1");
    h.aiGetSettings.mockResolvedValue({ ...SETTINGS, model: "deepseek-reasoner" });
    refreshSettings();
    await Promise.resolve(); await Promise.resolve();
    expect(getSnapshot().enabled).toBe(true);
    expect(getSnapshot().settings?.model).toBe("deepseek-reasoner");
  });
});
