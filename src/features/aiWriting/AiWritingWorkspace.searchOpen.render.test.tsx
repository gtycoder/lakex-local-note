// @vitest-environment jsdom
/**
 * 261217：全局搜索命中 AI 写作会话 → App 设 pending id → 空间消费一次 selectConversation 并回调清空；
 * 同时锁「AI 写作顶栏最右侧搜索入口」确实接 topbarTrailing。
 */
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => {
  const selectConversation = vi.fn();
  const controller = {
    conversations: [],
    reloadHistory: vi.fn(async () => undefined),
    resetHistoryView: vi.fn(),
    activeConversation: null,
    messages: [],
    loading: false,
    loadError: null,
    busy: false,
    stream: null,
    mode: "chat",
    setMode: vi.fn(),
    input: "",
    setInput: vi.fn(),
    appendInput: vi.fn(),
    promptText: null,
    setPromptText: vi.fn(),
    docRefs: [],
    setDocRefs: vi.fn(),
    attachRefs: [],
    addAttachments: vi.fn(),
    removeAttachment: vi.fn(),
    clearAttachments: vi.fn(),
    thinking: undefined,
    setThinking: vi.fn(),
    pickLocalFiles: vi.fn(async () => undefined),
    pasteImages: vi.fn(async () => undefined),
    ready: false,
    aiEnabled: true,
    providerLabel: "AI",
    modelName: "",
    modelOptions: [],
    loadModels: vi.fn(),
    selectModel: vi.fn(),
    modelListLoading: false,
    draftIds: [],
    attachRestoreHint: false,
    docsNoticeIds: [],
    newConversation: vi.fn(),
    selectConversation,
    renameConversation: vi.fn(async () => undefined),
    deleteConversation: vi.fn(async () => undefined),
    send: vi.fn(),
    stop: vi.fn(),
    regenerate: vi.fn(),
    retryInPlace: vi.fn(),
    editPrompt: vi.fn(async () => false),
  };
  return { selectConversation, controller };
});
vi.mock("./useAiWriting", () => ({ useAiWriting: () => h.controller }));
vi.mock("./AiWritingSidebar", () => ({ AiWritingSidebar: () => null }));
vi.mock("./AiComposer", () => ({ AiComposer: () => null }));
vi.mock("./AiMessageList", () => ({ AiMessageList: () => null }));
vi.mock("../../components/app/PublishDocDialog", () => ({ PublishDocDialog: () => null }));
vi.mock("./SaveQuickNoteDialog", () => ({ SaveQuickNoteDialog: () => null }));
vi.mock("../../components/ui/SplitPane", () => ({
  SplitPane: ({ children }: { children?: ReactNode }) => createElement("div", null, children),
}));
vi.mock("../../hooks/useStickToBottom", () => ({ useStickToBottom: () => ({ scrollToBottom: vi.fn() }) }));
vi.mock("./convertAiMarkdown", () => ({ convertAiMarkdown: vi.fn() }));
vi.mock("../ai/aiLakeCopyAction", () => ({ copyMarkdownAsLakeFromAnywhere: vi.fn() }));

import { AiWritingWorkspace } from "./AiWritingWorkspace";

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  h.selectConversation.mockReset();
  localStorage.clear();
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); document.body.innerHTML = "";
});

function render(overrides: Partial<Parameters<typeof AiWritingWorkspace>[0]> = {}) {
  act(() => {
    root.render(createElement(AiWritingWorkspace, {
      active: true,
      treeNodes: [],
      topbarLeading: createElement("span", null, "leading"),
      onOpenSettings: vi.fn(),
      onNotice: vi.fn(),
      onOpenNote: vi.fn(),
      ...overrides,
    }));
  });
}

describe("AiWritingWorkspace：全局搜索打开会话 + 顶栏搜索入口", () => {
  it("pending id 到达 → selectConversation(id) 消费一次并回调清空；同一 id 不重复消费", () => {
    const consumed = vi.fn();
    render({ pendingOpenConversationId: null, onPendingOpenConversationConsumed: consumed });
    expect(h.selectConversation).not.toHaveBeenCalled();
    render({ pendingOpenConversationId: "ai-1", onPendingOpenConversationConsumed: consumed });
    expect(h.selectConversation).toHaveBeenCalledTimes(1);
    expect(h.selectConversation).toHaveBeenLastCalledWith("ai-1");
    expect(consumed).toHaveBeenCalledTimes(1);
    // 父层尚未清掉 pending 前重渲染：同一 id 不重复消费。
    render({ pendingOpenConversationId: "ai-1", onPendingOpenConversationConsumed: consumed });
    expect(h.selectConversation).toHaveBeenCalledTimes(1);
    render({ pendingOpenConversationId: null, onPendingOpenConversationConsumed: consumed });
    render({ pendingOpenConversationId: "ai-2", onPendingOpenConversationConsumed: consumed });
    expect(h.selectConversation).toHaveBeenCalledTimes(2);
    expect(h.selectConversation).toHaveBeenLastCalledWith("ai-2");
    expect(consumed).toHaveBeenCalledTimes(2);
  });

  it("顶栏最右侧渲染 topbarTrailing（全文搜索入口）", () => {
    render({ topbarTrailing: createElement("button", { "aria-label": "全文搜索" }, "search") });
    const button = document.querySelector<HTMLButtonElement>('.tab-bar .tabbar-trailing button[aria-label="全文搜索"]');
    expect(button).not.toBeNull();
    expect(document.querySelector(".tab-bar .tab-items")).not.toBeNull();
  });
});
