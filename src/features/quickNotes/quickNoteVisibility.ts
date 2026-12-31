/**
 * 小记可见集/命中判定（Q1/Q6b/Q4b 共用）：与 useQuickNoteFilters 的过滤链同口径——
 * 时间 → 标签 → 类型 → 那年今日 → 轻量搜索 ∪ 正文命中（AND 组合）。
 * 用途：折叠置顶组时统计「置顶分组里仍匹配当前条件+搜索的条数」（组头计数），不重跑第二套列表。
 */
import { matchesQuickNoteTimeFilter, type QuickNoteTimeFilter } from "../../core/quickNoteFilters";
import { matchesQuickNoteTagFilter, type QuickNoteTagFilter } from "../../core/quickNoteTags";
import { quickNoteMatchesType, type QuickNoteTypeFilter } from "../../core/quickNoteTypeFilter";
import { normalizeQuickNoteQuery, quickNoteMatchesQuery } from "../../core/quickNoteSearch";
import type { QuickNoteListSummary } from "../../lib/types";
import { isQuickNoteOnThisDay } from "./quickNoteDateGroups";

export interface QuickNoteMatchCriteria {
  timeFilter: QuickNoteTimeFilter;
  tagFilter: QuickNoteTagFilter;
  typeFilter: QuickNoteTypeFilter;
  onThisDay: boolean;
  searchQuery: string;
  /** Q6b 正文命中 id 集合（null = 无正文命中/未搜索）。 */
  bodyHitIds?: ReadonlySet<string> | null;
}

/** 当前条目是否命中全部生效条件（时间 / 标签 / 类型 / 那年今日 / 搜索 = 轻量 ∪ 正文）。 */
export function matchesQuickNoteCriteria(item: QuickNoteListSummary, criteria: QuickNoteMatchCriteria): boolean {
  if (!matchesQuickNoteTimeFilter(item.createdAt, criteria.timeFilter)) return false;
  if (criteria.onThisDay && !isQuickNoteOnThisDay(item.createdAt)) return false;
  if (!matchesQuickNoteTagFilter(item.tagIds, criteria.tagFilter)) return false;
  if (!quickNoteMatchesType(item, criteria.typeFilter, (note) => note.assetMimeTypes.map((mimeType) => ({ mimeType })))) return false;
  const query = normalizeQuickNoteQuery(criteria.searchQuery);
  if (!query) return true;
  return quickNoteMatchesQuery(item, query) || !!criteria.bodyHitIds?.has(item.id);
}
