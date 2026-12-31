import { describe, expect, it } from "vitest";
import {
  buildQuickNoteFilterChips,
  hasActiveQuickNoteFilters,
  isQuickNoteFilterSummaryActive,
  quickNoteFilterCountLabel,
  quickNoteQuickTags,
  type QuickNoteFiltersSnapshot,
} from "./quickNoteFilterSummary";
import type { QuickNoteTagSummary } from "../../core/quickNoteTags";

const base: QuickNoteFiltersSnapshot = {
  searchQuery: "", timeFilter: { kind: "any" }, typeFilter: "all", tagFilter: { kind: "all" }, onThisDay: false,
};
const tags: QuickNoteTagSummary[] = [
  { id: "t1", name: "灵感", createdAt: "T", updatedAt: "T", count: 2 },
  { id: "t2", name: "项目", createdAt: "T", updatedAt: "T", count: 5 },
  { id: "t3", name: "读书", createdAt: "T", updatedAt: "T", count: 1 },
  { id: "t4", name: "工作", createdAt: "T", updatedAt: "T", count: 3 },
  { id: "t5", name: "生活", createdAt: "T", updatedAt: "T", count: 4 },
];
const nameOf = (id: string): string => tags.find((tag) => tag.id === id)?.name ?? "已删除标签";

describe("筛选摘要栏派生（Q3+Q7）", () => {
  it("默认态：不进入摘要态；无筛选计数为「共 m 条」；单个标签筛选显示「显示 n / 共 m 条」但仍在快筛态", () => {
    expect(isQuickNoteFilterSummaryActive(base)).toBe(false);
    expect(hasActiveQuickNoteFilters(base)).toBe(false);
    expect(quickNoteFilterCountLabel(3, 3, false)).toBe("共 3 条");
    const tagState: QuickNoteFiltersSnapshot = { ...base, tagFilter: { kind: "tag", id: "t2" } };
    expect(isQuickNoteFilterSummaryActive(tagState)).toBe(false);
    expect(hasActiveQuickNoteFilters(tagState)).toBe(true);
    expect(quickNoteFilterCountLabel(5, 8, true)).toBe("显示 5 / 共 8 条");
  });

  it("搜索 / 时间 / 类型 / 无标签 / 那年今日 / 标签包含排除 ⇒ 摘要态", () => {
    expect(isQuickNoteFilterSummaryActive({ ...base, searchQuery: " 牛奶 " })).toBe(true);
    expect(isQuickNoteFilterSummaryActive({ ...base, timeFilter: { kind: "today" } })).toBe(true);
    expect(isQuickNoteFilterSummaryActive({ ...base, typeFilter: "image" })).toBe(true);
    expect(isQuickNoteFilterSummaryActive({ ...base, tagFilter: { kind: "untagged" } })).toBe(true);
    expect(isQuickNoteFilterSummaryActive({ ...base, onThisDay: true })).toBe(true);
    expect(isQuickNoteFilterSummaryActive({ ...base, tagFilter: { kind: "selection", include: ["t1"], exclude: [] } })).toBe(true);
  });

  it("chips 与生效条件一一对应（含单删所需的 kind/tagId），类型与标签互斥时不出现标签 chip", () => {
    const state: QuickNoteFiltersSnapshot = {
      searchQuery: " 牛奶 ", timeFilter: { kind: "last7" }, typeFilter: "all", onThisDay: true,
      tagFilter: { kind: "selection", include: ["t1"], exclude: ["t2"] },
    };
    expect(buildQuickNoteFilterChips(state, nameOf)).toEqual([
      { id: "search", kind: "search", label: "搜索：牛奶" },
      { id: "time", kind: "time", label: "时间：近 7 天" },
      { id: "on-this-day", kind: "onThisDay", label: "那年今日" },
      { id: "tag-in:t1", kind: "tagInclude", tagId: "t1", label: "包含：灵感" },
      { id: "tag-out:t2", kind: "tagExclude", tagId: "t2", label: "排除：项目" },
    ]);
    // 类型筛选生效时写入方会清空标签筛选 ⇒ 摘要里只有类型条件
    const typed: QuickNoteFiltersSnapshot = { ...base, typeFilter: "image", tagFilter: { kind: "all" } };
    expect(buildQuickNoteFilterChips(typed, nameOf)).toEqual([{ id: "type", kind: "type", label: "类型：图片" }]);
    expect(buildQuickNoteFilterChips({ ...base, tagFilter: { kind: "untagged" } }, nameOf)).toEqual([{ id: "untagged", kind: "untagged", label: "无标签" }]);
    // 单个标签筛选不产生 chips（走快筛的当前选中）
    expect(buildQuickNoteFilterChips({ ...base, tagFilter: { kind: "tag", id: "t1" } }, nameOf)).toEqual([]);
  });

  it("快筛标签：按关联数前 4 个 + 当前选中始终可见 + 超出时给「更多标签…」", () => {
    const quick = quickNoteQuickTags(tags, null);
    expect(quick.top.map((tag) => tag.name)).toEqual(["项目", "生活", "工作", "灵感"]);
    expect(quick.selected).toBeNull();
    expect(quick.hasMore).toBe(true);
    // 选中的标签不在前 4（读书 count=1）⇒ 单独出现在「当前选中」
    const selected = quickNoteQuickTags(tags, "t3");
    expect(selected.selected?.name).toBe("读书");
    expect(selected.top.some((tag) => tag.id === "t3")).toBe(false);
    // 选中的标签已在前 4 ⇒ 不重复
    const inside = quickNoteQuickTags(tags, "t2");
    expect(inside.selected).toBeNull();
    expect(quickNoteQuickTags(tags.slice(0, 4), null).hasMore).toBe(false);
  });
});
