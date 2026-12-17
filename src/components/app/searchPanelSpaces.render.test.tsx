// @vitest-environment jsdom
/**
 * 261217 桌面全局搜索「5 个空间」（二改：去掉全部与第二行字段范围）：
 *  - 空间顺序 = 左侧活动轨默认顺序：小记 / 知识库 / 标签 / AI 写作 / 日记；
 *  - 从哪个空间打开默认哪个空间，每次重新打开按当前空间重置；
 *  - 各空间能力：知识库(标题+正文, 排除日记/小记)、小记、日记、标签(按标签名)、AI 写作(标题/提示词)；
 *  - 无结果只提示当前空间，不再有「搜索全部范围」；↑↓ Enter 基于可见结果。
 */
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  searchNotes: vi.fn(),
  listQuickNoteTags: vi.fn(),
  listNoteTagLinks: vi.fn(),
  listNoteSummaries: vi.fn(),
  listQuickNotes: vi.fn(),
  aiWritingList: vi.fn(),
}));
vi.mock("../../lib/native", () => ({ native: mocks }));

import { SearchPanel } from "./SearchPanel";
import type { SearchSpace } from "../../features/search/searchSpace";

const DAY = "2026-12-17T00:00:00.000Z";
const noteHit = { id: "n1", kind: "note", title: "命中 文档", snippet: "", matchType: "title", parentTitle: "笔记本", updatedAt: DAY };
const diaryHit = { id: "d1", kind: "note", title: "命中 日记", snippet: "", matchType: "title", updatedAt: DAY };
const quickHit = { id: "q1", kind: "quick-note", title: "命中 小记", snippet: "", matchType: "title", updatedAt: DAY };
const aiTitle = { id: "ai-title", mode: "chat", title: "命中会话", promptText: "提示词", docRefs: [], createdAt: DAY, updatedAt: DAY };
const aiPrompt = { id: "ai-prompt", mode: "docs", title: "会议纪要", promptText: "总结命中要点", docRefs: [], createdAt: DAY, updatedAt: DAY };

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  for (const fn of Object.values(mocks)) fn.mockReset();
  mocks.searchNotes.mockResolvedValue([noteHit, diaryHit, quickHit]);
  mocks.listQuickNoteTags.mockResolvedValue([{ id: "t1", name: "命中标签" }]);
  mocks.listNoteTagLinks.mockResolvedValue({ tg1: ["t1"] });
  mocks.listNoteSummaries.mockResolvedValue([{ id: "tg1", title: "标签文档", kind: "doc", updatedAt: DAY }]);
  mocks.listQuickNotes.mockResolvedValue([]);
  mocks.aiWritingList.mockResolvedValue([aiTitle, aiPrompt]);
  localStorage.clear();
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount()); host.remove(); vi.useRealTimers(); vi.unstubAllGlobals();
  document.body.innerHTML = "";
});

const flush = () => act(async () => { await vi.advanceTimersByTimeAsync(240); });
const input = () => document.querySelector<HTMLInputElement>(".search-panel-input-row input")!;
const optionRows = () => [...document.querySelectorAll<HTMLElement>('.search-panel-results [role="option"]')];
const rowTitles = () => optionRows().map((row) => row.querySelector(".ln-row2__title")?.textContent ?? "");
const tablist = (label: string): HTMLElement => {
  const found = [...document.querySelectorAll<HTMLElement>('[role="tablist"]')].find((el) => el.getAttribute("aria-label") === label);
  if (!found) throw new Error("找不到 tablist：" + label);
  return found;
};
const tabs = (label = "搜索空间") => [...tablist(label).querySelectorAll<HTMLButtonElement>('[role="tab"]')];
const spaceTab = (label: string): HTMLButtonElement => {
  const found = tabs().find((el) => (el.textContent ?? "").trim() === label);
  if (!found) throw new Error("找不到空间页签：" + label);
  return found;
};
const selectedSpace = () => tabs().filter((el) => el.getAttribute("aria-selected") === "true").map((el) => (el.textContent ?? "").trim());
const click = (el: HTMLElement) => act(() => { el.click(); });
const press = (key: string) => act(() => { input().dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })); });

interface SearchProps {
  open: boolean;
  initialQuery: string;
  initialSpace?: SearchSpace;
  diaryNoteIds?: ReadonlySet<string>;
  onOpenNote: (id: string, query: string) => void;
  onOpenQuickNote: (id: string) => void;
  onOpenAiConversation: (id: string) => void;
  onClose: () => void;
}
function makeProps(overrides: Partial<SearchProps> = {}): SearchProps {
  return {
    open: true,
    initialQuery: "命中",
    initialSpace: "library",
    diaryNoteIds: new Set(["d1"]),
    onOpenNote: vi.fn<(id: string, query: string) => void>(),
    onOpenQuickNote: vi.fn<(id: string) => void>(),
    onOpenAiConversation: vi.fn<(id: string) => void>(),
    onClose: vi.fn<() => void>(),
    ...overrides,
  };
}
function render(props: SearchProps) {
  act(() => root.render(createElement(SearchPanel, props)));
  return props;
}

describe("SearchPanel 空间筛选（5 个一级空间）", () => {
  it("tablist = 小记/知识库/标签/AI 写作/日记（左轨默认顺序）；无第二行搜索范围", async () => {
    render(makeProps());
    await flush();
    expect(tabs().map((el) => (el.textContent ?? "").trim())).toEqual(["小记", "知识库", "标签", "AI 写作", "日记"]);
    expect(selectedSpace()).toEqual(["知识库"]);
    expect(document.querySelector('[role="tablist"][aria-label="搜索范围"]')).toBeNull();
  });

  it("从哪个空间打开默认筛哪个空间；重新打开按 initialSpace 重置（不沿用上次手选）", async () => {
    const props = render(makeProps({ initialSpace: "quick" }));
    await flush();
    expect(selectedSpace()).toEqual(["小记"]);
    expect(rowTitles()).toEqual(["命中 小记"]);
    click(spaceTab("知识库"));
    await flush();
    expect(selectedSpace()).toEqual(["知识库"]);
    expect(rowTitles()).toEqual(["命中 文档"]);
    render({ ...props, open: false });
    render({ ...props, open: true, initialSpace: "diary" });
    await flush();
    expect(selectedSpace()).toEqual(["日记"]);
    expect(rowTitles()).toEqual(["命中 日记"]);
  });

  it("5 个空间各用各的能力：知识库 / 小记 / 日记 / 标签（按标签名） / AI 写作", async () => {
    const props = render(makeProps({ initialSpace: "library" }));
    await flush();
    expect(rowTitles()).toEqual(["命中 文档"]);
    click(spaceTab("小记")); await flush();
    expect(rowTitles()).toEqual(["命中 小记"]);
    click(spaceTab("日记")); await flush();
    expect(rowTitles()).toEqual(["命中 日记"]);
    click(spaceTab("标签")); await flush();
    expect(rowTitles()).toEqual(["标签文档"]);
    click(spaceTab("AI 写作")); await flush();
    expect(rowTitles()).toEqual(["命中会话", "会议纪要"]);
    click(optionRows()[0]);
    expect(props.onOpenAiConversation).toHaveBeenCalledWith("ai-title");
    expect(props.onClose).toHaveBeenCalled();
    expect(props.onOpenNote).not.toHaveBeenCalled();
  });

  it("AI 写作命中：Sparkles 图标 / AI 写作徽标 / 模式与命中字段元信息", async () => {
    render(makeProps({ initialSpace: "ai" }));
    await flush();
    const rows = optionRows();
    expect(rows).toHaveLength(2);
    expect(rows[0].textContent).toContain("AI 写作");
    expect(rows[0].textContent).toContain("对话写作");
    expect(rows[0].textContent).toContain("标题命中");
    expect(rows[1].textContent).toContain("多文档推理");
    expect(rows[1].textContent).toContain("提示词命中");
    expect(rows[1].querySelector("mark")?.textContent).toBe("命中");
    expect(rows[0].querySelector(".ln-list-item__graphic svg")?.getAttribute("class") ?? "").toContain("sparkles");
  });

  it("无结果：只说当前空间（无「搜索全部范围」按钮）", async () => {
    mocks.searchNotes.mockResolvedValue([noteHit]);
    mocks.aiWritingList.mockResolvedValue([]);
    render(makeProps({ initialSpace: "quick" }));
    await flush();
    expect(optionRows()).toHaveLength(0);
    expect(document.body.textContent).toContain("当前只在「小记」中搜索");
    expect([...document.querySelectorAll("button")].some((btn) => (btn.textContent ?? "").trim() === "搜索全部范围")).toBe(false);
  });

  it("↑↓ Enter 按空间过滤后的可见结果走（小记→日记切换后 ↓ 再 Enter 打开日记文档）", async () => {
    const props = render(makeProps({ initialSpace: "quick" }));
    await flush();
    expect(optionRows()).toHaveLength(1);
    expect(optionRows()[0].getAttribute("aria-selected")).toBe("true");
    press("Enter");
    expect(props.onOpenQuickNote).toHaveBeenCalledWith("q1");
    expect(props.onClose).toHaveBeenCalled();
    click(spaceTab("日记")); await flush();
    expect(rowTitles()).toEqual(["命中 日记"]);
    press("ArrowDown");
    expect(optionRows()[0].getAttribute("aria-selected")).toBe("true");
    press("Enter");
    expect(props.onOpenNote).toHaveBeenCalledWith("d1", "");
  });
});
