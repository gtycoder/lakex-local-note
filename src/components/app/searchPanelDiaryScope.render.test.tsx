// @vitest-environment jsdom
/**
 * 日记空间的搜索范围收窄（261109）：给定日记条目文档 id 集合时，全局搜索只保留这些文档命中。
 * 纯显示层过滤 —— FTS/索引/主进程 search_notes 不动（日记就是普通文档）。
 */
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ searchNotes: vi.fn() }));
vi.mock("../../lib/native", () => ({ native: { searchNotes: mocks.searchNotes } }));
vi.mock("../../features/search/tagSearchIndex", () => ({ loadTagSearchIndex: vi.fn(async () => null) }));

import { SearchPanel } from "./SearchPanel";

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  mocks.searchNotes.mockReset();
  mocks.searchNotes.mockResolvedValue([
    { id: "d1", kind: "note", title: "日记里的命中", snippet: "", matchType: "title", updatedAt: "2026-11-09" },
    { id: "n2", kind: "note", title: "普通文档命中", snippet: "", matchType: "title", updatedAt: "2026-11-08" },
    { id: "q1", kind: "quick-note", title: "小记命中", snippet: "", matchType: "title", updatedAt: "2026-11-07" },
  ]);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const flush = () => act(async () => { await vi.advanceTimersByTimeAsync(220); });

function render(options: { initialSpace?: "library" | "quick" | "tags" | "ai" | "diary"; diaryNoteIds?: ReadonlySet<string> } = {}) {
  act(() => root.render(createElement(SearchPanel, {
    open: true,
    initialQuery: "命中",
    onOpenNote: vi.fn(),
    onOpenQuickNote: vi.fn(),
    onClose: vi.fn(),
    initialSpace: options.initialSpace,
    diaryNoteIds: options.diaryNoteIds,
  })));
}

describe("SearchPanel 日记空间筛选（261217 空间筛选后的同口径）", () => {
  it("日记空间 + 日记集合：只留日记文档命中（小记与普通文档被排除）", async () => {
    render({ initialSpace: "diary", diaryNoteIds: new Set(["d1"]) });
    await flush();
    expect(document.body.textContent).toContain("日记里的命中");
    expect(document.body.textContent).not.toContain("普通文档命中");
    expect(document.body.textContent).not.toContain("小记命中");
  });

  it("默认空间 = 知识库（没传 diaryNoteIds 就不排除日记），小记不出现", async () => {
    render();
    await flush();
    expect(document.body.textContent).toContain("日记里的命中");
    expect(document.body.textContent).toContain("普通文档命中");
    expect(document.body.textContent).not.toContain("小记命中");
  });

  it("空日记集合 = 一篇都没有（不当成不过滤）", async () => {
    render({ initialSpace: "diary", diaryNoteIds: new Set() });
    await flush();
    expect(document.body.textContent).toMatch(/没有匹配结果|无匹配结果/);
  });

  it("知识库空间：排除日记条目与小记（知识库, 非日记文档）", async () => {
    render({ initialSpace: "library", diaryNoteIds: new Set(["d1"]) });
    await flush();
    expect(document.body.textContent).toContain("普通文档命中");
    expect(document.body.textContent).not.toContain("日记里的命中");
    expect(document.body.textContent).not.toContain("小记命中");
  });

  it("D7 复核：日记空间默认筛选 + 关键词 <mark> 高亮", async () => {
    mocks.searchNotes.mockResolvedValue([
      { id: "d1", kind: "note", title: "日记里的命中", snippet: "正文里有<mark>命中</mark>的段落", matchType: "title", updatedAt: "2026-11-09" },
    ]);
    render({ initialSpace: "diary", diaryNoteIds: new Set(["d1"]) });
    await flush();
    // 默认空间筛选 = 日记（本次打开按 initialSpace 重置）
    const activeTab = [...document.querySelectorAll<HTMLElement>('[role="tab"][aria-selected="true"]')]
      .map((el) => (el.textContent ?? "").trim());
    expect(activeTab).toEqual(["日记"]);
    // 命中高亮（<mark>）仍由既有搜索面板渲染
    expect(document.body.querySelector("mark")?.textContent).toBe("命中");
  });

  it("D7 复核：日记空间无结果时只提示当前空间，不提供「搜索全部范围」", async () => {
    // 无结果时引导只在当前空间，不提供「搜索全部范围」
    mocks.searchNotes.mockResolvedValue([{ id: "n2", kind: "note", title: "普通文档命中", snippet: "", matchType: "title", updatedAt: "2026-11-08" }]);
    render({ initialSpace: "diary", diaryNoteIds: new Set(["d1"]) });
    await flush();
    expect(document.body.textContent).toContain("当前只在「日记」中搜索");
    expect([...document.querySelectorAll("button")].some((btn) => (btn.textContent ?? "").trim() === "搜索全部范围")).toBe(false);
  });
});
