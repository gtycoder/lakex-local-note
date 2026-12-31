/**
 * 小记筛选 / 版式 / 展示偏好的域 hook（261112 R1 Q19-5）：从 QuickNotesWorkspace 抽出（**零行为变化**）。
 *
 * 单一来源不变：
 * - 排序档位/文案/比较器 = core/quickNoteSort；本机持久化 = lib/quickNoteSortPref（与移动端同一份）；
 * - 过滤链 = 时间(core/quickNoteFilters) → 标签(core/quickNoteTags) → 类型(core/quickNoteTypeFilter) → 排序 → 置顶；
 * - 版式/置顶是**纯展示偏好**，只存本机 localStorage，不进 S3。
 */
import { useEffect, useMemo, useState, type Dispatch, type SetStateAction } from "react";
import { writeLocalStorage } from "../../lib/localStorageSafe";
import { QUICK_NOTE_SORT_OPTIONS, sortQuickNotes, type QuickNoteSort } from "../../core/quickNoteSort";
import { readQuickNoteSort, writeQuickNoteSort } from "../../lib/quickNoteSortPref";
import { matchesQuickNoteTimeFilter, type QuickNoteTimeFilter } from "../../core/quickNoteFilters";
import {
  buildQuickNoteTagIndex,
  buildQuickNoteTagOptions,
  filterQuickNotesByTag,
  type QuickNoteTagFilter,
  type QuickNoteTagSummary,
} from "../../core/quickNoteTags";
import { filterQuickNotesByType, type QuickNoteTypeFilter } from "../../core/quickNoteTypeFilter";
import { filterQuickNotesBySearch } from "../../core/quickNoteSearch";
import type { QuickNoteListSummary, QuickNoteTag } from "../../lib/types";
import { isQuickNoteOnThisDay } from "./quickNoteDateGroups";
import { matchesQuickNoteCriteria } from "./quickNoteVisibility";

// 小记版式口径（用户 260919 定，261015 与移动端统一）：**纯展示偏好**，只存本机 localStorage、不进 S3。

/**
 * 置顶（用户 260919 指明）：**纯本地**，不进 S3。
 * 依据（已核查）：小记的同步清单只带 `{id, createdAt, updatedAt, contentHash, isConflict, images}`，
 * 没有任何顺序/置顶字段；各端各按本机偏好排序（桌面存 localStorage，移动端按 updated_at）。
 */
const PIN_KEY = "lakex-local-notes-v3.quick-notes-pinned";
const readPins = (): Set<string> => {
  try { return new Set(JSON.parse(localStorage.getItem(PIN_KEY) ?? "[]") as string[]); } catch { return new Set(); }
};
const writePins = (value: Set<string>): void => {
  writeLocalStorage(PIN_KEY, JSON.stringify([...value]));
};

/**
 * 小记的两种版式（对齐语雀云端，用户 260919 定）：
 * - `note`：写作卡（小块，图片/待办 + 展开）+ 卡片流；
 * - `list`：索引列表（标题 + 时间，选中高亮）+ 右侧**全尺寸编辑器**（完整工具栏）。
 * 同 sortBy：**纯展示偏好**，只存本机 localStorage，不进 S3（各端各按自己的偏好展示）。
 */
export type QuickNotesView = "note" | "list";
const VIEW_KEY = "lakex-local-notes-v3.quick-notes-view";
const readViewPref = (): QuickNotesView => {
  try { return localStorage.getItem(VIEW_KEY) === "list" ? "list" : "note"; } catch { return "note"; }
};
const writeViewPref = (value: QuickNotesView): void => {
  writeLocalStorage(VIEW_KEY, value);
};

export interface QuickNoteFiltersApi {
  sortBy: QuickNoteSort;
  /** 排序（状态 + 本机持久化；菜单项直接调用，不需要再单独写 pref）。 */
  setSortBy(next: QuickNoteSort): void;
  sortLabel: string;
  viewMode: QuickNotesView;
  /** 版式（状态 + 本机持久化）。 */
  setViewMode(next: QuickNotesView): void;
  tagFilter: QuickNoteTagFilter;
  setTagFilter: Dispatch<SetStateAction<QuickNoteTagFilter>>;
  timeFilter: QuickNoteTimeFilter;
  setTimeFilter: Dispatch<SetStateAction<QuickNoteTimeFilter>>;
  typeFilter: QuickNoteTypeFilter;
  setTypeFilter: Dispatch<SetStateAction<QuickNoteTypeFilter>>;
  searchQuery: string;
  pinned: Set<string>;
  togglePin(id: string): void;
  /** Q10：那年今日（创建时间同月同日的历史小记，纯本地过滤）。 */
  onThisDay: boolean;
  setOnThisDay: Dispatch<SetStateAction<boolean>>;
  tagIndex: ReturnType<typeof buildQuickNoteTagIndex>;
  tagOptions: QuickNoteTagSummary[];
  visibleItems: QuickNoteListSummary[];
  /** Q1/Q6b：当前展示结果（轻量命中 ∪ 正文命中；折叠置顶组时不含隐藏的置顶项）。 */
  listItems: QuickNoteListSummary[];
  /** Q4b：折叠置顶组时仍匹配当前条件+搜索的置顶条数（组头计数）。 */
  pinnedMatchedCount: number;
  /** 当前 items 里的置顶条数（未过滤）；= 0 时折叠无意义。 */
  pinnedTotal: number;
  /** 置顶组当前是否生效折叠（仅卡片视图 + 已折叠 + 存在置顶）。 */
  pinnedCollapseActive: boolean;
  /** 可见全集总数（计数文案的「共 m 条」；折叠置顶组时不含隐藏置顶项）。 */
  baseTotalCount: number;
}

export function useQuickNoteFilters({ items, tagDirectory, searchQuery = "", bodyHitIds = null, pinnedCollapsed = false }: {
  items: QuickNoteListSummary[];
  tagDirectory: QuickNoteTag[];
  /** 搜索词（Q6 起由 useQuickNoteSearch 防抖后传入；过滤链不变）。 */
  searchQuery?: string;
  /** Q6b：正文命中 id 集合（null = 无正文命中）；轻量命中 ∪ 正文命中。 */
  bodyHitIds?: ReadonlySet<string> | null;
  /** Q4b：置顶组折叠（会话内本地状态；仅卡片视图生效；列表视图不折叠）。 */
  pinnedCollapsed?: boolean;
}): QuickNoteFiltersApi {
  /** 排序口径：四档（最近更新 / 最早更新 / 最新创建 / 最早创建）——纯展示偏好，本机 localStorage，不参与同步 */
  const [sortBy, setSortByState] = useState<QuickNoteSort>(() => readQuickNoteSort());
  /** 排序按钮的提示文案（档位文案与菜单同一份来源）。 */
  const sortLabel = QUICK_NOTE_SORT_OPTIONS.find((o) => o.id === sortBy)?.label ?? "";
  /** 版式：小记卡（note）/ 列表（list）（纯展示偏好，存 localStorage，不参与同步） */
  const [viewMode, setViewModeState] = useState<QuickNotesView>(() => readViewPref());
  /** 标签筛选（全部 / 单标签 / 无标签 / 高级包含排除）。 */
  const [tagFilter, setTagFilter] = useState<QuickNoteTagFilter>({ kind: "all" });
  /** 时间快捷筛选（按创建时间；与类型/标签筛选叠加）。 */
  const [timeFilter, setTimeFilter] = useState<QuickNoteTimeFilter>({ kind: "any" });
  /** 类型筛选：菜单默认「小记」= 全部（对齐语雀 dashboard/notes 的默认勾选）。 */
  const [typeFilter, setTypeFilter] = useState<QuickNoteTypeFilter>("all");
  /** 置顶集合（纯本机偏好，不进 S3）。 */
  const [pinned, setPinned] = useState<Set<string>>(() => readPins());
  /** Q10：那年今日（纯本地回顾筛选，叠加在时间/类型/标签 AND 关系上）。 */
  const [onThisDay, setOnThisDay] = useState(false);

  /** 排序 = 状态 + 本机持久化（调用点只写一次，避免两处各写一份 pref）。 */
  function setSortBy(next: QuickNoteSort): void {
    setSortByState(next);
    writeQuickNoteSort(next);
  }
  /** 版式 = 状态 + 本机持久化。 */
  function setViewMode(next: QuickNotesView): void {
    setViewModeState(next);
    writeViewPref(next);
  }

  /** 置顶/取消置顶（纯本地）。 */
  function togglePin(id: string) {
    setPinned((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id); else next.add(id);
      writePins(next);
      return next;
    });
  }

  /** Q4b：折叠生效时，隐藏的置顶项退出可见全集（Q1 计数/默认打开/筛选计数/可见标签计数一致收窄）。 */
  const pinnedTotal = useMemo(() => items.reduce((count, item) => count + (pinned.has(item.id) ? 1 : 0), 0), [items, pinned]);
  const pinnedCollapseActive = pinnedCollapsed && viewMode === "note" && pinnedTotal > 0;
  const baseItems = useMemo(
    () => (pinnedCollapseActive ? items.filter((item) => !pinned.has(item.id)) : items),
    [items, pinnedCollapseActive, pinned],
  );
  const baseTotalCount = baseItems.length;

  /** 可见全集的标签索引（折叠置顶组时收窄）：无标签 / 标签条计数只看可见小记。 */
  const visibleTagIndex = useMemo(
    () => buildQuickNoteTagIndex(baseItems, tagDirectory, (item) => item.tagIds),
    [baseItems, tagDirectory],
  );

  /**
   * 整个小记库的标签索引（**不随折叠收窄**）：目录选项计数 + 「已选标签是否还在库里」的自动复位判据。
   * 踩坑：折叠置顶组若让自动复位也看收窄后的 tagIndex，只落在置顶小记上的已选标签会被悄悄清掉，
   * 折叠后反而露出未筛选的其它小记 —— 折叠只藏置顶项，不得改筛选条件。
   */
  const libraryTagIndex = useMemo(
    () => buildQuickNoteTagIndex(items, tagDirectory, (item) => item.tagIds),
    [items, tagDirectory],
  );

  /**
   * 对外 `tagIndex`（筛选条快筛 / 「更多标签…」选择器）：计数按可见全集，但**始终补上当前选中的标签**——
   * 折叠置顶组后，只落在置顶小记上的已选标签不能从标签条/选择器里消失（否则看不到/点不到当前条件）。
   */
  const tagIndex = useMemo(() => {
    if (tagFilter.kind !== "tag" || visibleTagIndex.tags.some((tag) => tag.id === tagFilter.id)) return visibleTagIndex;
    const selected = libraryTagIndex.tags.find((tag) => tag.id === tagFilter.id);
    return selected ? { tags: [...visibleTagIndex.tags, selected], untaggedCount: visibleTagIndex.untaggedCount } : visibleTagIndex;
  }, [tagFilter, visibleTagIndex, libraryTagIndex.tags]);

  /**
   * 写作区/选择器/管理页用**完整目录**（含 0 条小记的新标签）；标签条只用 `tagIndex.tags`（有计数才展示）。
   * 计数口径 = 整个小记库（libraryTagIndex），不因折叠置顶组而变。
   * 曾经写作区直接拿 `tagIndex.tags` 查名称 ⇒ 刚加进草稿、尚未保存的标签查不到，回退显示了标签 ID（用户 261024 报）。
   */
  const tagOptions = useMemo<QuickNoteTagSummary[]>(
    () => buildQuickNoteTagOptions(tagDirectory, libraryTagIndex.tags),
    [tagDirectory, libraryTagIndex.tags],
  );

  useEffect(() => {
    // 判据用整库索引：折叠不能清掉只命中置顶小记的已选标签。
    if (tagFilter.kind === "tag" && !libraryTagIndex.tags.some((tag) => tag.id === tagFilter.id)) {
      setTagFilter({ kind: "all" });
    }
  }, [tagFilter, libraryTagIndex.tags]);

  // 高级筛选里的标签可能被删除：把已不存在的 ID 从包含/排除里剔掉，避免形成看不见的隐藏 AND。
  useEffect(() => {
    if (tagFilter.kind !== "selection") return;
    const active = new Set(tagOptions.map((tag) => tag.id));
    const include = tagFilter.include.filter((id) => active.has(id));
    const exclude = tagFilter.exclude.filter((id) => active.has(id));
    if (include.length === tagFilter.include.length && exclude.length === tagFilter.exclude.length) return;
    setTagFilter(include.length === 0 && exclude.length === 0 ? { kind: "all" } : { kind: "selection", include, exclude });
  }, [tagFilter, tagOptions]);

  /** 排序只影响本端展示顺序（不写库、不进 manifest）；四档比较器在 core/quickNoteSort（与移动端同一份）。 */
  const visibleItems = useMemo(() => {
    const timed = baseItems.filter((item) => matchesQuickNoteTimeFilter(item.createdAt, timeFilter)
      && (!onThisDay || isQuickNoteOnThisDay(item.createdAt)));
    const filtered = filterQuickNotesByTag(timed, tagFilter, (item) => item.tagIds);
    // 类型筛选是标签筛选之后的 AND 过滤（小记 / 图片 / 附件）；分类只认资源清单，见 core/quickNoteTypeFilter。
    // DT-05：列表投影只带 mime 清单（不读正文），这里包成该判据要的资源形状。
    const typed = filterQuickNotesByType(filtered, typeFilter, (item) => item.assetMimeTypes.map((mimeType) => ({ mimeType })));
    const ordered = sortQuickNotes(typed, sortBy);
    // 置顶优先（纯本机偏好），同组内保持所选排序（filter 保序 ⇒ 无需二次比较）
    return [...ordered.filter((it) => pinned.has(it.id)), ...ordered.filter((it) => !pinned.has(it.id))];
  }, [baseItems, sortBy, pinned, tagFilter, typeFilter, timeFilter, onThisDay]);
  /** 空间内搜索（Q6 轻量字段；Q6b 追加正文命中并集；仍与其他筛选项 AND）。 */
  const listItems = useMemo(
    () => filterQuickNotesBySearch(visibleItems, searchQuery, bodyHitIds),
    [visibleItems, searchQuery, bodyHitIds],
  );
  /** Q4b：置顶组头计数——与过滤链同口径 + 轻量/正文命中（折叠时它们不在 listItems 里，但组头仍要如实显示条数）。 */
  const pinnedMatchedCount = useMemo(() => {
    const criteria = { timeFilter, tagFilter, typeFilter, onThisDay, searchQuery, bodyHitIds };
    return items.reduce((count, item) => count + (pinned.has(item.id) && matchesQuickNoteCriteria(item, criteria) ? 1 : 0), 0);
  }, [items, pinned, timeFilter, tagFilter, typeFilter, onThisDay, searchQuery, bodyHitIds]);

  return {
    sortBy, setSortBy, sortLabel, viewMode, setViewMode,
    tagFilter, setTagFilter, timeFilter, setTimeFilter, typeFilter, setTypeFilter,
    searchQuery, pinned, togglePin, onThisDay, setOnThisDay,
    tagIndex, tagOptions, visibleItems, listItems,
    pinnedMatchedCount, pinnedTotal, pinnedCollapseActive, baseTotalCount,
  };
}
