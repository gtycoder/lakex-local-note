/**
 * 标签空间的「上次状态」（设备本地视图，261106 用户验收）：选中标签 / 聚合筛选 / 右栏预览选择 / 中栏滚动。
 *
 * 为什么单独一个纯函数模块：离开标签空间去文档、再点「标签」回来时要恢复原样；状态解析必须
 *  坏值兜底（解析失败 = 全默认无选中）、标签已删 = 清选中、预览条目已不在当前标签下 = 清预览。
 * T5（261231）起选中从单 `tagId` 扩展为 `tagIds + mode`（AND/OR 多标签浏览）：
 *  旧设备本地状态只有 `tagId` ⇒ 读作单元素 tagIds、mode 默认 "and"（向后兼容，仅本机、不进同步）。
 * localStorage 键沿用 `lakex-local-notes-v3.*` 前缀（与三栏宽度 `…tag-space-layout` 并列，**不重复存宽度**）。
 */
import { DEFAULT_TAG_MATCH_MODE, type TagAggregateKindFilter, type TagMatchMode } from "./tagsModel";

export const TAG_STATE_STORAGE_KEY = "lakex-local-notes-v3.tags-state";

export interface TagPreviewRef {
  kind: "doc" | "quickNote";
  id: string;
}

export interface TagSpaceState {
  /** 选中的标签 id（按选择顺序；空 = 未选中；长度 1 = 旧单标签现状）。 */
  tagIds: string[];
  /** 多标签匹配方式（长度 < 2 时不参与计算，保持状态以便恢复用户选择）。 */
  mode: TagMatchMode;
  /** 聚合筛选（全部 / 仅文档 / 仅小记）。 */
  filter: TagAggregateKindFilter;
  /** 右栏当前预览的条目；null = 未选预览。 */
  preview: TagPreviewRef | null;
  /** 中栏滚动位置（像素；越界/坏值按 0）。 */
  scrollTop: number;
}

export const DEFAULT_TAG_SPACE_STATE: TagSpaceState = { tagIds: [], mode: DEFAULT_TAG_MATCH_MODE, filter: "all", preview: null, scrollTop: 0 };

const FILTERS: readonly TagAggregateKindFilter[] = ["all", "doc", "quickNote"];
const MODES: readonly TagMatchMode[] = ["and", "or"];
const PREVIEW_KINDS: ReadonlyArray<TagPreviewRef["kind"]> = ["doc", "quickNote"];

export interface TagStateStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function defaultStorage(): TagStateStorage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

function parsePreview(raw: unknown): TagPreviewRef | null {
  if (!raw || typeof raw !== "object") return null;
  const value = raw as { kind?: unknown; id?: unknown };
  if (typeof value.id !== "string" || !value.id) return null;
  if (!PREVIEW_KINDS.includes(value.kind as TagPreviewRef["kind"])) return null;
  return { kind: value.kind as TagPreviewRef["kind"], id: value.id };
}

function uniqueTagIds(raw: readonly string[]): string[] {
  const out: string[] = [];
  for (const id of raw) if (typeof id === "string" && id && !out.includes(id)) out.push(id);
  return out;
}

/** 解析存储值：任何一项不合法 ⇒ 该项回落默认（不因一条坏字段丢掉整份状态的一致性）。 */
export function parseTagSpaceState(raw: unknown): TagSpaceState {
  if (!raw || typeof raw !== "object") return { ...DEFAULT_TAG_SPACE_STATE };
  const value = raw as { tagId?: unknown; tagIds?: unknown; mode?: unknown; filter?: unknown; preview?: unknown; scrollTop?: unknown };
  // 新格式 tagIds 优先；旧设备本地状态只有 tagId ⇒ 兼容读成单标签。
  const rawTagIds = Array.isArray(value.tagIds)
    ? value.tagIds.filter((id): id is string => typeof id === "string")
    : (typeof value.tagId === "string" && value.tagId ? [value.tagId] : []);
  const tagIds = uniqueTagIds(rawTagIds);
  const mode = MODES.includes(value.mode as TagMatchMode) ? (value.mode as TagMatchMode) : DEFAULT_TAG_SPACE_STATE.mode;
  const filter = FILTERS.includes(value.filter as TagAggregateKindFilter)
    ? (value.filter as TagAggregateKindFilter)
    : DEFAULT_TAG_SPACE_STATE.filter;
  const preview = tagIds.length > 0 ? parsePreview(value.preview) : null;
  const scrollTop = typeof value.scrollTop === "number" && Number.isFinite(value.scrollTop) && value.scrollTop > 0
    ? Math.floor(value.scrollTop)
    : 0;
  return { tagIds, mode, filter, preview, scrollTop };
}

export function readTagSpaceState(storage: TagStateStorage | null = defaultStorage()): TagSpaceState {
  if (!storage) return { ...DEFAULT_TAG_SPACE_STATE };
  try {
    const raw = storage.getItem(TAG_STATE_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_TAG_SPACE_STATE };
    return parseTagSpaceState(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_TAG_SPACE_STATE };
  }
}

export function writeTagSpaceState(state: TagSpaceState, storage: TagStateStorage | null = defaultStorage()): boolean {
  if (!storage) return false;
  try {
    storage.setItem(TAG_STATE_STORAGE_KEY, JSON.stringify(parseTagSpaceState(state)));
    return true;
  } catch {
    return false;
  }
}

export function samePreviewRef(a: TagPreviewRef | null, b: TagPreviewRef | null): boolean {
  if (!a || !b) return a === b;
  return a.kind === b.kind && a.id === b.id;
}

/**
 * 把「存储里的状态」对齐到「当前真实数据」：
 *  - 已选标签里已不存在的（删除/合并/远端变化）逐个剔除；全没了 ⇒ 整份回落默认（无选中、无预览、滚动归零）；
 *  - 还有选中标签时，预览条目不在组合后的当前聚合里 ⇒ 只清预览（保留标签、匹配方式与筛选）；
 *  - 没有选中标签 ⇒ 预览必然清掉。
 */
export function resolveTagSpaceState(
  state: TagSpaceState,
  data: { tagIds: readonly string[]; items: readonly TagPreviewRef[]; },
): TagSpaceState {
  // 运行时再兜一次旧形态（只有 tagId）：旧设备本地状态或老调用方直接传旧对象时也不崩。
  const legacyTagId = typeof (state as { tagId?: unknown }).tagId === "string" ? (state as { tagId?: string }).tagId : undefined;
  const incomingTagIds = Array.isArray(state.tagIds)
    ? state.tagIds
    : (legacyTagId ? [legacyTagId] : []);
  const incomingMode: TagMatchMode = MODES.includes(state.mode as TagMatchMode) ? state.mode : DEFAULT_TAG_SPACE_STATE.mode;
  const normalizedState: TagSpaceState = {
    tagIds: incomingTagIds,
    mode: incomingMode,
    filter: FILTERS.includes(state.filter as TagAggregateKindFilter) ? state.filter : DEFAULT_TAG_SPACE_STATE.filter,
    preview: parsePreview(state.preview),
    scrollTop: typeof state.scrollTop === "number" && Number.isFinite(state.scrollTop) && state.scrollTop > 0 ? Math.floor(state.scrollTop) : 0,
  };
  const tagIds = normalizedState.tagIds.filter((id) => data.tagIds.includes(id));
  if (tagIds.length === 0) return { ...DEFAULT_TAG_SPACE_STATE, scrollTop: 0 };
  const next: TagSpaceState = tagIds.length === normalizedState.tagIds.length
    ? normalizedState
    : { ...normalizedState, tagIds, preview: normalizedState.preview };
  if (next.preview && !data.items.some((item) => samePreviewRef(item, next.preview))) {
    return { ...next, preview: null };
  }
  return next;
}
