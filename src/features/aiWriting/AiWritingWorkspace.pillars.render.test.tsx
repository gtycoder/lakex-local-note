// @vitest-environment jsdom
/**
 * AI 写作空间主区 261231：A5 快捷改写写入 + 聚焦、A7 空态建议收敛、A9/A10 接线、A1/A4 传参、
 * 模型选择 props；第三轮反馈：A8 主区顶行标题 + ⋯ 已移除（只保留左栏标题与 ⋯）。
 * 子组件用轻量替身记录 props，组件自身行为由各自 render 测试覆盖。
 */
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  controller: {} as Record<string, any>,
  composer: null as null | Record<string, any>,
  sidebar: null as null | Record<string, any>,
  messageList: null as null | Record<string, any>,
  docPicker: null as null | Record<string, any>,
}));
const nativeSearch = vi.hoisted(() => vi.fn(async () => [] as Array<{ conversationId: string; snippet: string }>));

vi.mock("./useAiWriting", () => ({ useAiWriting: () => h.controller }));
vi.mock("./AiWritingSidebar", () => ({ AiWritingSidebar: (props: Record<string, any>) => { h.sidebar = props; return null; } }));
vi.mock("./AiComposer", () => ({ AiComposer: (props: Record<string, any>) => { h.composer = props; return null; } }));
vi.mock("./AiMessageList", () => ({ AiMessageList: (props: Record<string, any>) => { h.messageList = props; return null; } }));
vi.mock("./AiDocPicker", () => ({ AiDocPicker: (props: Record<string, any>) => { h.docPicker = props; return null; } }));
vi.mock("../../components/app/PublishDocDialog", () => ({ PublishDocDialog: () => null }));
vi.mock("./SaveQuickNoteDialog", () => ({ SaveQuickNoteDialog: () => null }));
vi.mock("../../components/ui/SplitPane", () => ({ SplitPane: ({ children }: { children?: unknown }) => createElement("div", null, children as never) }));
vi.mock("../../hooks/useStickToBottom", () => ({ useStickToBottom: () => ({ scrollToBottom: vi.fn() }) }));
vi.mock("./convertAiMarkdown", () => ({ convertAiMarkdown: vi.fn() }));
vi.mock("../ai/aiLakeCopyAction", () => ({ copyMarkdownAsLakeFromAnywhere: vi.fn() }));
vi.mock("../../lib/native", () => ({ native: { aiWritingSearch: nativeSearch } }));

import { AiWritingWorkspace } from "./AiWritingWorkspace";
import { AI_WRITING_SUGGESTIONS } from "./aiWritingPrompts";

class ResizeObserverStub { observe() { /* noop */ } unobserve() { /* noop */ } disconnect() { /* noop */ } }
(globalThis as { ResizeObserver?: unknown }).ResizeObserver = ResizeObserverStub;

function makeController() {
  return {
    conversations: [] as Array<Record<string, unknown>>,
    reloadHistory: vi.fn(async () => undefined),
    resetHistoryView: vi.fn(),
    activeConversation: null as null | Record<string, unknown>,
    messages: [] as Array<Record<string, unknown>>,
    loading: false,
    loadError: null as string | null,
    busy: false,
    stream: null as null | Record<string, unknown>,
    mode: "chat" as "chat" | "docs",
    setMode: vi.fn(),
    input: "",
    setInput: vi.fn(),
    appendInput: vi.fn(),
    promptText: null as string | null,
    setPromptText: vi.fn(),
    docRefs: [] as Array<{ kind: "note" | "quick-note"; id: string; title: string }>,
    setDocRefs: vi.fn(),
    attachRefs: [] as unknown[],
    addAttachments: vi.fn(),
    removeAttachment: vi.fn(),
    clearAttachments: vi.fn(),
    thinking: true as boolean | undefined,
    setThinking: vi.fn(),
    pickLocalFiles: vi.fn(async () => undefined),
    pasteImages: vi.fn(async () => undefined),
    ready: true,
    aiEnabled: true,
    providerLabel: "DeepSeek",
    modelName: "deepseek-chat",
    modelOptions: ["deepseek-chat", "deepseek-v4-pro"],
    loadModels: vi.fn(),
    selectModel: vi.fn(),
    modelListLoading: false,
    draftIds: [] as string[],
    attachRestoreHint: false,
    docsNoticeIds: [] as string[],
    newConversation: vi.fn(),
    selectConversation: vi.fn(),
    renameConversation: vi.fn(async () => undefined),
    deleteConversation: vi.fn(async () => undefined),
    send: vi.fn(),
    stop: vi.fn(),
    regenerate: vi.fn(),
    retryInPlace: vi.fn(() => true),
    editPrompt: vi.fn(async () => false),
  };
}

const conversation = (id: string, title: string) => ({
  id, mode: "chat", title, promptText: null, docRefs: [], createdAt: "2026-12-30T00:00:00.000Z", updatedAt: "2026-12-30T00:00:00.000Z",
});
const message = (id: string, role: "user" | "assistant", content: string) => ({
  id, conversationId: "c1", role, content, reasoning: null, durationMs: 1000, stopped: false, error: null, sortOrder: 1, createdAt: "2026-12-30T00:00:00.000Z",
});

let host: HTMLDivElement;
let root: Root;
let onOpenSettings: ReturnType<typeof vi.fn>;
let onNotice: ReturnType<typeof vi.fn>;
const flush = (ms = 20) => act(async () => { await new Promise((resolve) => setTimeout(resolve, ms)); });

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  localStorage.clear();
  h.controller = makeController();
  h.composer = null;
  h.sidebar = null;
  h.messageList = null;
  h.docPicker = null;
  onOpenSettings = vi.fn();
  onNotice = vi.fn();
  nativeSearch.mockReset();
  nativeSearch.mockResolvedValue([]);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => { root.unmount(); });
  host.remove();
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
  localStorage.clear();
});

function render(overrides: Record<string, unknown> = {}) {
  act(() => {
    root.render(createElement(AiWritingWorkspace, {
      active: true, treeNodes: [], onOpenSettings, onNotice, onOpenNote: vi.fn(), ...overrides,
    } as never));
  });
}

const click = (element: Element) => act(() => { element.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })); });

describe("A8 已移除（261231 第三轮：主区右上角标题 + ⋯ 撤掉）", () => {
  it("有会话时主区顶行只保留模式分段：不渲染标题 / ⋯ / 会话菜单，也不新增第二行", () => {
    h.controller.activeConversation = conversation("c1", "周报整理");
    render();
    expect(document.querySelector(".aiw-main__title")).toBeNull();
    expect(document.querySelector(".aiw-main__title-text")).toBeNull();
    expect(document.querySelector('button[aria-label="当前对话操作"]')).toBeNull();
    expect(document.querySelector(".context-menu")).toBeNull();
    const bar = document.querySelector(".aiw-main__bar")!;
    expect(bar.children.length).toBe(1); // 仅 .aiw-mode（侧栏未收起）
    expect([...bar.querySelectorAll<HTMLButtonElement>(".ln-segment__item")].map((button) => (button.textContent ?? "").trim())).toEqual(["对话写作", "多文档推理"]);
    // 左栏仍承接历史标题与 ⋯（侧栏为替身，只确认仍挂载并收到会话列表）
    expect(h.sidebar).toBeTruthy();
  });

  it("新会话同样没有标题块 / ⋯（顶行不随会话有无而变化）", () => {
    render();
    expect(document.querySelector(".aiw-main__title")).toBeNull();
    expect(document.querySelector('button[aria-label="当前对话操作"]')).toBeNull();
    expect(document.querySelectorAll(".aiw-main__bar .ln-segment__item").length).toBe(2);
  });
});

describe("A7 空态建议收敛", () => {
  it("chat 空态默认 6 个场景 + 「更多建议」保留完整清单；点击即发送", async () => {
    render();
    const chips = [...document.querySelectorAll<HTMLButtonElement>(".aiw-suggest__chip")];
    expect(chips.length).toBe(6);
    expect(chips.map((chip) => chip.textContent)).toEqual(AI_WRITING_SUGGESTIONS.chat.slice(0, 6).map((item) => item.label));
    expect(document.querySelector(".aiw-suggest__label")?.textContent).toContain("点击直接开始");
    const first = chips[0];
    click(first);
    expect(h.controller.send).toHaveBeenCalledWith(AI_WRITING_SUGGESTIONS.chat[0].prompt);

    const more = document.querySelector<HTMLButtonElement>(".aiw-suggest__more")!;
    expect(more.textContent).toContain("更多建议");
    click(more);
    await flush();
    const all = [...document.querySelectorAll<HTMLButtonElement>(".aiw-more__item")];
    expect(all.length).toBe(AI_WRITING_SUGGESTIONS.chat.length);
    expect(all.length).toBeGreaterThan(6);
    click(all[all.length - 1]);
    expect(h.controller.send).toHaveBeenLastCalledWith(AI_WRITING_SUGGESTIONS.chat[AI_WRITING_SUGGESTIONS.chat.length - 1].prompt);
  });

  it("docs 空态未选文档：先给「选择文档」主操作，不堆会编造的回答入口", async () => {
    h.controller.mode = "docs";
    render();
    expect(document.querySelectorAll(".aiw-suggest__chip").length).toBe(0);
    expect(document.querySelector(".aiw-suggest__more")).toBeNull();
    const pick = document.querySelector<HTMLButtonElement>(".aiw-suggest__pick")!;
    expect(pick.textContent).toBe("选择文档");
    expect(pick.className).toContain("ln-btn--primary");
    expect(h.docPicker?.open).toBe(false);
    click(pick);
    await flush();
    expect(h.docPicker?.open).toBe(true);
  });

  it("docs 选好资料后：默认 4 个文档类建议 + 更多建议（6 条完整清单）", async () => {
    h.controller.mode = "docs";
    h.controller.docRefs = [{ kind: "note", id: "n1", title: "需求文档" }];
    render();
    const chips = [...document.querySelectorAll<HTMLButtonElement>(".aiw-suggest__chip")];
    expect(chips.length).toBe(4);
    expect(chips.map((chip) => chip.textContent)).toEqual(AI_WRITING_SUGGESTIONS.docs.slice(0, 4).map((item) => item.label));
    expect(document.querySelector(".aiw-suggest__pick")).toBeNull();
    click(document.querySelector<HTMLButtonElement>(".aiw-suggest__more")!);
    await flush();
    expect(document.querySelectorAll(".aiw-more__item").length).toBe(AI_WRITING_SUGGESTIONS.docs.length);
  });
});

describe("A1/A4/A5 接线 + 模型选择 props（A6 只读行已移除）", () => {
  it("输入卡收到模型选择 props（非只读行）、不支持思考标记、草稿附件提示；侧栏收到草稿 id；消息列表收到超预算 id", () => {
    h.controller.activeConversation = conversation("c1", "周报整理");
    h.controller.messages = [message("u1", "user", "问题"), message("a1", "assistant", "回答")];
    h.controller.providerLabel = "MiMo";
    h.controller.modelName = "mimo-v2-flash";
    h.controller.modelOptions = ["mimo-v2-flash", "mimo-v2.6-pro"];
    h.controller.thinking = undefined;
    h.controller.attachRestoreHint = true;
    h.controller.draftIds = ["c1"];
    h.controller.docsNoticeIds = ["a1"];
    render();
    expect(h.sidebar?.draftIds).toEqual(["c1"]);
    expect(h.messageList?.docsNoticeIds).toEqual(["a1"]);
    // 旧 A6 只读行 props 不再下发；改为可交互模型选择器 props（同供应商列表 + 懒加载/选择回调）
    expect(h.composer?.provider).toBeUndefined();
    expect(h.composer?.providerNameHidden).toBeUndefined();
    expect(h.composer?.model).toBe("mimo-v2-flash");
    expect(h.composer?.modelOptions).toEqual(["mimo-v2-flash", "mimo-v2.6-pro"]);
    expect(h.composer?.modelListLoading).toBe(false);
    expect(h.composer?.onLoadModels).toBe(h.controller.loadModels);
    expect(h.composer?.onSelectModel).toBe(h.controller.selectModel);
    expect(h.composer?.thinkingUnsupported).toBe(true);
    expect(h.composer?.attachRestoreHint).toBe(true);
    expect(h.composer?.onOpenSettings).toBe(onOpenSettings);
    expect(h.composer?.focusSignal).toBe(0);
  });

  it("A5 快捷改写 / 追问：写入输入框（appendInput）并让输入卡聚焦，不自动发送", async () => {
    h.controller.activeConversation = conversation("c1", "周报整理");
    h.controller.messages = [message("u1", "user", "问题"), message("a1", "assistant", "回答")];
    render();
    expect(typeof h.messageList?.onQuickAction).toBe("function");
    expect(h.controller.send).not.toHaveBeenCalled();
    act(() => { h.messageList!.onQuickAction("请把上面的回答改得更简洁：保留关键结论与必要信息。"); });
    expect(h.controller.appendInput).toHaveBeenCalledWith("请把上面的回答改得更简洁：保留关键结论与必要信息。");
    expect(h.controller.send).not.toHaveBeenCalled();
    expect(h.composer?.focusSignal).toBe(1);
  });
});

describe("A9/A10 接线", () => {
  it("A9：侧栏收到首条提问检索函数（走 native.aiWritingSearch）；A10：消息列表收到重试回调", async () => {
    h.controller.messages = [message("u1", "user", "问题"), message("a1", "assistant", "回答")];
    render();
    expect(typeof h.sidebar?.searchQuestions).toBe("function");
    nativeSearch.mockResolvedValueOnce([{ conversationId: "c1", snippet: "…命中…" }]);
    await expect(h.sidebar!.searchQuestions("完整提问")).resolves.toEqual([{ conversationId: "c1", snippet: "…命中…" }]);
    expect(nativeSearch).toHaveBeenCalledWith("完整提问");

    expect(typeof h.messageList?.onRetryInPlace).toBe("function");
    expect(h.controller.retryInPlace).not.toHaveBeenCalled();
    h.messageList!.onRetryInPlace("a1");
    expect(h.controller.retryInPlace).toHaveBeenCalledWith("a1");
  });
});
