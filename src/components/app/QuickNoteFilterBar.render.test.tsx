// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QuickNoteFilterBar } from "./QuickNoteFilterBar";
import type { QuickNoteFiltersSnapshot } from "../../features/quickNotes/quickNoteFilterSummary";
import type { QuickNoteTagSummary } from "../../core/quickNoteTags";

const tags: QuickNoteTagSummary[] = [
  { id: "t1", name: "灵感", createdAt: "T", updatedAt: "T", count: 2 },
  { id: "t2", name: "项目", createdAt: "T", updatedAt: "T", count: 5 },
  { id: "t3", name: "读书", createdAt: "T", updatedAt: "T", count: 1 },
  { id: "t4", name: "工作", createdAt: "T", updatedAt: "T", count: 3 },
  { id: "t5", name: "生活", createdAt: "T", updatedAt: "T", count: 4 },
];
const base: QuickNoteFiltersSnapshot = { searchQuery: "", timeFilter: { kind: "any" }, typeFilter: "all", tagFilter: { kind: "all" }, onThisDay: false };

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

function render(overrides: Partial<QuickNoteFiltersSnapshot> = {}, counts: { total?: number; visible?: number; untagged?: number } = {}) {
  const handlers = {
    onSelectTag: vi.fn(), onRemoveChip: vi.fn(), onClearAll: vi.fn(), onMoreTags: vi.fn(),
  };
  act(() => root.render(createElement(QuickNoteFilterBar, {
    state: { ...base, ...overrides },
    tags, tagOptions: tags,
    untaggedCount: counts.untagged ?? 2,
    totalCount: counts.total ?? 5,
    visibleCount: counts.visible ?? 5,
    ...handlers,
  })));
  return handlers;
}
const chips = (): HTMLButtonElement[] => [...document.body.querySelectorAll<HTMLButtonElement>(".quick-notes-filterbar__scroll button")];
const buttonByText = (text: string): HTMLButtonElement | undefined => chips().find((button) => (button.textContent ?? "").includes(text));
const countText = (): string => document.body.querySelector<HTMLElement>(".quick-notes-filterbar__count")!.textContent ?? "";

describe("QuickNoteFilterBar（Q3+Q7 同一条筛选摘要栏）", () => {
  it("默认态 = 全部 / 无标签 / 按关联数前 4 个标签 + 更多标签…；计数「共 m 条」", () => {
    render();
    const texts = chips().map((button) => (button.textContent ?? "").replace(/\s+/g, ""));
    expect(texts).toEqual(["全部(5)", "无标签(2)", "项目(5)", "生活(4)", "工作(3)", "灵感(2)", "更多标签…"]);
    expect(buttonByText("全部")!.className).toContain("is-selected");
    expect(countText()).toBe("共 5 条");
    expect(document.body.querySelector("[role=group]")!.getAttribute("aria-label")).toBe("按标签筛选小记");
  });

  it("点快筛标签：全部 / 无标签 / 标签 各走 onSelectTag；更多标签… 把按钮作为锚点交给选择器", () => {
    const handlers = render();
    act(() => buttonByText("全部")!.click());
    expect(handlers.onSelectTag).toHaveBeenLastCalledWith({ kind: "all" });
    act(() => buttonByText("无标签")!.click());
    expect(handlers.onSelectTag).toHaveBeenLastCalledWith({ kind: "untagged" });
    act(() => buttonByText("项目")!.click());
    expect(handlers.onSelectTag).toHaveBeenLastCalledWith({ kind: "tag", id: "t2" });
    act(() => buttonByText("更多标签")!.click());
    expect(handlers.onMoreTags).toHaveBeenCalledTimes(1);
    expect((handlers.onMoreTags.mock.calls[0] as unknown[])[0]).toBe(buttonByText("更多标签"));
  });

  it("当前选中标签不在前 4 时仍显示（「当前选中」始终可见）；单个标签筛选计数为「显示 n / 共 m 条」", () => {
    render({ tagFilter: { kind: "tag", id: "t3" } }, { total: 5, visible: 1 });
    const texts = chips().map((button) => (button.textContent ?? "").replace(/\s+/g, ""));
    expect(texts).toEqual(["全部(5)", "无标签(2)", "读书(1)", "项目(5)", "生活(4)", "工作(3)", "灵感(2)", "更多标签…"]);
    expect(buttonByText("读书")!.className).toContain("is-selected");
    expect(countText()).toBe("显示 1 / 共 5 条");
    // 再点已选中的标签 = 回到全部
    const handlers = render({ tagFilter: { kind: "tag", id: "t3" } });
    act(() => buttonByText("读书")!.click());
    expect(handlers.onSelectTag).toHaveBeenLastCalledWith({ kind: "all" });
  });

  it("摘要态：chips 与生效条件一致、每个可单删、带清除全部与结果计数；不再显示快筛标签", () => {
    const handlers = render({
      searchQuery: "牛奶", timeFilter: { kind: "last7" }, typeFilter: "all", onThisDay: true,
      tagFilter: { kind: "selection", include: ["t1"], exclude: ["t2"] },
    }, { total: 8, visible: 2 });
    const labels = chips().map((button) => (button.textContent ?? "").trim());
    expect(labels).toEqual(["搜索：牛奶", "时间：近 7 天", "那年今日", "包含：灵感", "排除：项目", "清除全部"]);
    expect(countText()).toBe("显示 2 / 共 8 条");
    for (const chip of chips().slice(0, 5)) {
      expect(chip.className).toContain("ln-chip");
      expect(chip.getAttribute("aria-label")).toMatch(/^移除筛选：/);
    }
    expect(document.body.querySelector(".quick-notes-filterbar")!.getAttribute("data-active")).toBe("1");
    // 单删：点 chip 只把该条件交给 removeFilterChip
    act(() => buttonByText("包含：灵感")!.click());
    expect(handlers.onRemoveChip).toHaveBeenCalledWith({ id: "tag-in:t1", kind: "tagInclude", tagId: "t1", label: "包含：灵感" });
    act(() => buttonByText("搜索：牛奶")!.click());
    expect(handlers.onRemoveChip).toHaveBeenCalledWith({ id: "search", kind: "search", label: "搜索：牛奶" });
    act(() => buttonByText("清除全部")!.click());
    expect(handlers.onClearAll).toHaveBeenCalledTimes(1);
  });

  it("类型 / 无标签 / 那年今日摘要：条件如实反映当前状态（类型与标签互斥后无残留标签 chip）", () => {
    render({ typeFilter: "image", tagFilter: { kind: "all" }, onThisDay: true }, { total: 6, visible: 1 });
    const labels = chips().map((button) => (button.textContent ?? "").trim());
    expect(labels).toEqual(["那年今日", "类型：图片", "清除全部"]);
    render({ tagFilter: { kind: "untagged" } }, { total: 6, visible: 4 });
    expect(chips().map((button) => (button.textContent ?? "").trim())).toEqual(["无标签", "清除全部"]);
    expect(countText()).toBe("显示 4 / 共 6 条");
  });
});
