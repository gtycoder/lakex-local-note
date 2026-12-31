// @vitest-environment jsdom
/**
 * A1 按会话草稿 + A10 重新生成分支提示（261231）的 hook 级护栏。
 * 覆盖：新对话槽跨模式/新对话保留；会话草稿切回恢复；附件不跨会话恢复 + 提示；
 * 发送成功才清草稿；删除会话清草稿；localStorage 恢复；资料超预算脚注；重新生成轻提示。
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
import { AI_WRITING_NEW_DRAFT_ID, loadAiWritingDrafts } from "./aiWritingDrafts";

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot> | null = null;
let onNotice: (text: string) => void;
const flush = (ms = 30) => act(async () => { await new Promise((resolve) => setTimeout(resolve, ms)); });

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
  const controller = useAiWriting({ active: true, onNotice });
  return (
    <div>
      <output data-testid="state">{JSON.stringify({
        mode: controller.mode,
        input: controller.input,
        activeId: controller.activeConversation?.id ?? null,
        draftIds: controller.draftIds,
        attachRestoreHint: controller.attachRestoreHint,
        attachCount: controller.attachRefs.length,
        docsNoticeIds: controller.docsNoticeIds,
        messages: controller.messages.length,
        loadError: controller.loadError,
      })}</output>
      <button type="button" onClick={() => controller.setInput("新对话草稿")}>type-new</button>
      <button type="button" onClick={() => controller.setInput("旧会话草稿")}>type-c1</button>
      <button type="button" onClick={() => controller.setInput("请总结")}>type-ask</button>
      <button type="button" onClick={() => controller.setMode("docs")}>mode-docs</button>
      <button type="button" onClick={() => controller.setMode("chat")}>mode-chat</button>
      <button type="button" onClick={() => controller.selectConversation("c1")}>select-c1</button>
      <button type="button" onClick={() => controller.newConversation()}>new</button>
      <button type="button" onClick={() => { void controller.deleteConversation("c1"); }}>delete-c1</button>
      <button type="button" onClick={() => controller.addAttachments([{ noteId: "n1", filename: "a.png" }])}>add-attach</button>
      <button type="button" onClick={() => { controller.send(); }}>send</button>
      <button type="button" onClick={() => { controller.regenerate("a1"); }}>regen</button>
    </div>
  );
}

const state = (): Record<string, unknown> => JSON.parse(document.querySelector('[data-testid="state"]')!.textContent!);
const click = (label: string) => act(() => {
  [...document.querySelectorAll("button")].find((button) => button.textContent === label)!.click();
});
const mount = () => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => { root!.render(<Harness />); });
};

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  localStorage.clear();
  localStorage.setItem("lakex-local-notes-v3.ai.enabled", "1");
  onNotice = vi.fn();
  h.runAiChat.mockReset();
  h.runAiChat.mockResolvedValue({ ok: true, text: "回答" });
  h.loadAiSettings.mockClear();
  h.native.aiWritingList.mockReset();
  h.native.aiWritingList.mockResolvedValue([
    conversation({ id: "c1", title: "旧会话" }),
    conversation({ id: "c2", title: "另一条" }),
  ]);
  h.native.aiWritingGet.mockReset();
  h.native.aiWritingGet.mockImplementation(async (id: string) => id === "c1"
    ? { conversation: conversation({ id: "c1", title: "旧会话" }), messages: C1_MESSAGES }
    : { conversation: conversation({ id, title: "旧会话" }), messages: [] });
  h.native.aiWritingCreate.mockReset();
  h.native.aiWritingCreate.mockImplementation(async (input: Record<string, unknown>) => conversation({
    id: "new1", mode: input.mode, title: input.title, promptText: input.promptText ?? null, docRefs: input.docRefs ?? [],
  }));
  h.native.aiWritingAppendMessage.mockReset();
  h.native.aiWritingAppendMessage.mockImplementation(async (input: Record<string, unknown>) => message({
    id: input.role === "user" ? "u-new" : "a-new",
    conversationId: input.conversationId,
    role: input.role,
    content: input.content ?? "",
    ...(input.attachRefs ? { attachRefs: input.attachRefs } : {}),
  }));
  h.native.aiWritingUpdateMessage.mockReset();
  h.native.aiWritingUpdateMessage.mockImplementation(async (id: string, patch: Record<string, unknown>) => message({
    id, conversationId: "new1", role: "assistant", content: patch.content ?? "", reasoning: patch.reasoning ?? null,
    durationMs: patch.durationMs ?? null, stopped: patch.stopped ?? false, error: patch.error ?? null,
  }));
  h.native.aiWritingDelete.mockReset();
  h.native.aiWritingDelete.mockResolvedValue({ ok: true });
  h.native.aiWritingComposer.mockReset();
  h.native.aiWritingComposer.mockResolvedValue(null);
  h.native.aiWritingRename.mockReset();
  h.native.readNoteCaches.mockClear();
  mount();
});

afterEach(() => {
  act(() => { root?.unmount(); });
  host?.remove();
  root = null;
  document.body.innerHTML = "";
  localStorage.clear();
  vi.unstubAllGlobals();
});

describe("A1 按会话草稿", () => {
  it("新对话草稿跨模式切换 / 点新对话不丢；打开旧会话不覆盖旧会话草稿", async () => {
    await flush();
    click("type-new");
    expect(state().input).toBe("新对话草稿");
    click("mode-docs");
    expect(state().mode).toBe("docs");
    expect(state().input).toBe("新对话草稿");
    click("mode-chat");
    expect(state().input).toBe("新对话草稿");
    click("new");
    expect(state().input).toBe("新对话草稿");

    click("select-c1");
    await flush();
    expect(state().activeId).toBe("c1");
    expect(state().input).toBe("");
    expect(state().draftIds).toEqual([]);
    click("new");
    expect(state().input).toBe("新对话草稿");
  });

  it("按会话保存与恢复：切走留草稿、切回恢复、历史行有草稿标记；切模式不丢旧会话草稿", async () => {
    await flush();
    click("select-c1");
    await flush();
    click("type-c1");
    expect(state().input).toBe("旧会话草稿");
    expect(state().draftIds).toEqual(["c1"]);

    click("new");
    expect(state().input).toBe("");
    expect(state().draftIds).toEqual(["c1"]);

    click("select-c1");
    await flush();
    expect(state().activeId).toBe("c1");
    expect(state().input).toBe("旧会话草稿");

    click("mode-docs");
    expect(state().mode).toBe("docs");
    expect(state().activeId).toBeNull();
    expect(state().input).toBe("");
    expect(state().draftIds).toEqual(["c1"]);
    click("select-c1");
    await flush();
    expect(state().input).toBe("旧会话草稿");
  });

  it("附件不跨会话恢复：恢复草稿时提示「请重新添加附件」，重新添加后提示消失", async () => {
    await flush();
    click("select-c1");
    await flush();
    click("type-c1");
    click("add-attach");
    expect(state().attachCount).toBe(1);

    click("new");
    expect(state().attachRestoreHint).toBe(false);
    click("select-c1");
    await flush();
    expect(state().input).toBe("旧会话草稿");
    expect(state().attachCount).toBe(0);
    expect(state().attachRestoreHint).toBe(true);

    click("add-attach");
    expect(state().attachRestoreHint).toBe(false);
    expect(state().attachCount).toBe(1);
  });

  it("用户消息成功落库后才清空草稿；落库失败保留输入与草稿", async () => {
    await flush();
    click("select-c1");
    await flush();
    click("type-c1");
    click("send");
    await flush(80);
    expect(state().input).toBe("");
    expect(state().draftIds).toEqual([]);
    expect(state().activeId).toBe("c1");
    await flush(300);
    expect(loadAiWritingDrafts()).toEqual({});

    click("new");
    click("select-c1");
    await flush();
    h.native.aiWritingAppendMessage.mockRejectedValueOnce(new Error("写库失败"));
    click("type-c1");
    click("send");
    await flush(80);
    expect(state().input).toBe("旧会话草稿");
    expect(state().draftIds).toEqual(["c1"]);
    expect(String(state().loadError)).toContain("写库失败");
  });

  it("删除会话同时清掉其草稿；当前视图回到新对话槽", async () => {
    await flush();
    click("select-c1");
    await flush();
    click("type-c1");
    expect(state().draftIds).toEqual(["c1"]);
    click("delete-c1");
    await flush(80);
    expect(state().activeId).toBeNull();
    expect(state().input).toBe("");
    expect(state().draftIds).toEqual([]);
    await flush(300);
    expect(loadAiWritingDrafts()).toEqual({});
  });

  it("设备本地持久化：刷新 / 重启后新对话槽与会话草稿都能恢复", async () => {
    await flush();
    click("type-new");
    await flush(300);
    expect(loadAiWritingDrafts()[AI_WRITING_NEW_DRAFT_ID]?.text).toBe("新对话草稿");

    act(() => { root!.unmount(); });
    host.remove();
    mount();
    await flush();
    expect(state().input).toBe("新对话草稿");
    expect(state().draftIds).toEqual([]);

    click("select-c1");
    await flush();
    click("type-c1");
    await flush(300);
    act(() => { root!.unmount(); });
    host.remove();
    mount();
    await flush();
    click("select-c1");
    await flush();
    expect(state().input).toBe("旧会话草稿");
    expect(state().draftIds).toEqual(["c1"]);
  });
});

describe("A10 重新生成 = 新对话分支", () => {
  it("重新生成创建分支并完成后轻提示「已在新对话中重新生成，原对话保留」", async () => {
    await flush();
    click("select-c1");
    await flush();
    click("regen");
    await flush(80);
    expect(h.native.aiWritingCreate).toHaveBeenCalledTimes(1);
    expect(h.native.aiWritingCreate.mock.calls[0][0]).toMatchObject({
      mode: "chat", title: "旧提问", forkFrom: { conversationId: "c1", beforeMessageId: "u1" },
    });
    expect(state().activeId).toBe("new1");
    expect(onNotice).toHaveBeenCalledWith("已在新对话中重新生成，原对话保留");
    expect(h.native.aiWritingDelete).not.toHaveBeenCalled();
  });

  it("生成失败 / 切走时不提示；旧会话与草稿保留", async () => {
    h.runAiChat.mockResolvedValueOnce({ ok: false, error: "供应商 500" });
    await flush();
    click("select-c1");
    await flush();
    click("regen");
    await flush(80);
    expect(state().activeId).toBe("new1");
    expect(onNotice).not.toHaveBeenCalled();
  });
});

describe("A4 资料超预算脚注", () => {
  it("选 21 篇文档发送：只纳入 20 篇 ⇒ 该助手消息带超预算提示 id", async () => {
    h.native.aiWritingGet.mockResolvedValueOnce({
      conversation: conversation({
        id: "c1", mode: "docs",
        docRefs: Array.from({ length: 21 }, (_, index) => ({ kind: "note", id: "n" + index, title: "文档" + index })),
      }),
      messages: [],
    });
    await flush();
    click("select-c1");
    await flush();
    expect(state().mode).toBe("docs");
    click("type-ask");
    click("send");
    await flush(100);
    expect(state().messages).toBe(2);
    expect(state().docsNoticeIds).toEqual(["a-new"]);
    expect(state().input).toBe("");
  });
});
