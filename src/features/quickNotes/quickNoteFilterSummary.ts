/**
 * 小记筛选摘要（261231 Q3+Q7）的纯派生：哪些条件进入摘要态、chips 文案、计数文案、快筛标签。
 * 条件永远从**实际生效的筛选状态**派生，不另存一份；类型与标签互斥由写入方（changeTypeFilter /
 * applyFilterState）保证，因此不会出现已失效的标签条件。
 */
import { quickNoteTimeFilterLabel, type QuickNoteTimeFilter } from "../../core/quickNoteFilters";
import { QUICK_NOTE_TYPE_OPTIONS, type QuickNoteTypeFilter } from "../../core/quickNoteTypeFilter";
import type { QuickNoteTagFilter, QuickNoteTagSummary } from "../../core/quickNoteTags";

export interface QuickNoteFiltersSnapshot {
  searchQuery: string;
  timeFilter: QuickNoteTimeFilter;
  typeFilter: QuickNoteTypeFilter;
  tagFilter: QuickNoteTagFilter;
  /** Q10「那年今日」本地回顾筛选。 */
  onThisDay: boolean;
}

export type QuickNoteFilterChip =
  | { id: "search"; kind: "search"; label: string }
  | { id: "time"; kind: "time"; label: string }
  | { id: "type"; kind: "type"; label: string }
  | { id: "untagged"; kind: "untagged"; label: string }
  | { id: "on-this-day"; kind: "onThisDay"; label: string }
  | { id: string; kind: "tagInclude"; tagId: string; label: string }
  | { id: string; kind: "tagExclude"; tagId: string; label: string };

/** 搜索、时间、类型、无标签、高级标签包含/排除、那年今日 ⇒ 进入摘要态（chips + 清除全部）。
 *  单个标签筛选（kind=tag）仍走默认快筛的「当前选中」，不切摘要态（Q7）。 */
export function isQuickNoteFilterSummaryActive(state: QuickNoteFiltersSnapshot): boolean {
  return state.searchQuery.trim().length > 0
    || state.timeFilter.kind !== "any"
    || state.typeFilter !== "all"
    || state.onThisDay
    || state.tagFilter.kind === "untagged"
    || (state.tagFilter.kind === "selection" && (state.tagFilter.include.length > 0 || state.tagFilter.exclude.length > 0));
}

/** 是否有任何生效筛选（含单个标签）→ 决定计数文案「显示 n / 共 m 条」还是「共 m 条」。 */
export function hasActiveQuickNoteFilters(state: QuickNoteFiltersSnapshot): boolean {
  return isQuickNoteFilterSummaryActive(state) || state.tagFilter.kind === "tag";
}

/** 摘要态条件 chips：与当前生效条件一一对应，每个可单删。 */
export function buildQuickNoteFilterChips(
  state: QuickNoteFiltersSnapshot,
  tagNameOf: (tagId: string) => string,
): QuickNoteFilterChip[] {
  const chips: QuickNoteFilterChip[] = [];
  const query = state.searchQuery.trim();
  if (query) chips.push({ id: "search", kind: "search", label: `搜索：${query}` });
  if (state.timeFilter.kind !== "any") {
    chips.push({ id: "time", kind: "time", label: `时间：${quickNoteTimeFilterLabel(state.timeFilter)}` });
  }
  if (state.onThisDay) chips.push({ id: "on-this-day", kind: "onThisDay", label: "那年今日" });
  if (state.typeFilter !== "all") {
    const label = QUICK_NOTE_TYPE_OPTIONS.find((option) => option.id === state.typeFilter)?.label ?? state.typeFilter;
    chips.push({ id: "type", kind: "type", label: `类型：${label}` });
  }
  if (state.tagFilter.kind === "untagged") {
    chips.push({ id: "untagged", kind: "untagged", label: "无标签" });
  } else if (state.tagFilter.kind === "selection") {
    for (const tagId of state.tagFilter.include) {
      chips.push({ id: `tag-in:${tagId}`, kind: "tagInclude", tagId, label: `包含：${tagNameOf(tagId)}` });
    }
    for (const tagId of state.tagFilter.exclude) {
      chips.push({ id: `tag-out:${tagId}`, kind: "tagExclude", tagId, label: `排除：${tagNameOf(tagId)}` });
    }
  }
  return chips;
}

/** 结果计数文案：无筛选「共 m 条」，有筛选「显示 n / 共 m 条」。 */
export function quickNoteFilterCountLabel(visibleCount: number, totalCount: number, filtered: boolean): string {
  return filtered ? `显示 ${visibleCount} / 共 ${totalCount} 条` : `共 ${totalCount} 条`;
}

export interface QuickNoteQuickTags {
  /** 按关联数降序的前 N 个标签（并列保持目录顺序）。 */
  top: QuickNoteTagSummary[];
  /** 当前选中但不在前 N 的标签（Q7：当前选中始终可见）。 */
  selected: QuickNoteTagSummary | null;
  /** 目录里有超出前 N 的标签 ⇒ 显示「更多标签…」。 */
  hasMore: boolean;
}

export function quickNoteQuickTags(
  tags: readonly QuickNoteTagSummary[],
  selectedId: string | null = null,
  limit = 4,
): QuickNoteQuickTags {
  const ranked = tags
    .map((tag, index) => ({ tag, index }))
    .sort((a, b) => b.tag.count - a.tag.count || a.index - b.index);
  const top = ranked.slice(0, limit).map((entry) => entry.tag);
  const selected = selectedId && !top.some((tag) => tag.id === selectedId)
    ? tags.find((tag) => tag.id === selectedId) ?? null
    : null;
  return { top, selected, hasMore: tags.length > limit };
}
