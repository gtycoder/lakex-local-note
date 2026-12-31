/**
 * 标签空间（桌面一级入口「标签」）的**纯逻辑**（261105 P1）。
 *
 * 定稿：标签空间 = **只读聚合视图 + 就地元数据管理**，不是第三个同步空间。
 * - 目录沿用 quick-notes 库的 tags（已同步；active only、含 0 引用标签）；
 * - 文档关系在小记库 tag_links(target_kind='note')，经 IPC list_note_tag_links 一次性取回；
 * - 本文件只做数据整形/筛选/排序，零 IO、可单测。
 */
import type { NoteSummary, QuickNoteListSummary, QuickNoteTag } from "../../lib/types";
import { compareTagUpdatedAtDesc, countTagRefs, tagFallbackTitle } from "../../core/tagAggregate";
import type { NoteKind } from "../../core/noteKind";
import { normalizeQuickNoteTag } from "../../core/quickNoteTags";

/** 目录行（展示用）：引用计数 = 文档数 / 小记数（同一篇文档重复引用只算一次）。 */
export interface TagDirectoryEntry {
  id: string;
  name: string;
  /** 创建时间（默认排序「新的在前」= createdAt DESC → 名称，与后端 list() 默认口径一致）。 */
  createdAt: string;
  /** 最小可取到的"最近更新"（标签自身 updatedAt；没有引用时为标签自身时间）。 */
  updatedAt: string;
  docCount: number;
  quickNoteCount: number;
}

/** 文档 → 标签 id（本机 position 顺序）。 */
export type DocumentTagLinks = Record<string, string[]>;

const isStringArray = (value: unknown): value is string[] => Array.isArray(value) && value.every((item) => typeof item === "string");

/** IPC 回来的关系表兜底校验（脏数据宁可丢掉也不要让页面崩）。 */
export function normalizeDocumentTagLinks(raw: unknown): DocumentTagLinks {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: DocumentTagLinks = {};
  for (const [noteId, tagIds] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof noteId !== "string" || noteId.length === 0 || !isStringArray(tagIds)) continue;
    const unique = [...new Set(tagIds)];
    if (unique.length > 0) out[noteId] = unique;
  }
  return out;
}

/** 每个标签的文档引用数（同一篇重复引用只算一次；liveNoteIds 过滤已不存在/回收站的文档）。 */
export function documentCountByTag(links: DocumentTagLinks, liveNoteIds?: ReadonlySet<string>): Map<string, number> {
  return countTagRefs(links, liveNoteIds);
}

/** 每个标签的小记引用数（小记列表 summary 已带 tagIds）。 */
export function quickNoteCountByTag(quickNotes: readonly QuickNoteListSummary[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const note of quickNotes) {
    for (const tagId of new Set(note.tagIds ?? [])) counts.set(tagId, (counts.get(tagId) ?? 0) + 1);
  }
  return counts;
}

/**
 * 标签目录（保持传入目录顺序 = 本机标签顺序：未手动排序 = 新→旧、手动排序 = sort_order）。
 * 只统计 active 标签；引用数来自文档关系 + 小记列表。
 */
export function buildTagDirectory(input: {
  tags: readonly QuickNoteTag[];
  documentLinks: DocumentTagLinks;
  notes?: readonly NoteSummary[];
  quickNotes: readonly QuickNoteListSummary[];
}): TagDirectoryEntry[] {
  const liveNoteIds = input.notes ? new Set(input.notes.map((note) => note.id)) : undefined;
  const docCounts = documentCountByTag(input.documentLinks, liveNoteIds);
  const quickCounts = quickNoteCountByTag(input.quickNotes);
  // 目录本身已是 active-only（标签删除 = 缺席，没有墓碑字段）⇒ 这里不再过滤。
  return input.tags
    .map((tag) => ({
      id: tag.id,
      name: tag.name,
      createdAt: tag.createdAt,
      updatedAt: tag.updatedAt,
      docCount: docCounts.get(tag.id) ?? 0,
      quickNoteCount: quickCounts.get(tag.id) ?? 0,
    }));
}

/** 聚合列表条目（文档/小记统一形状，只读展示 + 跳转用）。 */
export interface TagAggregateItem {
  kind: "doc" | "quickNote";
  id: string;
  title: string;
  updatedAt: string;
  /** 小记预览文本（文档没有；文档标题来自 summary）。 */
  previewText?: string;
  /** 文档类型（仅 kind==="doc" 时有）：只读预览据此选内核视图 / 结构化只读视图。 */
  docKind?: NoteKind;
}

/** 只看文档 / 只看小记 / 两者都要。 */
export type TagAggregateKindFilter = "all" | "doc" | "quickNote";

/** 多标签浏览的匹配方式（T5）：and = 同时满足全部已选标签，or = 满足任一已选标签。 */
export type TagMatchMode = "and" | "or";
export const DEFAULT_TAG_MATCH_MODE: TagMatchMode = "and";

export interface TagAggregateResult {
  docs: TagAggregateItem[];
  quickNotes: TagAggregateItem[];
  total: number;
}

const byUpdatedAtDesc = (a: TagAggregateItem, b: TagAggregateItem): number => compareTagUpdatedAtDesc(a, b);

/**
 * 一组标签下的内容（文档分组 + 小记分组，各自按更新时间倒序）。
 * - and：文档/小记必须同时带齐所有已选标签；or：带任一已选标签即可；
 * - 单个标签时 and/or 结果等价（T5「选中少于 2 个时保持现状」）；
 * - `filter` 只决定返回哪几组（切换「只看文档 / 只看小记」），不改变组内排序。
 */
export function buildTagAggregateForTags(input: {
  tagIds: readonly string[];
  mode?: TagMatchMode;
  documentLinks: DocumentTagLinks;
  notes: readonly NoteSummary[];
  quickNotes: readonly QuickNoteListSummary[];
  filter?: TagAggregateKindFilter;
}): TagAggregateResult {
  const filter = input.filter ?? "all";
  const tagIds = [...new Set(input.tagIds)];
  const mode = input.mode ?? DEFAULT_TAG_MATCH_MODE;
  const docs: TagAggregateItem[] = [];
  const quickNotes: TagAggregateItem[] = [];
  if (tagIds.length === 0) return { docs, quickNotes, total: 0 };
  const matches = (itemTagIds: readonly string[] | undefined): boolean => {
    if (!itemTagIds || itemTagIds.length === 0) return false;
    return mode === "and"
      ? tagIds.every((tagId) => itemTagIds.includes(tagId))
      : tagIds.some((tagId) => itemTagIds.includes(tagId));
  };
  if (filter !== "quickNote") {
    for (const note of input.notes) {
      if (!matches(input.documentLinks[note.id])) continue;
      docs.push({ kind: "doc", id: note.id, title: note.title || tagFallbackTitle("doc"), updatedAt: note.updatedAt, docKind: note.kind ?? "doc" });
    }
    docs.sort(byUpdatedAtDesc);
  }
  if (filter !== "doc") {
    for (const note of input.quickNotes) {
      if (!matches(note.tagIds)) continue;
      quickNotes.push({
        kind: "quickNote",
        id: note.id,
        title: note.previewText || tagFallbackTitle("quickNote"),
        updatedAt: note.updatedAt,
        previewText: note.previewText,
      });
    }
    quickNotes.sort(byUpdatedAtDesc);
  }
  return { docs, quickNotes, total: docs.length + quickNotes.length };
}

/**
 * 单个标签下的内容（旧口径保持不动：排序、分组、filter 语义都走 buildTagAggregateForTags）。
 * 保留此入口给既有调用方/单测；T5 多标签走 buildTagAggregateForTags。
 */
export function buildTagAggregate(input: {
  tagId: string | null;
  documentLinks: DocumentTagLinks;
  notes: readonly NoteSummary[];
  quickNotes: readonly QuickNoteListSummary[];
  filter?: TagAggregateKindFilter;
}): TagAggregateResult {
  return buildTagAggregateForTags({
    tagIds: input.tagId ? [input.tagId] : [],
    mode: "and",
    documentLinks: input.documentLinks,
    notes: input.notes,
    quickNotes: input.quickNotes,
    filter: input.filter,
  });
}

/** 聚合条目到标签 id（预览头「全部标签」chips 用；不新增存储，从现有关系表/小记摘要派生）。 */
export function tagIdsOfAggregateItem(
  item: Pick<TagAggregateItem, "kind" | "id">,
  documentLinks: DocumentTagLinks,
  quickNotes: readonly QuickNoteListSummary[],
): string[] {
  if (item.kind === "doc") return [...new Set(documentLinks[item.id] ?? [])];
  const quick = quickNotes.find((note) => note.id === item.id);
  return [...new Set(quick?.tagIds ?? [])];
}

/** 概览「最近 2–3 条」：文档 + 小记合并后按更新时间倒序（同时间按 kind/id 稳定）。 */
export function recentTagAggregateItems(
  docs: readonly TagAggregateItem[],
  quickNotes: readonly TagAggregateItem[],
  limit = 3,
): TagAggregateItem[] {
  return [...docs, ...quickNotes].sort(byUpdatedAtDesc).slice(0, Math.max(0, limit));
}

/** 目录排序模式（T3）：default = 新的在前（createdAt DESC → 名称）；manual = 传入目录顺序；name / count = 展示视图。 */
export type TagDirectorySort = "default" | "manual" | "name" | "count";
export const DEFAULT_TAG_DIRECTORY_SORT: TagDirectorySort = "default";
export const TAG_DIRECTORY_SORT_STORAGE_KEY = "lakex-local-notes-v3.tags-dir-sort";
export const TAG_DIRECTORY_SORTS: ReadonlyArray<{ id: TagDirectorySort; label: string }> = [
  { id: "default", label: "新的在前" },
  { id: "manual", label: "手动（拖拽后）" },
  { id: "name", label: "名称" },
  { id: "count", label: "关联数降序" },
];
const TAG_DIRECTORY_SORT_IDS: readonly TagDirectorySort[] = TAG_DIRECTORY_SORTS.map((item) => item.id);

export function parseTagDirectorySort(raw: unknown): TagDirectorySort {
  return typeof raw === "string" && TAG_DIRECTORY_SORT_IDS.includes(raw as TagDirectorySort)
    ? (raw as TagDirectorySort)
    : DEFAULT_TAG_DIRECTORY_SORT;
}

function byTagName(a: { name: string }, b: { name: string }): number {
  return a.name.localeCompare(b.name, "zh-CN");
}

export function tagAssociationCount(entry: Pick<TagDirectoryEntry, "docCount" | "quickNoteCount">): number {
  return entry.docCount + entry.quickNoteCount;
}

export function isTagUnused(entry: Pick<TagDirectoryEntry, "docCount" | "quickNoteCount">): boolean {
  return tagAssociationCount(entry) === 0;
}

/** 目录临时排序（纯展示视图，不写 sort_order / manual_order；manual 保持传入顺序）。 */
export function sortTagDirectory(entries: readonly TagDirectoryEntry[], sort: TagDirectorySort): TagDirectoryEntry[] {
  const copy = [...entries];
  if (sort === "name") return copy.sort(byTagName);
  if (sort === "count") return copy.sort((a, b) => tagAssociationCount(b) - tagAssociationCount(a) || byTagName(a, b));
  if (sort === "default") return copy.sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || "") || byTagName(a, b));
  return copy;
}

/** 目录搜索/未使用筛选（只作用于目录，不改聚合结果；保持传入顺序）。 */
export function filterTagDirectory(
  entries: readonly TagDirectoryEntry[],
  query: string,
  unusedOnly = false,
): TagDirectoryEntry[] {
  const needle = query.trim().toLocaleLowerCase();
  return entries.filter((entry) => (!unusedOnly || isTagUnused(entry)) && (!needle || entry.name.toLocaleLowerCase().includes(needle)));
}

/**
 * 归一化后的标签名（与后端 normalizeQuickNoteTag 同口径：NFC、去首尾空白、连续空白压一）；
 * 非法名返回 null（重名检测只对合法名生效，非法名交给后端唯一性/校验报错兜底）。
 */
export function normalizedTagName(raw: string): string | null {
  try {
    return normalizeQuickNoteTag(raw);
  } catch {
    return null;
  }
}

/**
 * 更新时间相对表达（T8）：今天 / 昨天 / 同年 MM-DD / 跨年 YYYY-MM-DD。
 * 无效时间返回空串；按本地日历日比较（不按 24h 差）。
 */
export function formatTagUpdatedTime(iso: string, now: number | Date = Date.now()): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const current = now instanceof Date ? now : new Date(now);
  if (Number.isNaN(current.getTime())) return "";
  const dayStart = (value: Date) => new Date(value.getFullYear(), value.getMonth(), value.getDate()).getTime();
  const dayDiff = Math.round((dayStart(current) - dayStart(date)) / 86400000);
  if (dayDiff === 0) return "今天";
  if (dayDiff === 1) return "昨天";
  const pad = (value: number) => String(value).padStart(2, "0");
  if (date.getFullYear() === current.getFullYear()) return pad(date.getMonth() + 1) + "-" + pad(date.getDate());
  return date.getFullYear() + "-" + pad(date.getMonth() + 1) + "-" + pad(date.getDate());
}

/** 目录拖动排序：把 dragged 移到 over 之前/之后（单一来源 = core 的 moveQuickNoteTagOrder）。 */
export { moveQuickNoteTagOrder as moveTagOrder } from "../../core/quickNoteTags";
