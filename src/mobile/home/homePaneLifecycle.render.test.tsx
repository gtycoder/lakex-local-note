// @vitest-environment jsdom
/**
 * 首页隐藏 pane 安全休眠（261227）：进入工作区/切走后空闲释放重型内容；
 * 返回时恢复筛选、标签选择、滚动位置、分组展开、多选态；AI 页安全卸载并按待办重新挂载。
 */
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TreeNode } from "../../lib/types";

const mocks = vi.hoisted(() => ({
  readQuickNote: vi.fn(async () => null),
  showToast: vi.fn(),
  listNoteTagLinks: vi.fn(async () => ({})),
  setQuickNoteTags: vi.fn(async () => undefined),
  setNoteTags: vi.fn(async () => undefined),
  batchNotes: vi.fn(async () => ({ ok: true, results: [], summary: { total: 0, done: 0, failed: 0 } })),
  aiProps: { current: null as null | Record<string, unknown> },
  aiMounts: 0,
}));
vi.mock("../bridge", () => ({
  bridge: {
    readQuickNote: mocks.readQuickNote,
    listNoteTagLinks: mocks.listNoteTagLinks,
    setQuickNoteTags: mocks.setQuickNoteTags,
    setNoteTags: mocks.setNoteTags,
    batchNotes: mocks.batchNotes,
    createQuickNoteTag: vi.fn(async () => ({ id: "new-tag" })),
  },
}));
vi.mock("../ui/ConfirmDialog", () => ({ confirmMobile: vi.fn(async () => true) }));
vi.mock("../ui/toastBus", () => ({ showToast: mocks.showToast, hideToast: () => undefined }));
vi.mock("../../features/editor/imagePreview", () => ({ openImagePreview: vi.fn() }));
vi.mock("../../features/quickNotes/QuickNotePreview", async () => {
  const React = await import("react");
  return { QuickNotePreview: (props: { fallbackText?: string }) => React.createElement("div", null, props.fallbackText ?? "") };
});
vi.mock("./NotebookGrid", async () => {
  const React = await import("react");
  return {
    NotebookGrid: (props: { notebooks: Array<{ id: string; title: string }> }) =>
      React.createElement("div", { className: "nb-shelf" }, props.notebooks.map((nb) => React.createElement("span", { key: nb.id, className: "nb-shelf-name" }, nb.title))),
  };
});
vi.mock("../tags/TagsHomeTab", async () => {
  const React = await import("react");
  return {
    TagsHomeTab: (props: {
      tagId?: string | null; onTagIdChange?: (id: string | null) => void;
      scroll?: { list: number; detail: number }; active: boolean;
    }) => React.createElement("div", { "data-marker": "tags-page", "data-selected": props.tagId ?? "", "data-active": String(props.active) },
      React.createElement("button", { "data-marker": "tags-select", onClick: () => { if (props.scroll) props.scroll.list = 77; props.onTagIdChange?.("t_work"); } }, "select")),
  };
});
vi.mock("../diary/DiaryPage", async () => {
  const React = await import("react");
  return {
    DiaryPage: (props: { scroll?: { top: number } }) => React.createElement("div", { "data-marker": "diary-page", "data-scroll": String(props.scroll?.top ?? 0) },
      React.createElement("button", { "data-marker": "diary-scroll", onClick: () => { if (props.scroll) props.scroll.top = 55; } }, "scroll")),
  };
});
vi.mock("../ai/MobileAiPage", async () => {
  const React = await import("react");
  return {
    MobileAiPage: React.forwardRef(function FakeMobileAiPage(props: { open?: boolean; onReady?: () => void }, ref) {
      mocks.aiProps.current = props as unknown as Record<string, unknown>;
      React.useImperativeHandle(ref, () => ({ openHistory() {}, newChat() {}, openConversation() {} }));
      React.useEffect(() => { mocks.aiMounts += 1; props.onReady?.(); }, []);
      return props.open ? React.createElement("div", { "data-marker": "ai-page" }, "AI") : null;
    }),
  };
});

import { HOME_PANE_SLEEP_IDLE_MS, HomePage, type HomePageProps, type MobileQuickNote } from "./HomePage";

class ResizeObserverStub { observe(): void {} disconnect(): void {} unobserve(): void {} }
class IntersectionObserverStub { observe(): void {} disconnect(): void {} unobserve(): void {} takeRecords(): IntersectionObserverEntry[] { return []; } }

const T = "2026-11-01T00:00:00.000Z";
const tagDirectory = [{ id: "t_work", name: "工作", createdAt: T, updatedAt: T }];
const quickNotes: MobileQuickNote[] = [
  { id: "q1", createdAt: T, updatedAt: "2026-11-06T09:00:00.000Z", previewText: "工作想法", body: "正文一", imageCount: 0, firstImage: null, tags: ["工作"], tagIds: ["t_work"] },
  { id: "q2", createdAt: T, updatedAt: "2026-11-05T09:00:00.000Z", previewText: "无标签想法", body: "正文二", imageCount: 0, firstImage: null, tags: [], tagIds: [] },
];
const notebook = (id: string): TreeNode => ({
  id, workspaceId: "default", parentId: null, nodeType: "notebook", title: id,
  noteFileId: null, sortOrder: 0, createdAt: T, updatedAt: T, isConflict: false,
} as TreeNode);
const notebooks = [notebook("nb1"), notebook("nb2")];

let host: HTMLDivElement;
let root: Root;

const baseProps = (): HomePageProps => ({
  tab: "quick",
  notebooks,
  notes: [],
  quickNotes,
  tagDirectory,
  docCounts: {},
  onTabChange: () => undefined,
  onOpenNotebook: () => undefined,
  onOpenNote: () => undefined,
  onOpenQuickNote: () => undefined,
  onTagsChanged: async () => undefined,
  onOpenDrawer: () => undefined,
  onCreateNotebook: () => undefined,
  onCreateNote: () => undefined,
  onTreeChanged: async () => undefined,
  onQuickNotesChanged: async () => undefined,
  onQuickNoteTagsChanged: async () => undefined,
});

const flush = async (ms = 0): Promise<void> => {
  await act(async () => {
    if (ms > 0) await vi.advanceTimersByTimeAsync(ms);
    await Promise.resolve();
    await Promise.resolve();
  });
};

const renderHome = async (overrides: Partial<HomePageProps>): Promise<void> => {
  await act(async () => {
    root.render(createElement(HomePage, { ...baseProps(), ...overrides }));
    await vi.advanceTimersByTimeAsync(0);
  });
  await flush();
  await flush();
};

const cards = (): HTMLElement[] => [...host.querySelectorAll<HTMLElement>(".qn-card")];
const click = async (el: Element | null | undefined): Promise<void> => {
  expect(el).toBeTruthy();
  await act(async () => { (el as HTMLElement).click(); await vi.advanceTimersByTimeAsync(0); });
};

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.stubGlobal("ResizeObserver", ResizeObserverStub);
  vi.stubGlobal("IntersectionObserver", IntersectionObserverStub);
  vi.useFakeTimers();
  vi.clearAllMocks();
  mocks.aiProps.current = null;
  mocks.aiMounts = 0;
  localStorage.clear();
  localStorage.setItem("lakex-local-notes-mobile.collapsed-notebooks", JSON.stringify(["nb2"]));
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("首页隐藏 pane 安全休眠与恢复", () => {
  it("切走/进入工作区后空闲释放列表与网格；返回恢复筛选、滚动、分组展开与选择态", async () => {
    await renderHome({ tab: "quick", active: true });
    expect(cards().map((card) => card.dataset.quickNoteId)).toEqual(["q1", "q2"]);

    // 标签筛选（点卡片上的标签）。
    await click(cards()[0].querySelector(".qn-tag"));
    expect(cards().map((card) => card.dataset.quickNoteId)).toEqual(["q1"]);
    expect(host.querySelector(".qn-filter-bar")?.textContent).toContain("工作");

    // 滚动位置。
    const quickScroll = host.querySelector<HTMLElement>(".mobile-scroll")!;
    await act(async () => {
      quickScroll.scrollTop = 140;
      quickScroll.dispatchEvent(new Event("scroll", { bubbles: true }));
    });

    // 多选态：长按卡片进入。
    const card = cards()[0];
    await act(async () => {
      const start = new Event("touchstart", { bubbles: true });
      Object.defineProperty(start, "touches", { value: [{ clientX: 10, clientY: 10 }] });
      card.dispatchEvent(start);
      await vi.advanceTimersByTimeAsync(400);
      card.dispatchEvent(new Event("touchend", { bubbles: true }));
    });
    expect(host.querySelector('[role="toolbar"][aria-label="多选操作"]')?.textContent).toContain("已选 1");

    // 切到知识库：展开「已收起」分组、记录滚动位置。
    await renderHome({ tab: "library", active: true });
    const collapsedToggle = host.querySelector<HTMLElement>(".home-collapsed .home-section__toggle");
    expect(collapsedToggle).not.toBeNull();
    await click(collapsedToggle);
    expect([...host.querySelectorAll(".nb-shelf-name")].map((el) => el.textContent)).toContain("nb2");
    const libraryScroll = host.querySelector<HTMLElement>(".mobile-library")!;
    await act(async () => {
      libraryScroll.scrollTop = 220;
      libraryScroll.dispatchEvent(new Event("scroll", { bubbles: true }));
    });

    // 首页仍在前台时切 tab（未进入工作区）不释放内容，横向分页切换保持即时。
    await flush(HOME_PANE_SLEEP_IDLE_MS);
    expect(host.querySelector(".qn-card")).not.toBeNull();
    expect(host.querySelector(".nb-shelf-name")).not.toBeNull();

    // 进入工作区：首页被覆盖，空闲后连当前库内容也释放，但 5 个 pane 壳保留。
    await renderHome({ tab: "library", active: false });
    await flush(HOME_PANE_SLEEP_IDLE_MS);
    expect(host.querySelector(".nb-shelf-name")).toBeNull();
    expect(host.querySelector(".mobile-library")).toBeNull();
    expect(host.querySelectorAll(".mobile-tab-pane").length).toBe(5);

    // 返回工作区前的小记 tab：筛选/滚动/多选态恢复。
    await renderHome({ tab: "quick", active: true });
    expect(cards().map((card) => card.dataset.quickNoteId)).toEqual(["q1"]);
    expect(host.querySelector(".qn-filter-bar")?.textContent).toContain("工作");
    expect(host.querySelector(".mobile-scroll")?.scrollTop).toBe(140);
    expect(host.querySelector('[role="toolbar"][aria-label="多选操作"]')?.textContent).toContain("已选 1");
    expect(cards()[0].getAttribute("aria-pressed")).toBe("true");

    // 再切回知识库：分组仍展开、滚动位置恢复。
    await renderHome({ tab: "library", active: true });
    expect([...host.querySelectorAll(".nb-shelf-name")].map((el) => el.textContent)).toContain("nb2");
    expect(host.querySelector(".mobile-library")?.scrollTop).toBe(220);
  });

  it("标签选中/滚动、日记滚动跨休眠恢复；AI 页隐藏释放 DOM，onSleep 后卸载，返回重新挂载", async () => {
    await renderHome({ tab: "tags", active: true });
    expect(host.querySelector('[data-marker="tags-page"]')?.getAttribute("data-selected")).toBe("");
    await click(host.querySelector('[data-marker="tags-select"]'));
    expect(host.querySelector('[data-marker="tags-page"]')?.getAttribute("data-selected")).toBe("t_work");

    await renderHome({ tab: "diary", active: true });
    await click(host.querySelector('[data-marker="diary-scroll"]'));
    // 进入工作区覆盖首页：空闲后标签/日记内容一并释放。
    await renderHome({ tab: "diary", active: false });
    await flush(HOME_PANE_SLEEP_IDLE_MS);
    expect(host.querySelector('[data-marker="tags-page"]')).toBeNull();
    expect(host.querySelector('[data-marker="diary-page"]')).toBeNull();

    await renderHome({ tab: "tags", active: true });
    expect(host.querySelector('[data-marker="tags-page"]')?.getAttribute("data-selected")).toBe("t_work");
    await renderHome({ tab: "diary", active: true });
    expect(host.querySelector('[data-marker="diary-page"]')?.getAttribute("data-scroll")).toBe("55");

    await renderHome({ tab: "ai", active: true });
    expect(host.querySelector('[data-marker="ai-page"]')).not.toBeNull();
    expect(mocks.aiMounts).toBe(1);
    // 离开 AI：open=false ⇒ DOM 释放（组件仍在，附件等状态保留）。
    await renderHome({ tab: "quick", active: true });
    expect(host.querySelector('[data-marker="ai-page"]')).toBeNull();
    expect(mocks.aiMounts).toBe(1);
    // 空闲安全后由 AI 页请求休眠 ⇒ 宿主卸载。
    await act(async () => { (mocks.aiProps.current?.onSleep as (() => void) | undefined)?.(); });
    await renderHome({ tab: "ai", active: true });
    expect(host.querySelector('[data-marker="ai-page"]')).not.toBeNull();
    expect(mocks.aiMounts).toBe(2);
    // 进入工作区覆盖 AI：隐藏后休眠，返回重新挂载。
    await renderHome({ tab: "ai", active: false });
    expect(host.querySelector('[data-marker="ai-page"]')).toBeNull();
    await act(async () => { (mocks.aiProps.current?.onSleep as (() => void) | undefined)?.(); });
    await renderHome({ tab: "ai", active: true });
    expect(host.querySelector('[data-marker="ai-page"]')).not.toBeNull();
    expect(mocks.aiMounts).toBe(3);
  });
});
