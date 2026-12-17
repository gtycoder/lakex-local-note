/**
 * 261217 移动端搜索「空间筛选」判据（纯逻辑，零 IO；对齐桌面端的「从哪个空间点进去默认筛哪个空间」）。
 * 261217 二改：只保留 5 个一级空间，不再有「全部」与第二行字段范围。
 * 261217 三改（用户）：顺序改为 小记 / 知识库 / 标签 / AI 写作 / 日记（小记放最左侧）。
 * - library 知识库：文档（标题/正文），去掉日记条目与小记；
 * - quick 小记：kind quick-note；
 * - tags 标签：按标签名匹配文档 + 小记（召回走 bridge.searchNotes(q, "tags")）；
 * - ai AI 写作：AI 历史对话（title/preview 搜索）；
 * - diary 日记：diaryNoteIds 内的文档（标题/正文）。
 * 空间是设备本地视图：只影响本次召回展示，不写库、不进同步。
 */
export type SearchSpace = "library" | "quick" | "tags" | "ai" | "diary";

export const SEARCH_SPACES: ReadonlyArray<{ id: SearchSpace; label: string }> = [
  // 261217 三改（用户）：小记放最左侧（与桌面左轨默认顺序一致）。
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
  return SEARCH_SPACES.find((item) => item.id === space)?.label ?? "知识库";
}

/** 首页当前 tab → 默认空间筛选（与底部 Dock 的 5 个空间一一对应）。 */
export function defaultSearchSpaceForTab(tab: string | null | undefined): SearchSpace {
  switch (tab) {
    case "library": return "library";
    case "quick": return "quick";
    case "tags": return "tags";
    case "ai": return "ai";
    case "diary": return "diary";
    default: return DEFAULT_SEARCH_SPACE;
  }
}

export interface SpaceSearchResult { id: string; kind?: string; matchedTags?: string[] }

function matchedTagHit(result: SpaceSearchResult): boolean {
  return Array.isArray(result.matchedTags) && result.matchedTags.length > 0;
}

/** 单条检索结果是否属于当前空间筛选。 */
export function matchesSearchSpace(
  result: SpaceSearchResult,
  space: SearchSpace,
  diaryNoteIds?: ReadonlySet<string> | null,
): boolean {
  if (space === "tags") return Array.isArray(result.matchedTags) && result.matchedTags.length > 0;
  if (space === "quick") return result.kind === "quick-note";
  if (space === "ai") return result.kind === "ai-writing";
  if (result.kind === "quick-note" || result.kind === "ai-writing") return false;
  if (space === "diary") return !matchedTagHit(result) && Boolean(diaryNoteIds?.has(result.id));
  return !matchedTagHit(result) && !diaryNoteIds?.has(result.id);
}

/** 空间说明（搜索框下常驻一行；移动端没有 hover，说明必须可见）。 */
export function searchSpaceHint(space: SearchSpace): string {
  switch (space) {
    case "quick": return "搜小记的正文";
    case "tags": return "按标签名匹配文档与小记";
    case "ai": return "按会话标题与预览匹配 AI 历史对话";
    case "diary": return "搜日记的标题与正文";
    default: return "搜知识库文档的标题与正文";
  }
}
