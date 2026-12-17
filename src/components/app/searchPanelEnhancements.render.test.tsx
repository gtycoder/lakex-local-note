// @vitest-environment jsdom
/**
 * 桌面搜索增强（261106；261217 二改：空间筛选只留 5 个一级空间、无字段范围页签）。
 * 覆盖：最近搜索 / 空态引导 / 无结果文案 / 键盘步进与 Esc / 无范围页签回归。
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
}));
vi.mock("../../lib/native", () => ({ native: mocks }));

import { SearchPanel } from "./SearchPanel";
import { RECENT_SEARCH_STORAGE_KEY } from "../../features/search/recentSearches";

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  for (const fn of Object.values(mocks)) fn.mockReset();
  mocks.searchNotes.mockResolvedValue([]);
  mocks.listQuickNoteTags.mockResolvedValue([]);
  mocks.listNoteTagLinks.mockResolvedValue({});
  mocks.listNoteSummaries.mockResolvedValue([]);
  mocks.listQuickNotes.mockResolvedValue([]);
  localStorage.clear();
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount()); host.remove(); vi.useRealTimers(); vi.unstubAllGlobals();
});

const flush = () => act(async () => { await vi.advanceTimersByTimeAsync(240); });
const input = () => document.querySelector<HTMLInputElement>(".search-panel-input-row input")!;
const optionRows = () => [...document.querySelectorAll<HTMLElement>('.search-panel-results [role="option"]')];
const spaceTabs = () => [...document.querySelectorAll<HTMLButtonElement>('[aria-label="搜索空间"] [role="tab"]')];
const spaceTab = (label: string): HTMLButtonElement => {
  const found = spaceTabs().find((el) => (el.textContent ?? "").trim() === label);
  if (!found) throw new Error("找不到空间页签：" + label);
  return found;
};
const click = (el: HTMLElement) => act(() => { el.click(); });
function render(overrides: Partial<Parameters<typeof SearchPanel>[0]> = {}) {
  const props = {
    open: true,
    initialQuery: "",
    onOpenNote: vi.fn(),
    onOpenQuickNote: vi.fn(),
    onClose: vi.fn(),
    ...overrides,
  };
  act(() => root.render(createElement(SearchPanel, props)));
  return props;
}
const typeInto = (value: string) => act(() => {
  const el = input();
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
});
const press = (key: string) => act(() => {
  input().dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
});

describe("搜索面板：最近搜索", () => {
  it("空查询展示最近搜索；点一下即执行；清空后不再出现", async () => {
    localStorage.setItem(RECENT_SEARCH_STORAGE_KEY, JSON.stringify(["标签", "Lake"]));
    render();
    await flush();
    expect(document.body.textContent).toContain("最近搜索");
    expect(document.body.textContent).toContain("Lake");
    const item = optionRows().find((row) => (row.textContent ?? "").includes("Lake"))!;
    click(item);
    await flush();
    expect(input().value).toBe("Lake");
    expect(mocks.searchNotes).toHaveBeenCalledWith("Lake", 50);
    typeInto("");
    await flush();
    const clear = [...document.querySelectorAll<HTMLButtonElement>("button")].find((btn) => (btn.textContent ?? "").trim() === "清空")!;
    click(clear);
    await flush();
    expect(document.body.textContent).not.toContain("最近搜索");
    expect(localStorage.getItem(RECENT_SEARCH_STORAGE_KEY)).toBeNull();
  });

  it("打开结果时把当前查询记进最近搜索（去重置顶）", async () => {
    localStorage.setItem(RECENT_SEARCH_STORAGE_KEY, JSON.stringify(["旧词", "客户"]));
    mocks.searchNotes.mockResolvedValue([{ id: "n1", kind: "note", title: "客户方案", snippet: "", matchType: "title" }]);
    const props = render({ initialQuery: "客户" });
    await flush();
    click(optionRows()[0]);
    await flush();
    expect(props.onOpenNote).toHaveBeenCalledWith("n1", "");
    expect(JSON.parse(localStorage.getItem(RECENT_SEARCH_STORAGE_KEY) ?? "[]")).toEqual(["客户", "旧词"]);
  });

  it("键盘：↑↓ 在最近搜索间移动，Enter 执行", async () => {
    localStorage.setItem(RECENT_SEARCH_STORAGE_KEY, JSON.stringify(["一", "二"]));
    render();
    await flush();
    press("ArrowDown");
    press("ArrowDown");
    expect(optionRows()[1].getAttribute("aria-selected")).toBe("true");
    press("Enter");
    await flush();
    expect(input().value).toBe("二");
  });
});

describe("搜索面板：空态 / 无结果 / 键盘回归", () => {
  it("无关键词：引导说明当前空间 + ⌘K 唤起；不再有第二行搜索范围", async () => {
    render();
    await flush();
    expect(document.body.textContent).toContain("搜索知识库文档");
    expect(document.body.textContent).toContain("⌘K");
    expect(document.querySelector('[role="tablist"][aria-label="搜索范围"]')).toBeNull();
    expect(spaceTabs().length).toBe(5);
  });

  it("无结果：只说当前空间，没有「搜索全部范围」假动作", async () => {
    render({ initialQuery: "无", initialSpace: "quick" });
    await flush();
    expect(document.body.textContent).toContain("没有匹配结果");
    expect(document.body.textContent).toContain("当前只在「小记」中搜索");
    expect([...document.querySelectorAll("button")].some((btn) => (btn.textContent ?? "").trim() === "搜索全部范围")).toBe(false);
  });

  it("键盘 ↑↓ 选择 + Enter 打开；Esc 关闭", async () => {
    mocks.searchNotes.mockResolvedValue([
      { id: "a", kind: "note", title: "结果一", snippet: "", matchType: "title" },
      { id: "b", kind: "note", title: "结果二", snippet: "", matchType: "body" },
    ]);
    const props = render({ initialQuery: "结果" });
    await flush();
    expect(optionRows()[0].getAttribute("aria-selected")).toBe("true");
    press("ArrowDown");
    expect(optionRows()[1].getAttribute("aria-selected")).toBe("true");
    press("ArrowDown");
    expect(optionRows()[0].getAttribute("aria-selected")).toBe("true");
    press("ArrowDown");
    press("Enter");
    await flush();
    expect(props.onOpenNote).toHaveBeenCalledWith("b", "结果");
    expect(props.onClose).toHaveBeenCalled();
    const second = render({ initialQuery: "结果" });
    await flush();
    press("Escape");
    expect(second.onClose).toHaveBeenCalled();
  });

  it("切换空间重跑同一查询（label=标签 → 走标签命中；与主进程结果分开）", async () => {
    mocks.listQuickNoteTags.mockResolvedValue([{ id: "t1", name: "灵感" }]);
    mocks.listNoteTagLinks.mockResolvedValue({ n1: ["t1"] });
    mocks.listNoteSummaries.mockResolvedValue([{ id: "n1", title: "灵感文档", kind: "doc", updatedAt: "2026-11-01T00:00:00.000Z" }]);
    render({ initialQuery: "灵感", initialSpace: "library" });
    await flush();
    click(spaceTab("标签"));
    await flush();
    expect(document.body.textContent).toContain("灵感文档");
    expect(optionRows()[0].textContent).toContain("标签");
  });
});
