/** 小记列表的本地搜索（桌面列表视图 / 可复用）。
 *
 * 只查**已加载的轻量字段**（纯文本镜像 / 预览文本 / 标签），不读正文文件、不建索引；
 * 与「搜索单独立项」的全局 FTS 搜索是两件事（README 设计先决条件 §6）。
 */

export interface QuickNoteSearchable {
  previewText?: string;
  /** 列表投影上的展示标签名（QuickNoteListSummary.tags）：轻量字段搜索包含标签名。 */
  tags?: readonly string[];
  content?: {
    text?: string;
    tags?: readonly string[];
  };
}

/** Q6b：空间内正文搜索命中（复用既有 quick_notes_fts；snippet 为 buildSnippet 生成的已转义 HTML，仅含 <mark>）。 */
export interface QuickNoteBodySearchHit {
  id: string;
  snippet: string;
}

/** 正文搜索 IPC 的查询长度上限（渲染层与主进程 argValidation 共用；超长降级为轻量搜索）。 */
export const QUICK_NOTE_BODY_SEARCH_MAX_QUERY = 500;
/** 空间内正文搜索取回上限（= core/ipcLimits.MAX_SEARCH_RESULTS；渲染层传值，主进程再夹取）。 */
export const QUICK_NOTE_BODY_SEARCH_LIMIT = 200;

/** 查询归一：**locale-independent** 折叠（CORE-10；toLocaleLowerCase 会随宿主 locale 变形）。 */
export function normalizeQuickNoteQuery(query: string): string {
  return query.trim().toLowerCase();
}

export function quickNoteMatchesQuery(note: QuickNoteSearchable, query: string): boolean {
  const needle = normalizeQuickNoteQuery(query);
  if (!needle) return true;
  const haystack = [note.previewText ?? "", note.content?.text ?? "", ...(note.tags ?? []), ...(note.content?.tags ?? [])]
    .join(" ")
    .toLowerCase();
  return haystack.includes(needle);
}

export function filterQuickNotesByQuery<T extends QuickNoteSearchable>(notes: readonly T[], query: string): T[] {
  const needle = normalizeQuickNoteQuery(query);
  if (!needle) return [...notes];
  return notes.filter((note) => quickNoteMatchesQuery(note, needle));
}

/**
 * Q6b：搜索 = 轻量字段命中 ∪ 正文命中（同一查询串；正文命中由 quick_notes_fts 给出 id 集合）。
 * 顺序沿用传入的展示顺序（已筛选 / 已排序 / 置顶优先）；不改变轻量判据。
 */
export function filterQuickNotesBySearch<T extends QuickNoteSearchable & { id: string }>(
  notes: readonly T[],
  query: string,
  bodyHitIds?: ReadonlySet<string> | null,
): T[] {
  const light = filterQuickNotesByQuery(notes, query);
  if (!bodyHitIds || bodyHitIds.size === 0) return light;
  if (!normalizeQuickNoteQuery(query)) return [...notes];
  const matched = new Set(light.map((note) => note.id));
  return notes.filter((note) => matched.has(note.id) || bodyHitIds.has(note.id));
}
