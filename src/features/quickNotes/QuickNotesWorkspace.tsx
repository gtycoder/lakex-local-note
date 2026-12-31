/**
 * 「小记」空间工作区：列表（虚拟滚动/筛选/排序/多选/回收站）+ 写作卡编排 + 标签选择/管理；
 * 经 QuickNotesWorkspaceHandle 暴露 confirmLeave/refresh/revealNote 给外壳。
 *
 * 边界（不做什么）：排序档位/比较器/本机持久化不在本文件（core/quickNoteSort 两端单一来源）；
 * 「保存并同步」快路径不在 UI 实现（core/s3v3/quickPush 单条推送，UI 只发触发）；
 * 小记冲突历史快照走 quick_note_history（QuickNoteHistoryPanel）；缺正文恢复仍走云端镜像/搜索索引缓存。
 * 单一来源指针：确认 = useConfirm、浮层 = Overlay(NativeDialog)、标签语义 = core/quickNoteTags、
 * 过滤 = core/quickNoteFilters|quickNoteTypeFilter。坑：列表投影不带正文 ⇒ refreshItems 在 setItems 前
 * 预热首屏正文（core/quickNoteDetailPrewarm，AGENTS §4 小记预览条目）；解析器 unsupported 块整条交内核只读兜底。
 */

import { forwardRef, lazy, Suspense, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState, type CSSProperties } from "react";
import { ArrowUpDown, Check, FilePlus, Feather, Filter, Image as ImageIcon, LayoutList, ListChecks, LoaderCircle, MoreHorizontal, Paperclip, Pin, Plus, RotateCcw, Search, StickyNote, Tag, Trash, X } from "lucide-react";
import { native } from "../../lib/native";
import { QuickNotesVirtualList } from "../../components/app/QuickNotesVirtualList";
import { SpaceTitle } from "../../components/app/SpaceHeader";
import { QuickNoteFilterBar } from "../../components/app/QuickNoteFilterBar";
import { formatListTime } from "../../core/dateFormat";
import { QUICK_NOTE_VERSION } from "../../core/quickNoteModel";
// 小记排序：**两端共用的单一来源**（档位/文案/比较器/本机持久化都在这里；261015 用户要求桌面与移动统一）
import { QUICK_NOTE_SORT_OPTIONS, quickNoteSortTime } from "../../core/quickNoteSort";
import type { NoteDocument, QuickNoteDocument, QuickNoteListSummary, TreeNode } from "../../lib/types";
import { getNativeErrorMessage } from "../../lib/nativeErrors";
import { QuickNoteTagPicker } from "./QuickNoteTagPicker";
import { QuickNoteTagFilterPicker } from "./QuickNoteTagFilterPicker";
import { QuickNoteBatchTagPicker, type QuickNoteBatchTagChanges } from "./QuickNoteBatchTagPicker";
import { QuickNoteFilterDialog, type QuickNoteFilterState } from "./QuickNoteFilterDialog";
import { quickNoteTimeFilterLabel } from "../../core/quickNoteFilters";
import { addQuickNoteTagId, removeQuickNoteTagId, type QuickNoteTagFilter } from "../../core/quickNoteTags";
import { QUICK_NOTE_TYPE_OPTIONS, type QuickNoteTypeFilter } from "../../core/quickNoteTypeFilter";
import { useAnchoredMenu } from "../../hooks/useAnchoredMenu";
import { useScrollFade } from "../../hooks/useScrollFade";
import { listSummaryOf, useQuickNoteList } from "./useQuickNoteList";
import { useQuickNoteFilters, type QuickNotesView } from "./useQuickNoteFilters";
import { useQuickNoteDraftSave } from "./useQuickNoteDraftSave";
import { useConfirm } from "../../hooks/useConfirm";
import { NativeDialog } from "../../components/ui/Overlay";
import { Tooltip } from "../../components/ui/Tooltip";
import { QuickNoteComposer } from "../../components/app/QuickNoteComposer";
import { QuickNoteCard } from "../../components/app/QuickNoteCard";
import { isImeConfirming } from "../../core/ime";
import { SplitHandle } from "../../components/ui/SplitHandle";
import {
  QUICK_NOTES_LIST_GAP, QUICK_NOTES_LIST_MIN_RIGHT, QUICK_NOTES_LIST_WIDTH_DEFAULT,
  QUICK_NOTES_LIST_WIDTH_MAX, QUICK_NOTES_LIST_WIDTH_MIN,
  clampQuickNotesListWidth, readQuickNotesListWidth, writeQuickNotesListWidth,
} from "./quickNotesListWidth";
import { draftOf, hasDraftContent } from "../../components/model/quickNoteDraft";
import { useQuickNoteSearch } from "./useQuickNoteSearch";
import { useQuickNoteBodySearch } from "./useQuickNoteBodySearch";
import { formatQuickNoteSavedAt } from "./quickNoteSaveFeedback";
import { QUICK_NOTE_PINNED_GROUP_KEY, pickRandomQuickNote, quickNoteTimelineGroup } from "./quickNoteDateGroups";
import { countQuickNoteChecklist, hasQuickNoteAttachment, quickNoteListLabel, splitQuickNoteMatch } from "./quickNoteListDisplay";
import { hasActiveQuickNoteFilters, type QuickNoteFilterChip, type QuickNoteFiltersSnapshot } from "./quickNoteFilterSummary";

/** 历史版本面板会带内核只读 viewer ⇒ 只在打开时加载（桌面内核 lazy 边界，禁止静态 import）。 */
const QuickNoteHistoryPanel = lazy(() => import("./QuickNoteHistoryPanel").then((m) => ({ default: m.QuickNoteHistoryPanel })));

export interface QuickNotesWorkspaceHandle {
  /** 返回 true 代表可以离开当前小记页面；false 代表用户选择继续编辑。 */
  confirmLeave(): Promise<boolean>;
  /** 同步完成后刷新小记列表。 */
  refresh(): Promise<void>;
  /** 全局搜索命中一条小记：只定位/高亮并滚到视口，不自动进编辑态。 */
  revealNote(id: string): Promise<void>;
  /** 261224：打开某篇小记的历史版本面板（同步冲突提示的「查看历史」入口）。 */
  openHistory(noteId: string): Promise<void>;
  /** 同步记录里恢复小记前：若正在编辑该篇，先把未保存输入 flush + 保存；false = 保存失败应中止。 */
  prepareForHistoryRestore(noteId: string): Promise<boolean>;
  /** 同步记录里恢复小记后，不经过历史面板也可刷新列表/编辑草稿。 */
  refreshAfterSyncConflictRestore(noteId: string): Promise<void>;
}

interface QuickNotesWorkspaceProps {
  notebooks: TreeNode[];
  /** 工作区级可见性（keep-alive：小记视图被隐藏时仍挂载，但**不建内核实例** —— 见 QuickNoteEditor.active）。 */
  visible?: boolean;
  onConverted(note: NoteDocument): void;
  onDirtyChange(dirty: boolean): void;
  /**
   * 云同步是否可用（判据 = core/cloudState 的 canTouchNetwork(cloudStateOf(...))，由 App 传入，单一来源）。
   * false ⇒「保存并同步」**置灰**并给说明（用户 261013 定稿）；「保存」不受影响（本地是真相）。
   */
  cloudReady?: boolean;
  /** 桌面文档编辑器的同一份偏好：字号 / 固定工具条 / 浮动工具栏（让列表编辑与小记编辑同套 Lake 体验）。 */
  editorPrefs?: { fontSize?: number; showToolbar?: boolean; floatingToolbar?: boolean };
  /** 无结果空态的「用全局搜索（⌘K）」出口（App 注入 = sidebarOpenSearch；缺省则只给清除筛选）。 */
  onOpenGlobalSearch?: () => void;
}


/**
 * 列表投影 → 卡片可渲染的文档占位（正文/资源尚未按需读回时）。
 * body 为空 ⇒ QuickNotePreview 回落到 previewText（纯文本），详情到达后原地换成富预览。
 *
 * 261112：**首屏**这层占位不再被看到 —— 列表面板在 setItems 前预热一屏正文（见 refreshItems 与
 * `core/quickNoteDetailPrewarm`），否则首帧是纯文本、下一帧才换富预览（用户报「小记第一打开闪屏」）。
 * 本占位只剩两个用途：滚动进入视口的新卡片、以及预热/读取失败时的降级（纯文本总比空白好）。
 */
const placeholderDocument = (item: QuickNoteListSummary): QuickNoteDocument => ({
  ...item,
  content: { version: QUICK_NOTE_VERSION, text: item.previewText, body: "", images: [], tagIds: item.tagIds, tags: item.tags },
});
/** 列表版式的时间戳（对齐云端）：今天 = 「今天 HH:MM」，其余 = 「MM-DD」。 */
function indexStamp(iso: string): string {
  return formatListTime(new Date(iso), new Date());
}

export const QuickNotesWorkspace = forwardRef<QuickNotesWorkspaceHandle, QuickNotesWorkspaceProps>(function QuickNotesWorkspace(props, ref) {
  const { notebooks: notebookNodes, visible = true, onConverted, onDirtyChange, cloudReady = true, editorPrefs, onOpenGlobalSearch } = props;
  const [error, setError] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<QuickNoteListSummary | null>(null);
  /** 待转成正式笔记的小记（多选时是一批） */
  const [convertItems, setConvertItems] = useState<QuickNoteListSummary[] | null>(null);
  /** 多选模式与已选集合（仅本机交互状态，不进 S3） */
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<ReadonlySet<string>>(() => new Set());
  /** 空间内搜索（Q6）：输入 / 防抖 / Enter 提交 / Esc 清除都在这个 hook 里；过滤链仍在 useQuickNoteFilters。 */
  const search = useQuickNoteSearch();
  const { searchOpen, searchInput, searchQuery } = search;
  /** Q6b：空间内正文搜索（复用 quick_notes_fts；整条查询按短语匹配，不拆词 AND）。 */
  const bodySearch = useQuickNoteBodySearch(searchQuery);
  const bodyHitIds = useMemo(() => (bodySearch.hits.size > 0 ? new Set(bodySearch.hits.keys()) : null), [bodySearch.hits]);
  /** Q4b：置顶组折叠（默认展开；会话内本地状态，不写 localStorage / 库 / S3）。 */
  const [pinnedCollapsed, setPinnedCollapsed] = useState(false);

  // 五个菜单（排序 / 类型筛选 / 标签筛选 / ⋯ / 行内⋯）统一走锚定菜单原语（DT-12）：open 状态、锚点按钮、
  // aria-haspopup/expanded 与「已开则收」都在 hook 里；定位仍是测量式（内部 usePopoverPosition，DT-03），
  // gap/margin 保持原 clampPopoverPosition 口径的 6（几何不变）。
  const sortMenu = useAnchoredMenu({ gap: 6, margin: 6 });
  const filterMenu = useAnchoredMenu({ gap: 6, margin: 6 });
  const moreMenu = useAnchoredMenu({ gap: 6, margin: 6 });
  /** 行内⋯菜单：同一个菜单服务多行，id 由 hook 记账（对齐云端图2）。 */
  const rowMenu = useAnchoredMenu({ gap: 6, margin: 6 });
  const [tagPickerFor, setTagPickerFor] = useState<{ noteId: string; anchor: HTMLElement } | null>(null);
  const [tagPickerBusy, setTagPickerBusy] = useState(false);
  /** Q7：可搜索单选标签选择器（「更多标签…」打开）。 */
  const [tagFilterAnchor, setTagFilterAnchor] = useState<HTMLElement | null>(null);
  /** Q2：多选批量加/移标签（批量条「标签」按钮打开）。 */
  const [batchTagAnchor, setBatchTagAnchor] = useState<HTMLElement | null>(null);
  const [batchTagBusy, setBatchTagBusy] = useState(false);
  /** Q5：写作卡保存成功后的行内轻提示（「已保存 HH:MM」）；不弹 toast。 */
  const [savedAt, setSavedAt] = useState<string | null>(null);

  const [filterDialogOpen, setFilterDialogOpen] = useState(false);
  /** 261224：当前打开历史版本面板的小记（null = 关）。 */
  const [historyNoteId, setHistoryNoteId] = useState<string | null>(null);
  /** 确认浮层（DT-02）：替代 window.confirm（放弃未保存小记 / 批量删除）；渲染在面板末尾。 */
  const { confirm, confirmElement } = useConfirm();
  /** 轻提示（标签暂固定全部等）。 */
  const [viewHint, setViewHint] = useState<string | null>(null);
  const deleteTimer = useRef<number | null>(null);
  /** 列表视图的左列索引（261017 B：滚动边缘渐隐） */
  const indexListRef = useRef<HTMLDivElement | null>(null);
  /** 列表视图左右分栏（261218）：容器 ref + 设备本地左栏宽度（null = 没拖过，走 CSS 默认）。 */
  const listSplitRef = useRef<HTMLDivElement | null>(null);
  const [listWidth, setListWidth] = useState<number | null>(() => readQuickNotesListWidth());
  const [listResizing, setListResizing] = useState(false);
  // 撤销窗口内「尚未落盘删除」的小记 id：外部刷新（如同步完成）不得让它重新出现。
  const pendingDeleteIdRef = useRef<string | null>(null);

  /** 全局搜索跳转：等目标卡片渲染后滚到视口（工作区从隐藏变为可见时再试）。 */
  const [revealNoteId, setRevealNoteId] = useState<string | null>(null);

  /**
   * 列表域（261112 R1 Q19-5）：投影/详情缓存/首屏预热/标签目录见 useQuickNoteList；
   * 预判据单一来源仍是 core/quickNoteDetailPrewarm（hook 只调用）。
   */
  const list = useQuickNoteList({ visible, setError, pendingDeleteIdRef });
  const { items, setItems, loading, tagDirectory, refreshItems, refreshTags, createTag, ensureDetail, cacheDetail } = list;

  /**
   * 筛选 / 版式 / 展示偏好（261112 R1 Q19-5）：过滤链与持久化见 useQuickNoteFilters。
   * 排序档位/比较器仍只来自 core/quickNoteSort；版式/置顶仍只存本机。
   */
  const filters = useQuickNoteFilters({ items, tagDirectory, searchQuery, bodyHitIds, pinnedCollapsed });
  const {
    sortBy, setSortBy, sortLabel, viewMode, setViewMode,
    tagFilter, setTagFilter, timeFilter, setTimeFilter, typeFilter, setTypeFilter,
    pinned, togglePin, onThisDay, setOnThisDay,
    tagIndex, tagOptions, listItems,
    pinnedMatchedCount, pinnedCollapseActive, baseTotalCount,
  } = filters;
  useScrollFade(indexListRef, viewMode);

  // 列表分栏：容器变窄时把存量宽度重新夹回合法区间 —— 拖出来的宽度不能把右侧编辑器挤没。
  useEffect(() => {
    const el = viewMode === "list" ? listSplitRef.current : null;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => {
      const total = el.getBoundingClientRect().width;
      setListWidth((prev) => (prev == null ? prev : clampQuickNotesListWidth(prev, total)));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [viewMode]);

  /** 列表分栏松手/键盘落定：夹取后落盘；null = 双击复位（删键 → CSS 默认）。 */
  function commitListWidth(next: number | null) {
    const total = listSplitRef.current?.getBoundingClientRect().width ?? 0;
    const clamped = next == null ? null : clampQuickNotesListWidth(next, total);
    setListWidth(clamped);
    writeQuickNotesListWidth(clamped);
  }

  /**
   * 草稿与保存域（261112 R1 Q19-5）：保存管线 / 上传等待 / 编辑器句柄 / 弃稿见 useQuickNoteDraftSave。
   * 单一来源不变：媒体 pending 判据、QUICK_NOTE_FULL_SYNC_TEXT 的 4 个理由、列表视图留编辑器的收尾
   * 都是原样搬入（本批不改行为）。
   */
  const draft = useQuickNoteDraftSave({ list, viewMode, tagDirectory, confirm, setError, setViewHint });
  const {
    createDraft, setCreateDraft, editingId, setEditingId, editingDraft, setEditingDraft,
    saving, setSaving, syncing, dirty,
    saveDraft, saveDraftAndSync, saveBeforeSwitch, cancelDraft, startEditing, startNewDraft, flushEditorMirrors,
    togglePreviewTask, copyNoteText, handleEditorReady, quickNoteUploader,
  } = draft;
  const activeIsEditing = editingDraft !== null;

  // ── Q1：选区只对「当前可见集」生效 ─────────────────────────────────────────
  // 展示结果 = listItems（已含时间/标签/类型/那年今日与搜索）；选中集始终按它收窄：
  // 全选 / 批量转换 / 批量删除 / 批量标签都只看 selectedVisible，不会碰隐藏项。
  const selectedVisible = useMemo(() => listItems.filter((item) => selected.has(item.id)), [listItems, selected]);
  const allVisibleSelected = listItems.length > 0 && selectedVisible.length === listItems.length;
  /** 筛选摘要栏（Q3+Q7）：快筛标签与 chips 都从同一份生效状态派生。 */
  const filterSnapshot = useMemo<QuickNoteFiltersSnapshot>(() => ({
    searchQuery, timeFilter, typeFilter, tagFilter, onThisDay,
  }), [searchQuery, timeFilter, typeFilter, tagFilter, onThisDay]);
  /** Q8：时间线分组（置顶单独成组；其余按当前排序口径的时间字段分今天/昨天/本周/更早）。 */
  const timelineGroupOf = useCallback((item: QuickNoteListSummary) => quickNoteTimelineGroup(item, sortBy, pinned), [sortBy, pinned]);
  const savedHint = savedAt ? `已保存 ${savedAt}` : null;
  /** Q4b：置顶组头（只卡片视图传；折叠时组头仍在但置顶条目不在 items/listItems；展开时与 Q8 现状一致）。 */
  const togglePinnedCollapsedRef = useRef<() => void>(() => undefined);
  const leadingPinnedGroup = useMemo(() => (pinnedMatchedCount > 0 ? {
    key: QUICK_NOTE_PINNED_GROUP_KEY, label: "置顶", count: pinnedMatchedCount, collapsed: pinnedCollapsed,
    onToggle: () => togglePinnedCollapsedRef.current(),
  } : null), [pinnedMatchedCount, pinnedCollapsed]);

  // 卸载时清掉撤销窗口的删除计时器（列表版本号由 list hook 自己失效）。
  useEffect(() => () => {
    if (deleteTimer.current !== null) window.clearTimeout(deleteTimer.current);
  }, []);

  useEffect(() => { onDirtyChange(dirty); }, [dirty, onDirtyChange]);

  useEffect(() => {
    if (!viewHint) return;
    const timer = window.setTimeout(() => setViewHint(null), 2600);
    return () => window.clearTimeout(timer);
  }, [viewHint]);

  useEffect(() => { pendingDeleteIdRef.current = pendingDelete?.id ?? null; }, [pendingDelete]);

  // Q1：搜索 / 时间 / 类型 / 标签 / 那年今日任一条件变化（listItems 变化）⇒ 选区收敛到可见集；
  // 收敛后一条不剩时退出多选态，避免留下「已选 0 条」的空批量条（手动取消勾选不会触发这里）。
  useEffect(() => {
    setSelected((current) => {
      if (current.size === 0) return current;
      const visible = new Set(listItems.map((item) => item.id));
      let changed = false;
      const next = new Set<string>();
      for (const id of current) { if (visible.has(id)) next.add(id); else changed = true; }
      return changed ? next : current;
    });
  }, [listItems]);
  useEffect(() => {
    if (selecting && selected.size > 0 && selectedVisible.length === 0) { setSelecting(false); setSelected(new Set()); }
  }, [selecting, selected, selectedVisible]);
  // 批量标签选择器打开期间可见选区清空（取消选择 / 标签筛选把行收走）⇒ 关掉选择器并清锚点，避免下次选择时自己弹回来。
  useEffect(() => {
    if (batchTagAnchor && selectedVisible.length === 0) setBatchTagAnchor(null);
  }, [batchTagAnchor, selectedVisible.length]);

  // Q5：行内「已保存 HH:MM」轻提示自动淡出（不弹 toast）。
  useEffect(() => {
    if (!savedAt) return;
    const timer = window.setTimeout(() => setSavedAt(null), 6000);
    return () => window.clearTimeout(timer);
  }, [savedAt]);

  /** 全局搜索命中：只**定位并高亮**，不自动进编辑态（用户 261021 点单）。 */
  async function revealNote(id: string): Promise<void> {
    const target = items.find((item) => item.id === id) ?? (await refreshItems()).find((item) => item.id === id);
    if (!target) {
      setError("这条小记已不存在（可能已被删除或转换）");
      return;
    }
    setTagFilter({ kind: "all" });
    setTypeFilter("all");
    setTimeFilter({ kind: "any" });
    setOnThisDay(false);
    search.close();
    // Q4b：折叠的置顶组里若要定位的那条被藏起来，先展开置顶组（与「先清筛选再定位」同一口径）。
    if (pinned.has(id)) setPinnedCollapsed(false);
    setRevealNoteId(id);
  }

  /** Q4b：折叠/展开置顶组。折叠会藏起正在编辑的置顶小记 ⇒ 先过保存闸并收起编辑态；其它情况只切本地状态。 */
  async function togglePinnedCollapsed(): Promise<void> {
    const next = !pinnedCollapsed;
    if (next && editingDraft && editingId && pinned.has(editingId)) {
      if (!(await saveBeforeSwitch())) return; // 保存失败＝留在编辑里（不折叠，正文不丢）
      setEditingId(null);
      setEditingDraft(null);
    }
    setPinnedCollapsed(next);
  }
  togglePinnedCollapsedRef.current = () => { void togglePinnedCollapsed(); };

  /** 261224 审查修复：编辑中直接开历史/恢复时，先把实时正文回写镜像并保存到磁盘，
   *  否则「恢复前先留档当前版本」存档的是旧磁盘版；确认恢复还会丢掉编辑器里未保存的输入。 */
  async function prepareForHistoryRestore(noteId: string): Promise<boolean> {
    if (editingId !== noteId) return true;
    flushEditorMirrors();
    return saveBeforeSwitch(); // 保存失败＝留在编辑里（错误已由草稿域给出）
  }

  async function openHistoryFor(noteId: string): Promise<void> {
    if (!(await prepareForHistoryRestore(noteId))) return;
    setHistoryNoteId(noteId);
  }

  /** 冲突记录/历史面板恢复后：让列表、详情缓存与（若正在编辑）编辑草稿都拿到恢复后的内容。 */
  async function reloadQuickNoteAfterRestore(id: string): Promise<void> {
    await refreshItems();
    const fresh = await list.ensureDetail(id);
    if (fresh && editingId === id) setEditingDraft(draftOf(fresh));
  }

  useImperativeHandle(ref, () => ({
    async refresh() {
      await Promise.all([refreshItems(), refreshTags()]);
    },
    async revealNote(id: string) {
      await revealNote(id);
    },
    async openHistory(noteId: string) {
      await openHistoryFor(noteId);
    },
    async prepareForHistoryRestore(noteId: string) {
      return prepareForHistoryRestore(noteId);
    },
    async refreshAfterSyncConflictRestore(id: string) {
      await reloadQuickNoteAfterRestore(id);
    },
    async confirmLeave() {
      // 离开小记页同样"默认保存"（用户 260919）：空草稿/没改动它自己会放行（不写库）；保存失败则留在原地。
      // 261124 起不再用 dirty 预判：dirty 只看文本镜像，正文级改动（只改格式）会被漏掉 ⇒ 一律过闸。
      // 块状视图可以同时有「新建草稿 + 行内编辑草稿」：两份都要保存，否则没保存的那份 dirty 会永远清不掉（退出卡死）。
      for (const draft of [editingDraft, createDraft]) {
        if (!draft || !hasDraftContent(draft)) continue;
        if (!(await saveDraft(draft)).ok) return false;
      }
      return true;
    },
  }));

  const notebooks = useMemo(() => notebookNodes
    .filter((node) => node.nodeType === "notebook")
    .sort((a, b) => a.sortOrder - b.sortOrder), [notebookNodes]);

  async function switchView(next: QuickNotesView) {
    if (next !== viewMode) {
      // 版式切换 = **先自动保存再切**（261124 用户点单；同日隔离实例实测的两条红线）：
      // ① flush：把还活着的编辑器实时正文回写镜像 —— 切换会把 composer 换位置重挂，重挂种子 =
      //    draft.body 初值，不回写就把用户正打的字喂给旧正文（实测：切回来内容消失、再点保存把
      //    磁盘内容覆盖成旧版，A、B 双双丢失）；保存失败 / 另一份 create 草稿也靠这层镜像兜住。
      // ② saveBeforeSwitch：空草稿放行、无改动不写库、有改动自动保存；失败不拦切换（留在编辑里
      //    可重试，正文在镜像里丢不了）。
      flushEditorMirrors();
      const ok = await saveBeforeSwitch();
      if (ok) { setEditingId(null); setEditingDraft(null); } // 保存成功（或无需保存）⇒ 收起编辑，落在已保存状态
    }
    setViewMode(next);
    // 版式切换时收起所有浮层（页头筛选/排序/标签选择器/批量标签）
    filterMenu.close();
    sortMenu.close();
    moreMenu.close();
    setTagFilterAnchor(null);
    setBatchTagAnchor(null);
    search.close();
  }

  function scheduleDelete(item: QuickNoteListSummary) {
    // 当前 Undo 窗口只承载一条小记；先阻止第二次删除，避免清掉首条计时器后
    // 让卡片从 UI 消失、却没有真正落盘删除或可撤销入口。
    if (pendingDelete) return;
    if (editingId === item.id) { setEditingId(null); setEditingDraft(null); }
    setPendingDelete(item);
    list.invalidateListVersion();
    setItems((current) => current.filter((candidate) => candidate.id !== item.id));
    if (deleteTimer.current !== null) window.clearTimeout(deleteTimer.current);
    deleteTimer.current = window.setTimeout(() => {
      deleteTimer.current = null;
      void native.deleteQuickNote(item.id).catch((reason) => {
        setError(`删除小记失败：${getNativeErrorMessage(reason)}`);
        setItems((current) => [item, ...current].sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
      }).finally(() => setPendingDelete(null));
    }, 5000);
  }

  function undoDelete() {
    if (!pendingDelete) return;
    if (deleteTimer.current !== null) window.clearTimeout(deleteTimer.current);
    deleteTimer.current = null;
    list.invalidateListVersion();
    setItems((current) => [pendingDelete, ...current].sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
    setPendingDelete(null);
  }

  /** 转成正式笔记：单选/多选共用同一条路径（逐个转换，全部进同一个笔记本）。 */
  async function convert(notebookId: string) {
    const targets = convertItems;
    if (!targets || targets.length === 0) return;
    setSaving(true); setError(null);
    try {
      for (const item of targets) onConverted(await native.convertQuickNote(item.id, notebookId));
      const ids = new Set(targets.map((item) => item.id));
      list.invalidateListVersion();
      setItems((current) => current.filter((item) => !ids.has(item.id)));
      setConvertItems(null);
      setSelected(new Set()); setSelecting(false);
    } catch (reason) { setError(`转换为正式笔记失败：${getNativeErrorMessage(reason)}`); }
    finally { setSaving(false); }
  }

  function toggleSelected(id: string) {
    setSelecting(true);   // 卡片左侧的勾选框随时可用：点它就进多选（无需单独的"多选"按钮）
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }

  function exitSelecting() { setSelecting(false); setSelected(new Set()); }

  /** Q1：全选 / 取消全选 = 当前展示结果（listItems），绝不含被筛选/搜索隐藏的项。 */
  function toggleSelectAllVisible() {
    setSelecting(true);
    setSelected(allVisibleSelected ? new Set() : new Set(listItems.map((item) => item.id)));
  }

  /** 批量删除：破坏性且不可恢复（小记不备份），先确认；不进撤销窗口（多选场景语义就是"确定删"）。 */
  async function deleteSelected() {
    // Q1：只对「收敛到当前展示结果」的选区生效（selectedVisible 已按 listItems 交过集），隐藏项不会被误删。
    const targets = selectedVisible;
    const ids = targets.map((item) => item.id);
    if (ids.length === 0) return;
    if (!(await confirm({
      title: `删除选中的 ${ids.length} 条小记？`,
      body: "小记不备份，删除后无法恢复。",
      confirmText: "删除",
      danger: true,
    }))) return;
    setSaving(true); setError(null);
    try {
      for (const id of ids) await native.deleteQuickNote(id);
      const removed = new Set(ids);
      list.invalidateListVersion();
      setItems((current) => current.filter((item) => !removed.has(item.id)));
      exitSelecting();
    } catch (reason) {
      setError(`批量删除失败：${getNativeErrorMessage(reason)}`);
      await refreshItems();
    } finally { setSaving(false); }
  }


  const clearReveal = useCallback(() => setRevealNoteId(null), []);
  /**
   * 「新建小记」保持态（261124 用户报「点新建没反应」）：列表页有「默认选中第一条」（260919），
   * 点新建 = 清空编辑态 ⇒ 该 effect 立刻把同一条（或第一条）又打开 ⇒ 视觉零变化。
   * 修法 = 显式切到新建草稿后置位、挡住默认选中；离开列表视图/空间时撤销（回来仍恢复 260919 行为）。
   * 保存没过被中止时不置位（用户还在编辑里，先处理保存）—— 由 startNewDraft 的返回值区分。
   */
  const autoSelectHoldRef = useRef(false);
  /** Q1：搜索框刚打开、尚无查询时，默认选中 effect 先不抢着打开旧的第一条（避免搜索期间被旧条目占住）。 */
  const autoOpenAfterSearchRef = useRef(false);
  const handleNewNote = async () => {
    const switched = await startNewDraft();
    // 本来就在新建草稿（没有可切的）同样算明确的「我要新建」：默认选中不得把它抢回去。
    if (switched || !editingDraft) autoSelectHoldRef.current = true;
  };
  /**
   * 列表页默认选中第一条（用户 260919）：进列表视图 / 首次加载时，若没有正在编辑的小记，
   * 自动打开第一条（没有小记时保持空态）。这样进来就是"左边列表 + 右边内容"，不会是一张空白编辑器。
   */
  useEffect(() => {
    // 离开列表视图/空间 ⇒ 撤销「保持新建」（下次进入恢复默认选中）。
    if (!visible || viewMode !== "list") { autoSelectHoldRef.current = false; return; }
    // 隐藏时不预选（keep-alive 视图里建草稿没有意义，还要避免在不可见状态下触发"切换前保存"）
    if (loading || activeIsEditing) return;
    if (autoSelectHoldRef.current) return;
    // Q1：刚点开搜索框、还没输入查询时不抢着把第一条重新打开（否则搜索期间又被旧条目占住，
    // 搜索后默认打开就永远绕过搜索）。有查询或关闭搜索后，按当前展示结果 listItems 选第一条。
    if (searchOpen && !searchQuery.trim() && autoOpenAfterSearchRef.current) return;
    if (!searchOpen || searchQuery.trim()) autoOpenAfterSearchRef.current = false;
    // Q1：默认打开第一条尊重搜索/筛选（用当前展示结果 listItems，不再绕过搜索）。
    const first = listItems[0];
    if (!first) return;
    void startEditing(first);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, viewMode, loading, activeIsEditing, listItems[0]?.id, searchOpen, searchQuery]);

  /** 类型筛选：与标签筛选同一套「切筛选前先收住正在编辑的小记」口径，避免筛掉卡片时丢未保存正文。 */
  async function changeTypeFilter(next: QuickNoteTypeFilter): Promise<void> {
    if (editingDraft) {
      if (!(await saveBeforeSwitch())) return; // 一律过保存闸：空/无改动不写库，有改动自动保存（261124 用户点单）
      setEditingId(null);
      setEditingDraft(null);
    }
    // 语雀语义：类型筛选与标签筛选不叠加 —— 任何类型切换都清空标签筛选（摘要栏随之只显示类型条件）。
    setTagFilter({ kind: "all" });
    setTypeFilter(next);
  }

  /** 打开列表搜索：先按同一口径收住正在编辑的小记，避免搜索把未保存卡片筛掉。 */
  async function openSearch(): Promise<void> {
    if (editingDraft) {
      if (!(await saveBeforeSwitch())) return; // 一律过保存闸：空/无改动不写库，有改动自动保存（261124 用户点单）
      setEditingId(null);
      setEditingDraft(null);
    }
    // 刚点开搜索框不算「该默认打开第一条」；等有查询或关闭搜索后再按 listItems 打开（见默认选中 effect）。
    autoOpenAfterSearchRef.current = true;
    search.open();
  }

  function closeSearch(): void {
    search.close();
  }

  function toggleSearch(): void {
    if (searchOpen) closeSearch();
    else void openSearch();
  }

  /** 行内 ⋯ 菜单当前指向的那条（id 记账在 useAnchoredMenu 里）。 */
  const rowMenuItem = rowMenu.id ? items.find((item) => item.id === rowMenu.id) ?? null : null;

  /** 切标签筛选前先收住正在编辑的小记：筛掉的卡片会卸载，不能把未保存正文一起带走。 */
  async function changeTagFilter(next: QuickNoteTagFilter): Promise<void> {
    if (editingDraft) {
      if (!(await saveBeforeSwitch())) return; // 一律过保存闸：空/无改动不写库，有改动自动保存（261124 用户点单）
      setEditingId(null);
      setEditingDraft(null);
    }
    // 类型筛选与标签筛选互斥（261021 规格）：类型筛选生效时标签条隐藏，但卡片上的标签仍可点，
    // 若只改标签筛选就会形成用户看不见的 AND ⇒ 点标签时一并清掉类型筛选。
    if (typeFilter !== "all") setTypeFilter("all");
    setTagFilter(next);
  }

  /** 高级筛选一次应用（时间 / 类型 / 标签包含排除）；与其它筛选切换同一套"先收住编辑态"口径。 */
  async function applyFilterState(next: QuickNoteFilterState): Promise<void> {
    if (editingDraft) {
      if (!(await saveBeforeSwitch())) return; // 一律过保存闸：空/无改动不写库，有改动自动保存（261124 用户点单）
      setEditingId(null);
      setEditingDraft(null);
    }
    setTimeFilter(next.time);
    setTypeFilter(next.type);
    // 类型与标签筛选互斥（同 changeTypeFilter）：选了图片/附件就不叠加标签条件，避免隐藏 AND。
    setTagFilter(next.type !== "all" ? { kind: "all" } : next.tagFilter);
    setFilterDialogOpen(false);
  }

  async function applyNoteTags(noteId: string, tagIds: string[]): Promise<void> {
    const item = items.find((candidate) => candidate.id === noteId);
    if (!item) return;
    try {
      // 只改关联，不重写正文。
      const saved = await native.setQuickNoteTags(noteId, tagIds);
      list.invalidateListVersion();
      cacheDetail(saved);
      setItems((current) => current.map((candidate) => (candidate.id === noteId ? listSummaryOf(saved) : candidate)));
    } catch (reason) {
      setError(`更新标签失败：${getNativeErrorMessage(reason)}`);
    }
  }

  /** Q3：单删一个摘要 chip（只摘掉那一个条件，不做保存闸——放宽可见范围不会藏掉编辑中的卡片）。 */
  function removeFilterChip(chip: QuickNoteFilterChip): void {
    switch (chip.kind) {
      case "search": closeSearch(); break;
      case "time": setTimeFilter({ kind: "any" }); break;
      case "type": setTypeFilter("all"); break;
      case "untagged": setTagFilter({ kind: "all" }); break;
      case "onThisDay": setOnThisDay(false); break;
      case "tagInclude":
        setTagFilter((current) => {
          if (current.kind !== "selection") return current;
          const include = current.include.filter((id) => id !== chip.tagId);
          const exclude = [...current.exclude];
          return include.length === 0 && exclude.length === 0 ? { kind: "all" } : { kind: "selection", include, exclude };
        });
        break;
      case "tagExclude":
        setTagFilter((current) => {
          if (current.kind !== "selection") return current;
          const include = [...current.include];
          const exclude = current.exclude.filter((id) => id !== chip.tagId);
          return include.length === 0 && exclude.length === 0 ? { kind: "all" } : { kind: "selection", include, exclude };
        });
        break;
    }
  }

  /** Q3：清除全部筛选（摘要栏「清除全部」与空结果按钮共用）。 */
  function clearAllFilters(): void {
    closeSearch();
    setTimeFilter({ kind: "any" });
    setTypeFilter("all");
    setTagFilter({ kind: "all" });
    setOnThisDay(false);
  }

  /** Q10「那年今日」：会藏起当前编辑的卡片 ⇒ 与其它筛选同一套先收住编辑态口径。 */
  async function toggleOnThisDay(): Promise<void> {
    if (editingDraft) {
      if (!(await saveBeforeSwitch())) return; // 一律过保存闸：空/无改动不写库，有改动自动保存（261124 用户点单）
      setEditingId(null);
      setEditingDraft(null);
    }
    setOnThisDay((current) => !current);
  }

  /** Q10「随机回顾」：从当前展示结果随机定位一条（卡片视图高亮滚动；列表视图打开该条）。 */
  async function randomReview(): Promise<void> {
    const target = pickRandomQuickNote(listItems);
    if (!target) { setViewHint("当前列表里没有可回顾的小记"); return; }
    if (viewMode === "list") { await startEditing(target); return; }
    setRevealNoteId(target.id);
  }

  /** Q2：批量加/移标签——只改关系、不重写正文；逐条串行 setQuickNoteTags，部分失败按条汇总。 */
  async function applyBatchTags(changes: QuickNoteBatchTagChanges): Promise<void> {
    const targets = selectedVisible;
    if (targets.length === 0) { setBatchTagAnchor(null); return; }
    setBatchTagBusy(true); setError(null);
    const updated: string[] = [];
    const failures: Array<{ label: string; reason: string }> = [];
    try {
      for (const item of targets) {
        let next: string[];
        try {
          next = [...item.tagIds];
          for (const tagId of changes.remove) next = removeQuickNoteTagId(next, tagId);
          for (const tagId of changes.add) next = addQuickNoteTagId(next, tagId);
        } catch (reason) {
          failures.push({ label: quickNoteListLabel(item.previewText), reason: getNativeErrorMessage(reason) });
          continue;
        }
        if (next.length === item.tagIds.length && next.every((id) => item.tagIds.includes(id))) continue;
        try {
          const saved = await native.setQuickNoteTags(item.id, next);
          list.invalidateListVersion();
          cacheDetail(saved);
          setItems((current) => current.map((candidate) => (candidate.id === item.id ? listSummaryOf(saved) : candidate)));
          updated.push(item.id);
        } catch (reason) {
          failures.push({ label: quickNoteListLabel(item.previewText), reason: getNativeErrorMessage(reason) });
        }
      }
    } finally {
      setBatchTagBusy(false);
      setBatchTagAnchor(null);
    }
    if (failures.length > 0) {
      setError(`批量标签更新：成功 ${updated.length} 条，失败 ${failures.length} 条（${failures.map((failure) => `${failure.label}：${failure.reason}`).join("；")}）`);
    } else if (updated.length > 0) {
      setViewHint(`已更新 ${updated.length} 条小记的标签`);
    }
  }

  /** Q5：写作卡保存——成功后给行内「已保存 HH:MM」（焦点由草稿域在重挂就绪后归还，不弹 toast）。 */
  async function handleSaveCreate(): Promise<void> {
    setSavedAt(null);
    const result = await saveDraft(createDraft);
    if (result.ok) setSavedAt(formatQuickNoteSavedAt(new Date()));
  }

  async function handleSaveCreateAndSync(): Promise<void> {
    setSavedAt(null);
    const result = await saveDraftAndSync(createDraft);
    if (result.ok) setSavedAt(formatQuickNoteSavedAt(new Date()));
  }

  /** 列表搜索输入（列表视图的索引头、卡片视图的右栏上方共用）。 */
  function renderSearchInput() {
    return (
      <div className="quick-notes-index-search ln-input ln-input--search">
        <Search size={14} className="ln-input__icon" />
        <input
          className="ln-input__field"
          autoFocus value={searchInput} placeholder="搜索小记" aria-label="搜索小记"
          onChange={(event) => search.setSearchInput(event.target.value)}
          onCompositionStart={() => search.onCompositionStart()}
          onCompositionEnd={() => search.onCompositionEnd()}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !isImeConfirming(event)) { event.preventDefault(); search.commit(); }
            if (event.key === "Escape") { event.preventDefault(); closeSearch(); }
          }}
        />
        {searchInput && <button type="button" className="ln-iconbtn ln-iconbtn--compact quick-notes-index-search__clear" aria-label="清空搜索" onClick={() => search.clear()}><X size={13} /></button>}
      </div>
    );
  }

  /** 筛选摘要栏（Q3+Q7 合成同一条工具行）：快筛 / 摘要 chips + 清除全部 + 结果计数，两套版式共用。 */
  function renderFilterBar() {
    // Q4b：折叠置顶组且全部小记都是置顶时，可见全集为空 ⇒ 不显示快筛/计数，只留置顶组头 + 空态提示。
    if (items.length === 0 || baseTotalCount === 0) return null;
    return (
      <QuickNoteFilterBar
        state={filterSnapshot}
        tags={tagIndex.tags}
        tagOptions={tagOptions}
        untaggedCount={tagIndex.untaggedCount}
        totalCount={baseTotalCount}
        visibleCount={listItems.length}
        onSelectTag={(next) => { void changeTagFilter(next); }}
        onRemoveChip={removeFilterChip}
        onClearAll={clearAllFilters}
        onMoreTags={setTagFilterAnchor}
      />
    );
  }

  /** Q6b 搜索状态条：正文搜索中 / 失败降级 / 关键词过长（不误报无结果、失败可重试）。 */
  const searchStatusNote = searchQuery.trim() ? (
    bodySearch.pending ? (
      <div className="quick-notes-search-status" role="status"><LoaderCircle className="spin" size={12} aria-hidden="true" /><span>正在搜索正文…</span></div>
    ) : bodySearch.status === "error" ? (
      <div className="quick-notes-search-status quick-notes-search-status--error" role="status">
        <span>正文搜索失败，已降级为标题/标签搜索{bodySearch.error ? `：${bodySearch.error}` : ""}</span>
        <button type="button" className="ln-btn ln-btn--link ln-btn--compact" onClick={() => bodySearch.retry()}>重试</button>
      </div>
    ) : bodySearch.status === "skipped" ? (
      <div className="quick-notes-search-status" role="status"><span>关键词过长，已仅按标题/标签搜索</span></div>
    ) : null
  ) : null;

  /** Q3/Q6 空结果：具体原因 + 清除筛选/搜索 +（搜索时）全局搜索入口；空库空态另有文案。 */
  const anyFilterActive = hasActiveQuickNoteFilters(filterSnapshot);
  const onlySearchActive = searchQuery.trim().length > 0 && timeFilter.kind === "any" && typeFilter === "all" && tagFilter.kind === "all" && !onThisDay;
  /** Q6b：正文搜索进行中且当前无轻量命中 ⇒ 显示搜索中，不得误报「无结果」。 */
  const emptyLoading = bodySearch.pending ? (
    <div className="ln-empty"><LoaderCircle className="spin" size={18} /><span>正在搜索正文…</span></div>
  ) : null;
  /** Q4b：折叠置顶组把匹配项藏起来时给展开入口（不误报「无结果」）。 */
  const emptyCollapsed = pinnedCollapseActive && pinnedMatchedCount > 0 && listItems.length === 0 ? (
    <div className="ln-empty ln-empty--idle">
      <Pin size={28} />
      <strong>{anyFilterActive ? "匹配的小记都在置顶分组里" : "置顶小记已折叠"}</strong>
      <span>{anyFilterActive ? `置顶分组里有 ${pinnedMatchedCount} 条匹配，展开即可查看。` : `展开置顶分组查看（${pinnedMatchedCount} 条）。`}</span>
      <div className="quick-notes-empty-actions">
        <button type="button" className="ln-btn ln-btn--secondary ln-btn--compact" onClick={() => void togglePinnedCollapsed()}>展开置顶</button>
        {anyFilterActive && <button type="button" className="ln-btn ln-btn--ghost ln-btn--compact" onClick={clearAllFilters}>清除筛选</button>}
      </div>
    </div>
  ) : null;
  const emptyFiltered = items.length > 0 && listItems.length === 0 ? (
    <div className="ln-empty ln-empty--idle">
      <Filter size={28} />
      <strong>未能找到相关小记</strong>
      <span>{searchQuery.trim() ? "换个关键词再试。" : "切换筛选条件后再试。"}</span>
      <div className="quick-notes-empty-actions">
        <button type="button" className="ln-btn ln-btn--secondary ln-btn--compact" onClick={clearAllFilters}>{onlySearchActive ? "清除搜索" : "清除筛选"}</button>
        {searchQuery.trim() && onOpenGlobalSearch && (
          <button type="button" className="ln-btn ln-btn--ghost ln-btn--compact" onClick={onOpenGlobalSearch}>用全局搜索（⌘K）</button>
        )}
      </div>
    </div>
  ) : null;
  /** 两套版式共用空态顺序：读取中 → 空库 → 搜索正文中 → 折叠藏住匹配 → 筛选/搜索无结果。 */
  const listEmpty = (libraryHint: string | null) => {
    if (loading) return <div className="ln-empty"><LoaderCircle className="spin" size={18} /><span>正在读取小记…</span></div>;
    if (items.length === 0) return <div className="ln-empty ln-empty--idle"><Feather size={24} /><strong>还没有小记</strong>{libraryHint && <span>{libraryHint}</span>}</div>;
    return emptyLoading ?? emptyCollapsed ?? emptyFiltered;
  };

  /** 标题 + 版式切换（卡片视图页头与列表视图左栏头共用）。 */
  const titleSwitch = (
    <div className="quick-notes-title">
      <SpaceTitle glyph="quick" name="小记" />
      {/* 版式切换（对齐云端：标题右侧的分段控件；左侧=列表视图，右侧=小记卡视图） */}
      <div className="ln-segment quick-notes-view-switch" role="group" aria-label="小记版式">
        <Tooltip label="列表视图"><button
          className={"ln-segment__item quick-notes-view-segment" + (viewMode === "list" ? " is-active" : "")}
          aria-pressed={viewMode === "list"} aria-label="列表视图"
          onClick={() => void switchView("list")}
        ><LayoutList size={14} /></button></Tooltip>
        <Tooltip label="小记视图"><button
          className={"ln-segment__item quick-notes-view-segment" + (viewMode === "note" ? " is-active" : "")}
          aria-pressed={viewMode === "note"} aria-label="小记视图"
          onClick={() => void switchView("note")}
        ><StickyNote size={14} /></button></Tooltip>
      </div>
    </div>
  );
  const newNoteButton = (
    <Tooltip label="新建小记"><button className="ln-iconbtn quick-notes-new" aria-label="新建小记" onClick={() => void handleNewNote()}>
      <span className="quick-notes-new__icon"><Feather size={14} /><Plus size={9} /></span>
    </button></Tooltip>
  );
  const notices = <>
    {viewHint && <div className="quick-notes-hint" role="status">{viewHint}</div>}
    {error && <div className="quick-notes-error"><span>{error}</span><button className="ln-iconbtn ln-iconbtn--compact" onClick={() => setError(null)} aria-label="关闭错误"><X size={15} /></button></div>}
  </>;

  /** 拖过才写 CSS 变量（没拖过不写 → CSS 的 minmax(220px, 300px) 默认原样）。 */
  const listSplitStyle = listWidth != null
    ? ({ "--quick-notes-list-width": `${listWidth}px` } as CSSProperties)
    : undefined;

  // 左右两栏（对齐云端语雀小记）：左＝常驻写作面板 + 发布行，右＝小记卡片流（各自独立滚动）。
  return <section className="quick-notes-pane" aria-label="小记">
    {viewMode === "note" && <header className="quick-notes-header">
      {titleSwitch}
      <div className="quick-notes-header-tools">
        {/* 多选工具左对齐（与卡片勾选框同列）；计数在筛选摘要栏、「排序」始终保留在右侧 —— 两块同时可见。 */}
        {selecting && <>
          <button className={"ln-check" + (allVisibleSelected ? " is-on" : "")} role="checkbox" aria-checked={allVisibleSelected} aria-label="全选" onClick={toggleSelectAllVisible}>{allVisibleSelected && <Check size={13} />}</button>
          <span className="quick-notes-select-info">已选 {selectedVisible.length} 条</span>
          <span className="quick-notes-tools-divider" />
          <button className="ln-btn ln-btn--ghost ln-btn--compact" onClick={exitSelecting}>取消</button>
          <button className="ln-btn ln-btn--ghost ln-btn--compact" disabled={selectedVisible.length === 0 || saving} onClick={() => setConvertItems(selectedVisible)}>转为文档</button>
          <button className="ln-btn ln-btn--ghost ln-btn--compact quick-notes-batch-tag" disabled={selectedVisible.length === 0 || saving} onClick={(event) => setBatchTagAnchor(event.currentTarget)}>标签</button>
          <button className="ln-btn ln-btn--ghost ln-btn--compact ln-btn--danger-text" disabled={selectedVisible.length === 0 || saving} onClick={() => void deleteSelected()}>批量删除</button>
        </>}
        <span className="quick-notes-tools-spacer" />
        <Tooltip label="搜索小记"><button className={"ln-iconbtn quick-notes-tool-btn" + (searchOpen ? " is-selected" : "")} onClick={toggleSearch} aria-label="搜索小记"><Search size={16} /></button></Tooltip>
        <Tooltip label={"筛选：" + quickNoteTimeFilterLabel(timeFilter)}><button className={"ln-iconbtn quick-notes-tool-btn" + (hasActiveQuickNoteFilters(filterSnapshot) ? " is-selected" : "")} {...filterMenu.anchorProps()} aria-label="筛选小记"><Filter size={16} /></button></Tooltip>
        <div className="quick-notes-sort-wrap">
          <Tooltip label={"排序：" + sortLabel}><button className="ln-iconbtn quick-notes-tool-btn" {...sortMenu.anchorProps()} aria-label="排序"><ArrowUpDown size={16} /></button></Tooltip>
        </div>
      </div>
    </header>}
    {viewMode === "note" && notices}
    {viewMode === "list" ? <div ref={listSplitRef} className={"quick-notes-split quick-notes-split--list" + (listResizing ? " is-resizing" : "")} style={listSplitStyle}>
      {/* 列表视图（对齐云端 https://www.yuque.com/dashboard/notes）：左＝索引列表（批量条 + 行⋯菜单），
          右＝编辑器。功能都复用分块视图里已有的动作（编辑/转为正式笔记/删除/多选），这里只是把 UI 补上。 */}
      <div className="quick-notes-index-wrap">
        <div className="quick-notes-list-head">
          {titleSwitch}
          {newNoteButton}
          <span className="quick-notes-tools-spacer" />
          <Tooltip label="搜索小记"><button className={"ln-iconbtn quick-notes-tool-btn" + (searchOpen ? " is-selected" : "")} onClick={() => (searchOpen ? closeSearch() : void openSearch())} aria-label="搜索小记"><Search size={16} /></button></Tooltip>
          <Tooltip label="更多"><button className="ln-iconbtn quick-notes-tool-btn" {...moreMenu.anchorProps()} aria-label="更多"><MoreHorizontal size={16} /></button></Tooltip>
        </div>
        {notices}
        {searchOpen && <div className="quick-notes-list-search">{renderSearchInput()}</div>}
        {renderFilterBar()}
        {searchStatusNote}
        {/* 批量条（对齐云端图1）：勾选框 + 已选 N 条 + 取消 + 动作 */}
        {selecting && <div className="quick-notes-batch">
          <button
            className={"ln-check" + (allVisibleSelected ? " is-on" : "")}
            role="checkbox" aria-checked={allVisibleSelected} aria-label="全选"
            onClick={toggleSelectAllVisible}
          >{allVisibleSelected && <Check size={13} />}</button>
          <span className="quick-notes-select-info">已选 {selectedVisible.length} 条</span>
          <span className="quick-notes-tools-divider" />
          <button className="ln-btn ln-btn--ghost ln-btn--compact" onClick={exitSelecting}>取消</button>
          <span className="quick-notes-tools-spacer" />
          <Tooltip label="批量设置标签"><button className="ln-iconbtn quick-notes-tool-btn quick-notes-batch-tag" aria-label="批量标签" disabled={selectedVisible.length === 0 || saving} onClick={(event) => setBatchTagAnchor(event.currentTarget)}><Tag size={16} /></button></Tooltip>
          <Tooltip label="转为正式文档"><button className="ln-iconbtn quick-notes-tool-btn" aria-label="转为正式文档" disabled={selectedVisible.length === 0 || saving} onClick={() => setConvertItems(selectedVisible)}><FilePlus size={16} /></button></Tooltip>
          <Tooltip label="批量删除"><button className="ln-iconbtn quick-notes-tool-btn ln-iconbtn--danger" aria-label="批量删除" disabled={selectedVisible.length === 0 || saving} onClick={() => void deleteSelected()}><Trash size={16} /></button></Tooltip>
        </div>}
        <QuickNotesVirtualList items={loading ? [] : listItems} mode="index" className="quick-notes-index ln-list-panel ln-list-panel--background" listRef={indexListRef}
          visible={visible} keepIds={[editingId, rowMenu.id, tagPickerFor?.noteId]} revealId={revealNoteId} onRevealed={clearReveal}
          empty={listEmpty(null)}
          renderItem={(item) => {
            const tags = item.tags.slice(0, 2);
            const checklistCount = countQuickNoteChecklist(item.previewText);
            const hasAttachment = hasQuickNoteAttachment(item.assetMimeTypes);
            const hasMeta = tags.length > 0 || item.imageCount > 0 || hasAttachment || checklistCount > 0;
            const snippet = bodySearch.hits.get(item.id) ?? null;
            return <div
                  key={item.id}
                  data-quick-note-id={item.id}
                  className={"quick-note-index-row ln-list-item" + (selecting ? " is-selecting" : "") + (!selecting && editingId === item.id ? " ln-list-item--focus" : "") + (selected.has(item.id) ? " is-checked" : "") + (revealNoteId === item.id ? " is-revealed" : "")}
                >
                  <button
                    className={"ln-check quick-note-index-check" + (selected.has(item.id) ? " is-on" : "")}
                    role="checkbox" aria-checked={selected.has(item.id)} aria-label={selected.has(item.id) ? "取消选择" : "选择这条小记"}
                    onClick={(event) => { event.stopPropagation(); toggleSelected(item.id); }}
                  >{selected.has(item.id) && <Check size={13} />}</button>
                  <button className="quick-note-index-main" onClick={() => (selecting ? toggleSelected(item.id) : void startEditing(item))}>
                    <span className="quick-note-index-main__body">
                      <span className="ln-list-item__text ln-ellipsis">
                        {splitQuickNoteMatch(quickNoteListLabel(item.previewText), searchQuery).map((segment, index) => segment.hit ? <mark className="quick-note-hit" key={index}>{segment.text}</mark> : segment.text)}
                      </span>
                      {/* Q6b：正文命中摘要（可解释「为什么这条命中」）；buildSnippet 全量转义、只含 <mark>（同 SearchPanel / W-10）。 */}
                      {snippet && <span className="quick-note-index-snippet" dangerouslySetInnerHTML={{ __html: snippet }} />}
                      {hasMeta && <span className="quick-note-index-meta">
                        {tags.map((name, index) => (
                          <span key={item.tagIds[index] ?? name} className="ln-chip ln-chip--compact ln-chip--strong quick-note-index-tag">
                            <span className="quick-note-index-tag-text">{name}</span>
                          </span>
                        ))}
                        {item.tags.length > 2 && <span className="quick-note-index-tag-more">+{item.tags.length - 2}</span>}
                        {item.imageCount > 0 && <span className="quick-note-index-stat" title="图片"><ImageIcon size={12} aria-hidden="true" /><span>{item.imageCount}</span></span>}
                        {hasAttachment && <span className="quick-note-index-stat" title="含附件"><Paperclip size={12} aria-hidden="true" /></span>}
                        {checklistCount > 0 && <span className="quick-note-index-stat" title="待办条目"><ListChecks size={12} aria-hidden="true" /><span>{checklistCount}</span></span>}
                      </span>}
                    </span>
                    {pinned.has(item.id) && <span className="quick-note-pin" role="img" aria-label="已置顶" title="已置顶（仅本机）"><Pin size={12} /></span>}
                    <span className="ln-list-item__meta">{indexStamp(quickNoteSortTime(item, sortBy))}</span>
                  </button>
                  <span className="quick-note-index-actions">
                    <Tooltip label="更多"><button className="ln-iconbtn quick-notes-tool-btn" aria-label="更多" {...rowMenu.anchorProps(item.id, { stopPropagation: true })}><MoreHorizontal size={16} /></button></Tooltip>
                  </span>
                </div>;
          }}
        />
      </div>
      <SplitHandle
        className="quick-notes-list-handle"
        ariaLabel="调整小记列表宽度"
        minWidth={QUICK_NOTES_LIST_WIDTH_MIN}
        maxWidth={QUICK_NOTES_LIST_WIDTH_MAX}
        minRight={QUICK_NOTES_LIST_MIN_RIGHT + QUICK_NOTES_LIST_GAP}
        containerRef={listSplitRef}
        width={listWidth ?? QUICK_NOTES_LIST_WIDTH_DEFAULT}
        onPreview={(next) => setListWidth(Math.round(next))}
        onCommit={commitListWidth}
        onResizingChange={setListResizing}
      />
      <div className="quick-notes-detail">
        {activeIsEditing && editingDraft
          ? <QuickNoteComposer
              draft={editingDraft} variant="inline" ui="full" active={visible} editorPrefs={editorPrefs} saving={saving && activeIsEditing} syncing={syncing && activeIsEditing} cloudReady={cloudReady}
              uploadResource={quickNoteUploader(editingDraft.id)}
              tagOptions={tagOptions}
              onTextChange={(text) => setEditingDraft((current) => current ? { ...current, text } : current)}
              onTagIdsChange={(tagIds) => setEditingDraft((current) => current ? { ...current, tagIds } : current)}
              onCreateTag={createTag}
              onEditorReady={(api) => handleEditorReady(editingDraft.id, api)}
              onSave={() => void saveDraft(editingDraft)} onSaveAndSync={() => void saveDraftAndSync(editingDraft)} onCancel={() => void cancelDraft(editingDraft)}
            />
          : <QuickNoteComposer
              draft={createDraft} variant="pane" ui="full" active={visible} editorPrefs={editorPrefs} saving={saving && !activeIsEditing} syncing={syncing && !activeIsEditing} cloudReady={cloudReady}
              uploadResource={quickNoteUploader(createDraft.id)}
              tagOptions={tagOptions}
              onTextChange={(text) => { if (text.trim()) setSavedAt(null); setCreateDraft((current) => ({ ...current, text })); }}
              onTagIdsChange={(tagIds) => setCreateDraft((current) => ({ ...current, tagIds }))}
              onCreateTag={createTag}
              onEditorReady={(api) => handleEditorReady(createDraft.id, api)}
              onSave={() => void handleSaveCreate()} onSaveAndSync={() => void handleSaveCreateAndSync()} onCancel={() => void cancelDraft(createDraft)}
              savedHint={savedHint}
            />}
      </div>
    </div> : <div className="quick-notes-split">
      <div className="quick-notes-compose">
        <QuickNoteComposer
          draft={createDraft}
          variant="pane"
          active={visible} editorPrefs={editorPrefs}
          saving={saving && !activeIsEditing}
          syncing={syncing && !activeIsEditing}
          cloudReady={cloudReady}
          uploadResource={quickNoteUploader(createDraft.id)}
          tagOptions={tagOptions}
          onTextChange={(text) => { if (text.trim()) setSavedAt(null); setCreateDraft((current) => ({ ...current, text })); }}
          onTagIdsChange={(tagIds) => setCreateDraft((current) => ({ ...current, tagIds }))}
          onCreateTag={createTag}
          onEditorReady={(api) => handleEditorReady(createDraft.id, api)}
          onSave={() => void handleSaveCreate()}
          onSaveAndSync={() => void handleSaveCreateAndSync()}
          onCancel={() => void cancelDraft(createDraft)}
          savedHint={savedHint}
        />
      </div>
      <div className={"quick-notes-list" + (selecting ? " selecting" : "")}>
        {searchOpen && <div className="quick-notes-list-search">{renderSearchInput()}</div>}
        {renderFilterBar()}
        {searchStatusNote}
        <QuickNotesVirtualList items={loading ? [] : listItems} mode="timeline" className="quick-notes-timeline"
          groupOf={timelineGroupOf}
          leadingGroup={leadingPinnedGroup}
          visible={visible} keepIds={[editingId, rowMenu.id, tagPickerFor?.noteId]} revealId={revealNoteId} onRevealed={clearReveal}
          empty={listEmpty("从左侧写下第一条临时记录。")}
          renderItem={(item) => editingId === item.id && editingDraft
              ? <article className={"quick-note-entry editing" + (revealNoteId === item.id ? " is-revealed" : "")} key={item.id} data-quick-note-id={item.id}><QuickNoteComposer
                  draft={editingDraft} variant="inline" active={visible} editorPrefs={editorPrefs} saving={saving && activeIsEditing} syncing={syncing && activeIsEditing} cloudReady={cloudReady}
                  uploadResource={quickNoteUploader(editingDraft.id)}
                  tagOptions={tagOptions}
                  onTextChange={(text) => setEditingDraft((current) => current ? { ...current, text } : current)}
                  onTagIdsChange={(tagIds) => setEditingDraft((current) => current ? { ...current, tagIds } : current)}
                  onCreateTag={createTag}
                  onEditorReady={(api) => handleEditorReady(editingDraft.id, api)}
                  onSave={() => void saveDraft(editingDraft)} onSaveAndSync={() => void saveDraftAndSync(editingDraft)} onCancel={() => void cancelDraft(editingDraft)}
                /></article>
              : <QuickNoteCard
                  key={item.id}
                  item={list.getCachedDetail(item.id) ?? placeholderDocument(item)}
                  onNeedDetail={() => void ensureDetail(item.id)}
                  revealed={revealNoteId === item.id}
                  deletePending={pendingDelete !== null}
                  selecting={selecting}
                  checked={selected.has(item.id)}
                  pinned={pinned.has(item.id)}
                  onTogglePin={() => togglePin(item.id)}
                  onToggleSelect={() => toggleSelected(item.id)}
                  onEdit={() => void startEditing(item)}
                  onDelete={() => scheduleDelete(item)}
                  onConvert={() => setConvertItems([item])}
                  onHistory={() => void openHistoryFor(item.id)}
                  onCopyText={() => void copyNoteText(item)}
                  onAddTag={(anchor) => setTagPickerFor({ noteId: item.id, anchor })}
                  onFilterTag={(tagId) => void changeTagFilter({ kind: "tag", id: tagId })}
                  onToggleTask={(checkboxIndex, checked) => void togglePreviewTask(item.id, checkboxIndex, checked)}
                  bodySnippet={bodySearch.hits.get(item.id) ?? null}
                />}
        />
      </div>
    </div>}
    {/* 卡片里的图片点击放大：复用编辑器同一套 Lightbox 单例（与 EditorTab / LakeEditor 同款挂法） */}
    {pendingDelete && <div className="quick-notes-toast" role="status" aria-live="polite"><span>已删除一条小记</span><button className="ln-btn ln-btn--link ln-btn--compact" onClick={undoDelete}><RotateCcw size={14} />撤销</button></div>}
    {/* 排序菜单 / 行内 ⋯ 菜单：标准 <Menu>（portal + 外点/Esc + .quick-notes-*-menu 表面），open/定位由 useAnchoredMenu 管 */}
    {sortMenu.menu(<>
      {QUICK_NOTE_SORT_OPTIONS.map((o) => (
        <button className="ln-menu__item" key={o.id} role="menuitemradio" aria-checked={sortBy === o.id} onClick={() => { setSortBy(o.id); sortMenu.close(); }}>{sortBy === o.id ? <Check size={14} /> : <span className="quick-notes-menu-gap" />}{o.label}</button>
      ))}
    </>, "quick-notes-sort-menu")}
    {/* 列表视图 ⋯：类型 / 排序 / 批量操作（对齐语雀把这三件收进 ⋯） */}
    {moreMenu.menu(<>
      <span className="quick-notes-menu-section">类型</span>
      {QUICK_NOTE_TYPE_OPTIONS.map((option) => (
        <button className="ln-menu__item" key={option.id} role="menuitemradio" aria-checked={typeFilter === option.id} onClick={() => { moreMenu.close(); void changeTypeFilter(option.id); }}>{typeFilter === option.id ? <Check size={14} /> : <span className="quick-notes-menu-gap" />}{option.label}</button>
      ))}
      <span className="quick-notes-filter-menu__sep" role="separator" />
      <span className="quick-notes-menu-section">排序</span>
      {QUICK_NOTE_SORT_OPTIONS.map((option) => (
        <button className="ln-menu__item" key={option.id} role="menuitemradio" aria-checked={sortBy === option.id} onClick={() => { setSortBy(option.id); moreMenu.close(); }}>{sortBy === option.id ? <Check size={14} /> : <span className="quick-notes-menu-gap" />}{option.label}</button>
      ))}
      <span className="quick-notes-filter-menu__sep" role="separator" />
      <button className="ln-menu__item" role="menuitem" onClick={() => { moreMenu.close(); setFilterDialogOpen(true); }}>筛选小记…</button>
      <span className="quick-notes-filter-menu__sep" role="separator" />
      <span className="quick-notes-menu-section">回顾</span>
      <button className="ln-menu__item" role="menuitemcheckbox" aria-checked={onThisDay} onClick={() => { moreMenu.close(); void toggleOnThisDay(); }}>{onThisDay ? <Check size={14} /> : <span className="quick-notes-menu-gap" />}那年今日</button>
      <button className="ln-menu__item" role="menuitem" onClick={() => { moreMenu.close(); void randomReview(); }}>随机回顾</button>
      <button className="ln-menu__item" role="menuitem" onClick={() => { moreMenu.close(); setSelecting(true); }}>批量操作</button>
    </>, "quick-notes-sort-menu quick-notes-more-menu")}
    {/* 类型筛选（对齐语雀 dashboard/notes）：小记 / 图片 / 附件；批量操作单独一档 */}
    {filterMenu.menu(<>
      {QUICK_NOTE_TYPE_OPTIONS.map((option) => (
        <button className="ln-menu__item" key={option.id} role="menuitemradio" aria-checked={typeFilter === option.id} onClick={() => { filterMenu.close(); void changeTypeFilter(option.id); }}>{typeFilter === option.id ? <Check size={14} /> : <span className="quick-notes-menu-gap" />}{option.label}</button>
      ))}
      <span className="quick-notes-filter-menu__sep" role="separator" />
      <button className="ln-menu__item" role="menuitem" onClick={() => { filterMenu.close(); setFilterDialogOpen(true); }}>更多筛选…</button>
      <span className="quick-notes-filter-menu__sep" role="separator" />
      <span className="quick-notes-menu-section">回顾</span>
      <button className="ln-menu__item" role="menuitemcheckbox" aria-checked={onThisDay} onClick={() => { filterMenu.close(); void toggleOnThisDay(); }}>{onThisDay ? <Check size={14} /> : <span className="quick-notes-menu-gap" />}那年今日</button>
      <button className="ln-menu__item" role="menuitem" onClick={() => { filterMenu.close(); void randomReview(); }}>随机回顾</button>
      <button className="ln-menu__item" role="menuitem" onClick={() => { filterMenu.close(); setSelecting(true); }}>批量操作</button>
    </>, "quick-notes-sort-menu quick-notes-filter-menu")}
    {rowMenuItem && rowMenu.menu(<>
      <button className="ln-menu__item" role="menuitem" onClick={() => { rowMenu.close(); togglePin(rowMenuItem.id); }}>{pinned.has(rowMenuItem.id) ? "取消置顶" : "置顶"}</button>
      <button className="ln-menu__item" role="menuitem" onClick={() => { const anchor = rowMenu.anchor; rowMenu.close(); if (anchor) setTagPickerFor({ noteId: rowMenuItem.id, anchor }); }}>添加标签</button>
      <button className="ln-menu__item" role="menuitem" onClick={() => { rowMenu.close(); void copyNoteText(rowMenuItem); }}>复制文本</button>
      <button className="ln-menu__item" role="menuitem" onClick={() => { rowMenu.close(); setConvertItems([rowMenuItem]); }}>转为正式笔记</button>
      <button role="menuitem" className="ln-menu__item ln-menu__item--danger" onClick={() => { rowMenu.close(); scheduleDelete(rowMenuItem); }} disabled={pendingDelete !== null}>删除</button>
    </>, "quick-note-row-menu")}
    {tagPickerFor && (() => {
      const target = items.find((item) => item.id === tagPickerFor.noteId);
      return target ? (
        <QuickNoteTagPicker
          anchor={tagPickerFor.anchor}
          options={tagOptions}
          selected={target.tagIds}
          disabled={tagPickerBusy}
          onToggle={(tagId, checked) => {
            if (tagPickerBusy) return;
            setTagPickerBusy(true);
            const next = checked ? addQuickNoteTagId(target.tagIds, tagId) : removeQuickNoteTagId(target.tagIds, tagId);
            void applyNoteTags(target.id, next).finally(() => setTagPickerBusy(false));
          }}
          onCreate={createTag}
          onClose={() => setTagPickerFor(null)}
        />
      ) : null;
    })()}
    {tagFilterAnchor && (
      <QuickNoteTagFilterPicker
        anchor={tagFilterAnchor}
        tags={tagIndex.tags}
        untaggedCount={tagIndex.untaggedCount}
        value={tagFilter}
        onSelect={(next) => { setTagFilterAnchor(null); void changeTagFilter(next); }}
        onClose={() => setTagFilterAnchor(null)}
      />
    )}
    {batchTagAnchor && selectedVisible.length > 0 && (
      <QuickNoteBatchTagPicker
        anchor={batchTagAnchor}
        options={tagOptions}
        selectedTagSets={selectedVisible.map((item) => item.tagIds)}
        disabled={batchTagBusy}
        onConfirm={(changes) => void applyBatchTags(changes)}
        onClose={() => { if (!batchTagBusy) setBatchTagAnchor(null); }}
      />
    )}
    <QuickNoteFilterDialog
      open={filterDialogOpen}
      tags={tagOptions}
      value={{ time: timeFilter, tagFilter, type: typeFilter }}
      onApply={(next) => { void applyFilterState(next); }}
      onClose={() => setFilterDialogOpen(false)}
    />
    {historyNoteId && (
      <Suspense fallback={null}>
        <QuickNoteHistoryPanel
          noteId={historyNoteId}
          onClose={() => setHistoryNoteId(null)}
          onRestored={(id) => {
            // 恢复后让列表/详情缓存与（若正在编辑这篇）编辑器都拿到新正文；按内容 hash 失效的 detail cache 会重读。
            void reloadQuickNoteAfterRestore(id);
          }}
        />
      </Suspense>
    )}
    {confirmElement}
    {convertItems && convertItems.length > 0 && (
      <NativeDialog onDismiss={() => { if (!saving) setConvertItems(null); }} label={convertItems.length > 1 ? `转为正式文档（${convertItems.length} 条）` : "转为正式笔记"} className="quick-note-convert-dialog">
        <div className="ln-dialog__body">
          <h3>{convertItems.length > 1 ? `转为正式文档（${convertItems.length} 条）` : "转为正式笔记"}</h3>
          <p>选择一个笔记本。{convertItems.length > 1 ? `${convertItems.length} 条小记将依次插入该笔记本的最顶部；` : "新文档将插入其中的最顶部；"}转化完成后，小记将从时间线移除。</p>
          <div className="quick-note-notebook-list ln-list-panel ln-list-panel--background">
            {notebooks.map((notebook) => <button key={notebook.id} className="ln-list-item" disabled={saving} onClick={() => void convert(notebook.id)}><span className="ln-list-item__graphic"><FilePlus size={14} /></span><span className="ln-list-item__text ln-ellipsis">{notebook.title}</span></button>)}
            {notebooks.length === 0 && <span className="ln-empty">请先在文档中新建一个笔记本。</span>}
          </div>
          <footer><button className="ln-btn ln-btn--ghost quick-note-convert-cancel" disabled={saving} onClick={() => setConvertItems(null)}>取消</button></footer>
        </div>
      </NativeDialog>
    )}
  </section>;
});
