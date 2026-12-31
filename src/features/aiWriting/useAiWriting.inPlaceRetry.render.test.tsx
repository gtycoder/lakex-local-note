// @vitest-environment jsdom
/**
 * A10 重试（含内部 retryInPlace，261231 第三轮文案「重试」）控制器护栏：
 * - 复用 delete-last-assistant IPC + 同会话重生成：不新建会话、不重复追加用户提问；
 * - 只允许最新一条助手回复（最后一条消息且前一条是用户提问）；生成中/哨兵期间拒绝；
 * - 请求快照在点击时捕获；错误 / 停止语义沿用 runAssistant；占位写入失败时 UI 同步移除旧回复。
 */
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  runAiChat: vi.fn(),
  cancelAiChat: vi.fn(async () => undefined),
  loadAiSettings: vi.fn(async () => ({ activeProviderId: "deepseek", providers: [{ id: "deepseek", label: "DeepSeek", hasApiKey: true, model: "deepseek-chat" }] })),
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
vi.mock("../../lib/native", () => ({ native: h.native }));

import { useAiWriting } from "./useAiWriting";

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot> | null = null;
const flush = (ms = 30) => act(async () => { await new Promise((resolve) => setTimeout(resolve, ms)); });

const conversation = (overrides: Record<string, unknown> = {}) => ({
  id: "c1", mode: "chat", title: "周报整理", promptText: null, docRefs: [], createdAt: "2026-12-30T00:00:00.000Z", updatedAt: "2026-12-30T00:00:00.000Z", ...overrides,
});
const message = (overrides: Record<string, unknown> = {}) => ({
  id: "m1", conversationId: "c1", role: "user", content: "问题", reasoning: null, durationMs: null,
  stopped: false, error: null, attachRefs: [], sortOrder: 0, createdAt: "2026-12-30T00:00:00.000Z", ...overrides,
});
/** 两轮对话：u1/a1 + u2/a2（a2 = 最新助手回复）。 */
const c1Messages = () => [
  message({ id: "u1", role: "user", content: "第一问", sortOrder: 0 }),
  message({ id: "a1", role: "assistant", content: "第一答", sortOrder: 1 }),
  message({ id: "u2", role: "user", content: "第二问", sortOrder: 2 }),
  message({ id: "a2", role: "assistant", content: "旧回答", sortOrder: 3 }),
];

function Harness() {
  const controller = useAiWriting({ active: true });
  return (
    <div>
      <output data-testid="state">{JSON.stringify({
        activeId: controller.activeConversation?.id ?? null,
        busy: controller.busy,
        loadError: controller.loadError,
        input: controller.input,
        draftIds: controller.draftIds,
        promptText: controller.promptText,
        messages: controller.messages.map((item) => ({ id: item.id, role: item.role, content: item.content, stopped: item.stopped, error: item.error })),
      })}</output>
      <button type="button" onClick={() => controller.selectConversation("c1")}>select-c1</button>
      <button type="button" onClick={() => { controller.retryInPlace("a1"); }}>retry-a1</button>
      <button type="button" onClick={() => { controller.retryInPlace("a2"); }}>retry-a2</button>
      <button type="button" onClick={() => controller.setPromptText("原始要求")}>prompt-original</button>
      <button type="button" onClick={() => controller.setPromptText("改后要求")}>prompt-changed</button>
      <button type="button" onClick={() => controller.setThinking(false)}>thinking-off</button>
      <button type="button" onClick={() => controller.stop()}>stop</button>
      <button type="button" onClick={() => controller.setInput("未发送草稿")}>type-draft</button>
    </div>
  );
}

const state = (): Record<string, any> => JSON.parse(document.querySelector('[data-testid="state"]')!.textContent!);
const click = (label: string) => act(() => {
  [...document.querySelectorAll("button")].find((button) => button.textContent === label)!.click();
});

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  localStorage.clear();
  localStorage.setItem("lakex-local-notes-v3.ai.enabled", "1");
  h.runAiChat.mockReset();
  h.runAiChat.mockResolvedValue({ ok: true, text: "新回答" });
  h.cancelAiChat.mockClear();
  h.loadAiSettings.mockClear();
  h.native.aiWritingList.mockReset();
  h.native.aiWritingList.mockResolvedValue([conversation()]);
  h.native.aiWritingGet.mockReset();
  h.native.aiWritingGet.mockImplementation(async (id: string) => ({ conversation: conversation({ id }), messages: c1Messages() }));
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

describe("A10 重试（controller retryInPlace）", () => {
  it("删最后一条助手回复 + 同会话重生成：不新建会话、不重复追加用户提问、覆盖旧回复", async () => {
    await flush();
    click("select-c1");
    await flush();
    expect(state().messages).toHaveLength(4);
    click("retry-a2");
    await flush(80);

    expect(h.native.aiWritingDeleteLastAssistant).toHaveBeenCalledTimes(1);
    expect(h.native.aiWritingDeleteLastAssistant).toHaveBeenCalledWith("c1");
    expect(h.native.aiWritingCreate).not.toHaveBeenCalled();
    // 只追加助手占位，不重复追加用户提问
    expect(h.native.aiWritingAppendMessage).toHaveBeenCalledTimes(1);
    expect(h.native.aiWritingAppendMessage.mock.calls[0][0]).toMatchObject({ conversationId: "c1", role: "assistant" });
    expect(h.runAiChat).toHaveBeenCalledTimes(1);
    const requestMessages = h.runAiChat.mock.calls[0][1] as Array<{ role: string; content: unknown }>;
    const userTurns = requestMessages.filter((item) => item.role === "user");
    expect(userTurns).toHaveLength(2); // u1 + 当前提问 u2（各一次）
    expect(String(userTurns[1].content)).toBe("第二问");
    expect(state().activeId).toBe("c1");
    expect(state().messages.map((item: any) => item.id)).toEqual(["u1", "a1", "u2", "a-new"]);
    expect(state().messages[3]).toMatchObject({ role: "assistant", content: "新回答", stopped: false, error: null });
    expect(h.native.aiWritingCreate).not.toHaveBeenCalled();
  });

  it("请求快照在点击时捕获：异步期间改提示词/思考开关不影响本次重试；草稿不动", async () => {
    const pendingDelete = Promise.withResolvers<{ ok: true }>();
    h.native.aiWritingDeleteLastAssistant.mockImplementationOnce(() => pendingDelete.promise);
    await flush();
    click("select-c1");
    await flush();
    click("type-draft");
    click("prompt-original");
    click("retry-a2");
    await flush(10);
    expect(h.native.aiWritingDeleteLastAssistant).toHaveBeenCalledTimes(1);
    // 异步尚未进入生成：改提示词 / 关思考（新增/改变的都只影响之后，不影响本次快照）
    click("prompt-changed");
    click("thinking-off");
    pendingDelete.resolve({ ok: true });
    await flush(80);

    const requestMessages = h.runAiChat.mock.calls[0][1] as Array<{ role: string; content: unknown }>;
    const userTurns = requestMessages.filter((item) => item.role === "user");
    expect(String(userTurns[1].content)).toContain("【要求】原始要求");
    expect(String(userTurns[1].content)).toContain("第二问");
    expect(String(userTurns[1].content)).not.toContain("改后要求");
    expect(h.runAiChat.mock.calls[0][4]).toMatchObject({ thinking: "enabled" });
    // 输入卡草稿完全不动（重试不碰输入框/草稿）
    expect(state().input).toBe("未发送草稿");
    expect(state().draftIds).toEqual(["c1"]);
  });

  it("只允许最新一条助手回复：非最新 / 发送中哨兵拒绝，不删不建", async () => {
    await flush();
    click("select-c1");
    await flush();
    click("retry-a1"); // a1 不是最新助手回复
    await flush(20);
    expect(h.native.aiWritingDeleteLastAssistant).not.toHaveBeenCalled();
    expect(h.native.aiWritingCreate).not.toHaveBeenCalled();

    const pendingDelete = Promise.withResolvers<{ ok: true }>();
    h.native.aiWritingDeleteLastAssistant.mockImplementationOnce(() => pendingDelete.promise);
    click("retry-a2");
    await flush(10);
    click("retry-a2"); // 哨兵期间再次点击：拒绝
    await flush(10);
    expect(h.native.aiWritingDeleteLastAssistant).toHaveBeenCalledTimes(1);
    pendingDelete.resolve({ ok: true });
    await flush(80);
    expect(h.native.aiWritingDeleteLastAssistant).toHaveBeenCalledTimes(1);
    expect(state().messages[3]).toMatchObject({ id: "a-new", content: "新回答" });
  });

  it("失败语义沿用 runAssistant：错误落到新回复消息上，旧回复已被覆盖", async () => {
    h.runAiChat.mockResolvedValueOnce({ ok: false, error: "供应商 500" });
    await flush();
    click("select-c1");
    await flush();
    click("retry-a2");
    await flush(80);
    expect(h.native.aiWritingDeleteLastAssistant).toHaveBeenCalledWith("c1");
    expect(h.native.aiWritingCreate).not.toHaveBeenCalled();
    expect(h.native.aiWritingUpdateMessage).toHaveBeenCalledWith("a-new", expect.objectContaining({ error: expect.stringContaining("供应商 500") }));
    expect(state().messages[3]).toMatchObject({ id: "a-new", role: "assistant", error: expect.stringContaining("供应商 500") });
    expect(state().busy).toBe(false);
    expect(state().activeId).toBe("c1");
  });

  it("停止语义沿用：停止后新回复落库为 stopped 并保留片段", async () => {
    let resolveChat!: (value: { ok: boolean; text?: string }) => void;
    h.runAiChat.mockImplementationOnce(() => new Promise((resolve) => { resolveChat = resolve; }));
    await flush();
    click("select-c1");
    await flush();
    click("retry-a2");
    await flush(60);
    expect(h.runAiChat).toHaveBeenCalledTimes(1);
    expect(state().busy).toBe(true);
    click("stop");
    expect(h.cancelAiChat).toHaveBeenCalledWith("req-1");
    resolveChat({ ok: true, text: "部分回答" });
    await flush(80);
    expect(h.native.aiWritingUpdateMessage).toHaveBeenCalledWith("a-new", expect.objectContaining({ content: "部分回答", stopped: true }));
    expect(state().busy).toBe(false);
    expect(state().messages[3]).toMatchObject({ id: "a-new", role: "assistant", content: "部分回答", stopped: true });
  });

  it("删除成功但新占位写入失败：UI 同步移除旧回复（不留下幽灵消息）+ 页面级错误", async () => {
    h.native.aiWritingAppendMessage.mockRejectedValueOnce(new Error("写库失败"));
    await flush();
    click("select-c1");
    await flush();
    click("retry-a2");
    await flush(80);
    expect(h.native.aiWritingDeleteLastAssistant).toHaveBeenCalledTimes(1);
    expect(h.native.aiWritingAppendMessage).toHaveBeenCalledTimes(1);
    expect(h.native.aiWritingAppendMessage.mock.calls[0][0]).toMatchObject({ role: "assistant" });
    expect(String(state().loadError)).toContain("写库失败");
    // 旧 a2 已从 DB 删除：UI 与 DB 对齐（只剩到提问为止）
    expect(state().messages.map((item: any) => item.id)).toEqual(["u1", "a1", "u2"]);
    expect(state().busy).toBe(false);
  });
});
