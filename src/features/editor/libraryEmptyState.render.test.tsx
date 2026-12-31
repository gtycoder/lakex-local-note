// @vitest-environment jsdom
/**
 * K1 知识库空态分型（261231）与第四轮「最近打开」空态：
 * · 库内无活跃文档 →「开始写第一篇笔记」+ 新建文档 + 搜索笔记；
 * · 有文档但无页签 →「继续写」，**不再出现**「开始写第一篇笔记」；无最近记录时不占位；
 * · 目录树未加载完 → 读取中（不闪错空态，也不显示最近打开）；
 * · 有有效最近记录 → 空态展示「最近打开」列表（点击打开 / 移除 / 清空），主/次操作保留；
 * 另外覆盖 K2 空态里的「重新打开关闭的页签」入口。
 */
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MultiTabEditor } from "./MultiTabEditor";
import type { LibraryRecentNote } from "./libraryRecent";

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function render(overrides: Partial<Parameters<typeof MultiTabEditor>[0]> = {}) {
  act(() => {
    root.render(createElement(MultiTabEditor, {
      tabs: [],
      activeNoteId: null,
      tocEnabled: false,
      outlineEnhance: false,
      onTabChange: () => undefined,
      onTabClose: () => undefined,
      onContentChange: () => undefined,
      ...overrides,
    }));
  });
}

const clickButton = (text: string) => {
  const button = [...document.querySelectorAll<HTMLButtonElement>("button")].find((item) => (item.textContent ?? "").trim() === text);
  expect(button, "找不到按钮：" + text).toBeTruthy();
  act(() => button!.click());
};

const recentItems = (): LibraryRecentNote[] => [
  { noteId: "n1", title: "当前标题一", openedAt: Date.now() - 10_000 },
  { noteId: "n2", title: "当前标题二", openedAt: Date.now() - 2 * 3600_000 },
];

describe("K1 知识库空态分型", () => {
  it("库内没有任何活跃文档：开始写第一篇笔记 + 新建文档 + 搜索笔记", () => {
    const onCreateNote = vi.fn();
    const onOpenSearch = vi.fn();
    render({ libraryHasDocs: false, onCreateNote, onOpenSearch });
    expect(document.body.textContent).toContain("开始写第一篇笔记");
    clickButton("新建文档");
    expect(onCreateNote).toHaveBeenCalledTimes(1);
    clickButton("搜索笔记（⌘K）");
    expect(onOpenSearch).toHaveBeenCalledTimes(1);
    expect(document.querySelector(".empty-workspace-actions .ln-btn--primary")?.textContent).toBe("新建文档");
  });

  it("有文档但没有打开的页签：只改文案与可用动作，不出现开始写第一篇；无最近记录时不占位", () => {
    const onCreateNote = vi.fn();
    const onOpenSearch = vi.fn();
    render({ libraryHasDocs: true, onCreateNote, onOpenSearch, recentNotes: [] });
    expect(document.body.textContent).toContain("继续写");
    expect(document.body.textContent).not.toContain("开始写第一篇笔记");
    expect(document.querySelector(".library-recent")).toBeNull();
    expect(document.body.textContent).not.toContain("最近打开");
    expect(document.querySelectorAll(".empty-workspace-actions button")).toHaveLength(2);
    clickButton("新建文档");
    clickButton("搜索笔记（⌘K）");
    expect(onCreateNote).toHaveBeenCalledTimes(1);
    expect(onOpenSearch).toHaveBeenCalledTimes(1);
  });

  it("目录树尚未加载完：显示读取中，不闪「开始写第一篇笔记」，也不显示最近打开", () => {
    const onOpenRecentNote = vi.fn();
    render({ libraryHasDocs: null, recentNotes: recentItems(), onOpenRecentNote });
    expect(document.querySelector(".ln-empty")?.textContent).toContain("正在读取文档");
    expect(document.body.textContent).not.toContain("开始写第一篇笔记");
    expect(document.body.textContent).not.toContain("继续写");
    expect(document.querySelector(".library-recent")).toBeNull();
  });

  it("有刚关闭的页签：空态给「重新打开关闭的页签」入口（K2）", () => {
    const onReopenClosedTab = vi.fn();
    render({ libraryHasDocs: true, closedTabCount: 2, onReopenClosedTab });
    clickButton("重新打开关闭的页签");
    expect(onReopenClosedTab).toHaveBeenCalledTimes(1);
    expect(document.body.textContent).not.toContain("开始写第一篇笔记");
  });
});

describe("第四轮：知识库空态「最近打开」", () => {
  it("有有效记录：展示标题/相对时间/文档图标；点击行打开；移除 ×；清空记录；主次操作保留", () => {
    const onOpenRecentNote = vi.fn();
    const onRemoveRecentNote = vi.fn();
    const onClearRecentNotes = vi.fn();
    const onCreateNote = vi.fn();
    render({
      libraryHasDocs: true,
      onCreateNote,
      onOpenSearch: vi.fn(),
      closedTabCount: 1,
      onReopenClosedTab: vi.fn(),
      recentNotes: recentItems(),
      onOpenRecentNote,
      onRemoveRecentNote,
      onClearRecentNotes,
    });
    expect(document.querySelector(".library-recent__title")?.textContent).toBe("最近打开");
    const rows = [...document.querySelectorAll<HTMLButtonElement>(".library-recent__row")];
    expect(rows).toHaveLength(2);
    expect(rows[0].textContent).toContain("当前标题一");
    expect(rows[0].textContent).toContain("刚刚");
    expect(rows[1].textContent).toContain("当前标题二");
    expect(rows[1].textContent).toContain("2 小时前");
    expect(rows[0].querySelector(".ln-row__icon svg")).not.toBeNull();
    // 空态原有主/次操作保留。
    expect([...document.querySelectorAll(".empty-workspace-actions button")].map((b) => (b.textContent ?? "").trim())).toEqual([
      "新建文档", "重新打开关闭的页签", "搜索笔记（⌘K）",
    ]);
    act(() => rows[0].click());
    expect(onOpenRecentNote).toHaveBeenCalledWith("n1");
    act(() => document.querySelector<HTMLButtonElement>('[aria-label="移除最近记录 当前标题一"]')!.click());
    expect(onRemoveRecentNote).toHaveBeenCalledWith("n1");
    act(() => document.querySelector<HTMLButtonElement>('[aria-label="清空最近记录"]')!.click());
    expect(onClearRecentNotes).toHaveBeenCalledTimes(1);
    // 最近列表不抢主操作：主按钮仍是新建文档。
    expect(document.querySelector(".empty-workspace-actions .ln-btn--primary")?.textContent).toBe("新建文档");
  });

  it("无活跃文档（开始写第一篇笔记）时也按传入记录展示，不丢最近列表", () => {
    const onOpenRecentNote = vi.fn();
    render({ libraryHasDocs: false, recentNotes: recentItems(), onOpenRecentNote });
    expect(document.body.textContent).toContain("开始写第一篇笔记");
    expect(document.querySelector(".library-recent__title")?.textContent).toBe("最近打开");
    expect(document.querySelectorAll(".library-recent__row")).toHaveLength(2);
  });

  it("有文档/无文档但 recentNotes 缺省或为空：不渲染、不占位", () => {
    render({ libraryHasDocs: true, recentNotes: [] });
    expect(document.querySelector(".library-recent")).toBeNull();
    act(() => { root.unmount(); });
    root = createRoot(host);
    render({ libraryHasDocs: false });
    expect(document.querySelector(".library-recent")).toBeNull();
    expect(document.querySelector(".empty-workspace")).not.toBeNull();
  });
});
