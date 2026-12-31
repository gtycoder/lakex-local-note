/**
 * K3 面包屑父文档链（261231）：把祖先文档链裁成最多约 5 段（含笔记本/标题路径），
 * 长路径中段省略、首尾始终可见；当前文档标题不在祖先链里（正文顶部已有标题，不重复）。
 */
export interface BreadcrumbAncestor {
  noteId: string;
  title: string;
}

export type BreadcrumbAncestorSegment =
  | { kind: "ancestor"; noteId: string; title: string }
  | { kind: "ellipsis" };

/** 祖先链最多直接展示 4 段（加上笔记本名 = 5 段；标题路径另计，遵守「最多约 5 段」）。 */
export const MAX_VISIBLE_BREADCRUMB_ANCESTORS = 4;

/** 稳定、可测的截断：≤ 4 段全显；超过时保留前两段 + 省略号 + 最后一段（首尾始终可见）。 */
export function breadcrumbAncestorSegments(
  ancestors: readonly BreadcrumbAncestor[] | null | undefined,
  max = MAX_VISIBLE_BREADCRUMB_ANCESTORS,
): BreadcrumbAncestorSegment[] {
  const clean = (ancestors ?? [])
    .filter((item) => item && item.noteId)
    .map((item) => ({ kind: "ancestor" as const, noteId: item.noteId, title: item.title?.trim() || "无标题" }));
  if (clean.length <= max) return clean;
  return [clean[0], clean[1], { kind: "ellipsis" }, clean[clean.length - 1]];
}
