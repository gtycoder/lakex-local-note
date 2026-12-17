/**
 * 261217 桌面搜索「空间筛选」判据（纯逻辑，零 IO）。
 *
 * 261217 二改（用户）：只保留 5 个一级空间，顺序 = 左侧活动轨默认顺序（小记 / 知识库 / 标签 / AI 写作 / 日记），
 * 不再有「全部」与第二行字段范围页签。
 * - quick 小记：kind quick-note（标题/正文）；
 * - library 知识库：文档（标题/正文），去掉日记条目与小记；
 * - tags 标签：按标签名匹配文档 + 小记（matchType = tag）；
 * - ai AI 写作：AI 历史会话（标题 / 提示词命中，不搜消息正文）；
 * - diary 日记：diaryNoteIds 内的文档。
 * `all` 仅作为旧调用/单测兼容保留（不出现在 UI 的 SEARCH_SPACES 里）。
 * 空间是**设备本地视图**：只影响本次展示，不写库、不进同步、不持久化（每次打开按当前空间重置）。
 */

import { filterDiarySearchHits } from "../diary/diarySearch";

export type SearchSpace = "all" | "library" | "quick" | "tags" | "ai" | "diary";

/** 空间页签（单一来源；顺序 = 桌面左侧活动轨默认顺序：小记 → 知识库 → 标签 → AI 写作 → 日记）。 */
export const SEARCH_SPACES: ReadonlyArray<{ id: SearchSpace; label: string }> = [
  { id: "quick", label: "小记" },
  { id: "library", label: "知识库" },
  { id: "tags", label: "标签" },
  { id: "ai", label: "AI 写作" },
  { id: "diary", label: "日记" },
];

export const DEFAULT_SEARCH_SPACE: SearchSpace = "library";

export function normalizeSearchSpace(raw: unknown): SearchSpace {
  return SEARCH_SPACES.some((item) => item.id === raw) ? (raw as SearchSpace) : DEFAULT_SEARCH_SPACE;
}

export function searchSpaceLabel(space: SearchSpace): string {
  if (space === "all") return "全部";
  return SEARCH_SPACES.find((item) => item.id === space)?.label ?? "知识库";
}

/** 桌面一级空间 → 默认空间筛选（标签=标签空间；回收站/资源等无独立空间 ⇒ 知识库）。 */
export function searchSpaceForWorkspace(workspace: string | null | undefined): SearchSpace {
  switch (workspace) {
    case "quick-notes": return "quick";
    case "library": return "library";
    case "tags": return "tags";
    case "ai-writing": return "ai";
    case "diary": return "diary";
    default: return DEFAULT_SEARCH_SPACE;
  }
}

export interface SpaceSearchResult { id: string; kind?: string; matchType?: string }

/**
 * 按空间过滤：保留原顺序、不改字段。
 * 其余空间排除标签命中（标签匹配专属「标签」空间）；日记分支复用 diarySearch 的既有判据。
 * 未给 diaryNoteIds 时不排除（全库未知）；空集合 = 日记一篇都没有。
 */
export function filterBySearchSpace<T extends SpaceSearchResult>(
  hits: readonly T[],
  space: SearchSpace,
  diaryNoteIds?: ReadonlySet<string> | null,
): T[] {
  if (space === "all") return [...hits];
  if (space === "tags") return hits.filter((hit) => hit.matchType === "tag");
  if (space === "quick") return hits.filter((hit) => hit.kind === "quick-note" && hit.matchType !== "tag");
  if (space === "ai") return hits.filter((hit) => hit.kind === "ai-writing");
  if (space === "diary") return diaryNoteIds ? filterDiarySearchHits(hits, diaryNoteIds).filter((hit) => hit.matchType !== "tag") : [];
  return hits.filter((hit) => (hit.kind ?? "note") === "note" && hit.matchType !== "tag" && !diaryNoteIds?.has(hit.id));
}

/** 单条命中是否属于当前空间筛选（= filterBySearchSpace 的单条版，供单测/调用方复用）。 */
export function matchesSearchSpace(
  result: SpaceSearchResult,
  space: SearchSpace,
  diaryNoteIds?: ReadonlySet<string> | null,
): boolean {
  return filterBySearchSpace([result], space, diaryNoteIds).length > 0;
}

/** 当前空间无结果时的引导（不再提供「搜索全部范围」——UI 已无『全部』页签）。 */
export function searchSpaceNoResultHint(space: SearchSpace): { title: string; detail: string } {
  if (space === "tags") return { title: "没有匹配结果", detail: "标签空间按标签名匹配文档与小记；换个标签名试试，或切换上方空间" };
  return { title: "没有匹配结果", detail: "当前只在「" + searchSpaceLabel(space) + "」中搜索；换个关键词，或切换上方空间" };
}
