/**
 * 「标签」空间工作区：标签目录（搜索/排序/拖拽/键盘重排/改名/合并/删除）+ 标签详情（多标签 AND/OR、
 * 文档/小记双列、选择模式批量改标签、概览/预览联动、宽度布局）。
 *
 * 边界（不做什么）：标签顺序是设备本地（device_state.quick_tags_manual_order，不进 S3、两端互不传播；
 * 默认序 = 新的在前 createdAt DESC → 名称，AGENTS §4 标签顺序条目）；标签删除 = 缺席、不写墓碑
 * （AGENTS §4 标签删除条目，不要再引入 deletedAt）；两套标签选择 UI 不合并（产品定稿差异，语义在
 * core/quickNoteTags 单源）。单一来源指针：布局持久化 = tagsLayout（TAG_LAYOUT_STORAGE_KEY，设备本地）；
 * 目录搜索/排序偏好 = tagsModel（TAG_DIRECTORY_SORT_STORAGE_KEY，设备本地，只改展示不写 sort_order）；
 * 选中标签/多标签匹配方式/预览/滚动 = tagsWorkspaceState（TAG_STATE_STORAGE_KEY，设备本地）；
 * 菜单/浮层 = Overlay、确认 = useConfirm（合并/改名撞名/删除共用 tagManageCopy）、拖拽序持久化 = writeLocalStorage。
 * 坑：置顶已删（不要恢复）；预览 docs 不内嵌正文（261106 定稿）。
 */

import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown, Check, Database, FileText, GripVertical, ListChecks, Merge, MoreVertical, Pencil, PenLine, PenTool, Plus, RefreshCw, RotateCcw, Search, StickyNote, Table, Tag as TagIcon, Tags, Trash, X } from "lucide-react";
import { Menu, NativeDialog } from "../../components/ui/Overlay";
import { InlineRenameInput } from "../../components/ui/InlineRenameInput";
import { NamePromptDialog } from "../../components/app/NamePromptDialog";
import { SpaceHeader } from "../../components/app/SpaceHeader";
import { usePopoverPosition } from "../../hooks/usePopoverPosition";
import { SplitHandle } from "../../components/ui/SplitHandle";
import { writeLocalStorage } from "../../lib/localStorageSafe";
import {
  TAG_DIR_DEFAULT,
  TAG_DIR_MAX,
  TAG_DIR_MIN,
  TAG_LAYOUT_DEFAULTS,
  TAG_LAYOUT_STORAGE_KEY,
  TAG_PREVIEW_DEFAULT,
  TAG_PREVIEW_MAX,
  TAG_PREVIEW_MIN,
  clampTagDirWidth,
  clampTagPreviewWidth,
  parseStoredTagLayout,
  resolveTagColumns,
  serializeTagLayout,
  type TagSpaceWidths,
} from "./tagsLayout";
import { useConfirm } from "../../hooks/useConfirm";
import { getNativeErrorMessage } from "../../lib/nativeErrors";
import type { NoteSummary, QuickNoteListSummary, QuickNoteTag } from "../../lib/types";
import {
  readTagSpaceState,
  resolveTagSpaceState,
  samePreviewRef,
  writeTagSpaceState,
  type TagPreviewRef,
  type TagSpaceState,
} from "./tagsWorkspaceState";
import {
  DEFAULT_TAG_DIRECTORY_SORT,
  TAG_DIRECTORY_SORTS,
  TAG_DIRECTORY_SORT_STORAGE_KEY,
  buildTagAggregateForTags,
  buildTagDirectory,
  filterTagDirectory,
  formatTagUpdatedTime,
  isTagUnused,
  moveTagOrder,
  normalizedTagName,
  parseTagDirectorySort,
  recentTagAggregateItems,
  sortTagDirectory,
  tagAssociationCount,
  tagIdsOfAggregateItem,
  type DocumentTagLinks,
  type TagAggregateItem,
  type TagAggregateKindFilter,
  type TagDirectoryEntry,
  type TagDirectorySort,
  type TagMatchMode,
} from "./tagsModel";
import { TagResultGroup } from "./TagResultGroup";
import { QuickNoteTagManager } from "../quickNotes/QuickNoteTagManager";
import { QuickNoteTagPicker } from "../quickNotes/QuickNoteTagPicker";
import {
  MERGE_TAG_HINT,
  RESET_TAG_ORDER_CONFIRM,
  deleteTagConfirmOptions,
  deleteUnusedTagsConfirmOptions,
  mergeTagConfirmOptions,
  mergeUnusedTagsConfirmOptions,
  renameTagConflictConfirmOptions,
  tagNotice,
  type TagMergeImpact,
} from "./tagManageCopy";
import "./tags.css";

/** 只读预览正文（内核）必须懒加载：它静态引用 Lake 运行时（P12 桌面内核边界）。 */
const TagPreviewBody = lazy(() => import("./TagPreviewBody"));

export interface TagsWorkspaceProps {
  /** 空间是否可见（keep-alive：不可见时不加载预览/不打接口）。 */
  active: boolean;
  /** 标签目录（quick-notes 库 tags，active only，保持本机目录顺序）。 */
  tags: readonly QuickNoteTag[];
  /** 文档 → 标签 id（小记库关系表）。 */
  documentLinks: DocumentTagLinks;
  notes: readonly NoteSummary[];
  quickNotes: readonly QuickNoteListSummary[];
  /** 文档标签数据层是否可用（老版本/浏览器端 ⇒ 显示可读提示）。 */
  available: boolean;
  /** 目录读取失败的可读提示（小记库降级时）。 */
  dataError?: string | null;
  onReload(): void | Promise<void>;
  /** 新建标签（目录唯一来源 = quick-notes 标签库；App → native.createQuickNoteTag），返回新标签 id。 */
  onCreateTag(name: string): Promise<string>;
  onRenameTag(id: string, name: string): Promise<void>;
  onMergeTag(sourceId: string, targetId: string): Promise<void>;
  onDeleteTag(id: string): Promise<void>;
  onReorderTags(orderedIds: string[]): Promise<void>;
  onOpenDocument(noteId: string): void;
  onOpenQuickNote(quickNoteId: string): void;
  /** 读正文（只读预览用）：文档 = readNote；小记 = readQuickNote。失败返回 null。 */
  onLoadPreview(item: TagAggregateItem): Promise<string | null>;
  /** 取消某条内容上的当前标签（可逆、无二次确认）：文档 setNoteTags / 小记 setQuickNoteTags。 */
  onRemoveTagFromItem(item: TagAggregateItem, tagId: string): Promise<void>;
  onError(message: string): void;
  /** 轻提示（App showNotice 注入；合并/改名/删除/批量操作完成后用，不另造第二套 toast）。 */
  onNotify?(message: string): void;
  /**
   * T6 批量「添加标签…」：给一条内容追加一个标签关系（文档 setNoteTags / 小记 setQuickNoteTags，幂等不重复）。
   * 未接入时批量添加按钮禁用（其余功能不受影响）。
   */
  onAddTagToItem?(item: TagAggregateItem, tagId: string): Promise<void>;
  /**
   * T3/T7「恢复默认顺序」：清除本机手动排序标记（device_state.quick_tags_manual_order）。
   * 未接入时回退为按默认顺序调用 onReorderTags（视觉回到新的在前，但后端手动标记仍在）。
   */
  onResetTagOrder?(): Promise<void> | void;
}

const KIND_TABS: Array<{ id: TagAggregateKindFilter; label: string }> = [
  { id: "all", label: "全部" },
  { id: "doc", label: "仅文档" },
  { id: "quickNote", label: "仅小记" },
];

/** 文档类型的中文名（右栏只显示少量信息；与其它空间的叫法一致）。 */
const DOC_KIND_LABELS: Record<string, string> = {
  doc: "文档",
  usheet: "表格",
  bitable: "多维表",
  board: "画板",
  ink: "手写板",
};

/** 文档行类型图标（与目录树 treeIcons 同一套映射；窄中栏下只留图标）。 */
function docKindIcon(kind: string | undefined) {
  const size = 14;
  switch (kind) {
    case "usheet": return <Table size={size} aria-hidden="true" />;
    case "bitable": return <Database size={size} aria-hidden="true" />;
    case "board": return <PenTool size={size} aria-hidden="true" />;
    case "ink": return <PenLine size={size} aria-hidden="true" />;
    default: return <FileText size={size} aria-hidden="true" />;
  }
}

function previewRefOf(item: TagAggregateItem): TagPreviewRef {
  return { kind: item.kind, id: item.id };
}

function itemKey(item: Pick<TagAggregateItem, "kind" | "id">): string {
  return item.kind + ":" + item.id;
}

function sameIds(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((id, index) => id === b[index]);
}

/** 合并/删除后把选中标签里的 sourceId 换成 targetId（去重、保持顺序）；未选中则原样。 */
function replaceTagSelection(current: readonly string[], sourceId: string, targetId: string): string[] {
  const next: string[] = [];
  for (const id of current) {
    const mapped = id === sourceId ? targetId : id;
    if (!next.includes(mapped)) next.push(mapped);
  }
  return next;
}

/** 精确到分钟的时间（标题/tooltip 用；行内与摘要显示相对表达 = formatTagUpdatedTime）。 */
function formatUpdated(iso: string): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return date.getFullYear() + "-" + pad(date.getMonth() + 1) + "-" + pad(date.getDate()) + " " + pad(date.getHours()) + ":" + pad(date.getMinutes());
}

/**
 * 标签空间（P1 一级入口「标签」）：**只读聚合视图 + 就地元数据管理**，不是第三个数据空间。
 *
 * 三栏：① 标签目录（搜索/排序/未使用筛选/重命名/合并/删除/拖拽与 ⌥↑↓ 排序）
 *      ② 选中标签的汇总列表（可多标签 AND/OR；文档分组 + 小记分组，更新时间倒序；多选批量改标签）
 *      ③ 标签概览 / 只读预览（文档 = 信息卡打开；小记 = 既有快路径 + 内核兜底）+ 全部标签 chips。
 *
 * 组件只吃 props（数据/回调由 App 注入）⇒ 可单测、不直接摸 native。
 */
export function TagsWorkspace(props: TagsWorkspaceProps) {
  const { active, tags, documentLinks, notes, quickNotes, available, dataError = null, onReload, onCreateTag, onRenameTag, onMergeTag, onDeleteTag, onReorderTags, onOpenDocument, onOpenQuickNote, onLoadPreview, onRemoveTagFromItem, onError, onNotify, onAddTagToItem, onResetTagOrder } = props;
  /** 上次状态（设备本地，261106；T5 起 tagIds+mode，旧 tagId 兼容）：选中标签/筛选初值直接来自存储。 */
  const [restoredState] = useState<TagSpaceState>(() => readTagSpaceState());
  const [selectedTagIds, setSelectedTagIds] = useState<string[]>(restoredState.tagIds);
  const [matchMode, setMatchMode] = useState<TagMatchMode>(restoredState.mode);
  const [kindFilter, setKindFilter] = useState<TagAggregateKindFilter>(restoredState.filter);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [mergeSource, setMergeSource] = useState<TagDirectoryEntry | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  /** 261224 用户：管理入口从「小记」迁到标签空间（这里的样式 + 关联数一致）。 */
  const [tagManagerOpen, setTagManagerOpen] = useState(false);
  /** 新建标签：弹窗（261105 用户验收；行内重命名仍用 InlineRenameInput）。 */
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  /** 行操作 ⋯ 菜单（固定可见入口；重命名 / 合并到… / 上移 / 下移 / 删除）。 */
  const [rowMenu, setRowMenu] = useState<{ id: string; anchor: HTMLElement } | null>(null);
  /** 目录：搜索 / 临时排序偏好（设备本地）/ 未使用筛选 / 排序菜单 / 批量整理对话框。 */
  const [dirQuery, setDirQuery] = useState("");
  const [dirSort, setDirSort] = useState<TagDirectorySort>(() => {
    try {
      return parseTagDirectorySort(typeof window === "undefined" ? null : window.localStorage.getItem(TAG_DIRECTORY_SORT_STORAGE_KEY));
    } catch {
      return DEFAULT_TAG_DIRECTORY_SORT;
    }
  });
  const [unusedOnly, setUnusedOnly] = useState(false);
  const [sortMenuAnchor, setSortMenuAnchor] = useState<HTMLElement | null>(null);
  const [unusedMergeOpen, setUnusedMergeOpen] = useState(false);
  /** 键盘重排后要回到的行 id（重排会触发目录重排，焦点不能丢）。 */
  const [dirFocusId, setDirFocusId] = useState<string | null>(null);
  const dirListRef = useRef<HTMLDivElement>(null);
  /** 聚合行多选（T6）：进入选择模式后行前出现勾选框，批量条提供移除当前标签/添加标签…。 */
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(() => new Set());
  const [batchBusy, setBatchBusy] = useState(false);
  const [tagPickerAnchor, setTagPickerAnchor] = useState<HTMLElement | null>(null);
  /** 三栏可拖：宽度设备本地持久化（左 200–480 / 右 240–720，中栏自适应最小 360）。 */
  const colsRef = useRef<HTMLDivElement>(null);
  const [widths, setWidths] = useState<TagSpaceWidths>(() => {
    try {
      const stored = parseStoredTagLayout(typeof window === "undefined" ? null : window.localStorage.getItem(TAG_LAYOUT_STORAGE_KEY));
      return stored ?? TAG_LAYOUT_DEFAULTS;
    } catch {
      return TAG_LAYOUT_DEFAULTS;
    }
  });
  /** 拖拽预览在连续 pointermove 里会多次 setWidths；pointerup 的 onCommit 闭包仍是按下时的，
   *  所以用 ref 取最新值，别让「另一栏让位」的预览在松手时被旧 preview 写回去。 */
  const widthsRef = useRef(widths);
  widthsRef.current = widths;
  // 容器宽度：首帧用窗口宽兜底（未测量前也能渲染 split；jsdom/无 RO 环境同样有值）。
  const [containerWidth, setContainerWidth] = useState<number>(() => (typeof window === "undefined" ? 1200 : window.innerWidth));
  const [busy, setBusy] = useState(false);
  const [reloading, setReloading] = useState(false);
  const [previewItem, setPreviewItem] = useState<TagAggregateItem | null>(null);
  const [returnFocus, setReturnFocus] = useState<TagPreviewRef | null>(null);
  const clearReturnFocus = useCallback(() => setReturnFocus(null), []);
  const [previewBody, setPreviewBody] = useState<string | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  /** 261228：预览请求按选择投票 —— 连续点 A/B 时旧的慢响应不能把正文写回 A。 */
  const previewSeqRef = useRef(0);
  const [previewError, setPreviewError] = useState<string | null>(null);
  /** 正在「移除该标签」的条目 key（禁点 + 显示进行中）。 */
  const [removingKey, setRemovingKey] = useState<string | null>(null);
  /** 右栏小记卡片是否展开（内联展开/收起；纯视图，不持久化）。 */
  const [quickExpanded, setQuickExpanded] = useState(false);
  /** 上次状态是否已恢复（恢复完成前**不写**存储，避免默认值把存储覆盖掉）。 */
  const [restored, setRestored] = useState(false);
  /** 中栏滚动容器 + 最近一次滚动位置（滚动不触发重渲染，直接写存储）。 */
  const aggregateRef = useRef<HTMLDivElement>(null);
  const scrollTopRef = useRef(0);
  const scrollSaveTimerRef = useRef<number | undefined>(undefined);
  const { confirm, confirmElement } = useConfirm();
  /** 批量写入期间回调可能随父组件刷新（如逐标签移除后 onReload 更新数据）⇒ 用 ref 取最新回调。 */
  const callbacksRef = useRef({ onRemoveTagFromItem, onAddTagToItem, onReload, onNotify });
  callbacksRef.current = { onRemoveTagFromItem, onAddTagToItem, onReload, onNotify };

  const notify = useCallback((message: string) => { onNotify?.(message); }, [onNotify]);

  const directory = useMemo(() => buildTagDirectory({ tags, documentLinks, notes, quickNotes }), [tags, documentLinks, notes, quickNotes]);
  /** 标签管理弹窗的计数 = 文档关联 + 小记关联（当前总数）；另带拆分计数供 T2 合并确认写「a 篇文档、b 条小记」。 */
  const managerTags = useMemo(() => directory.map((entry) => ({
    id: entry.id, name: entry.name, createdAt: entry.createdAt, updatedAt: entry.updatedAt,
    count: entry.docCount + entry.quickNoteCount,
    docCount: entry.docCount, quickNoteCount: entry.quickNoteCount,
  })), [directory]);
  const selectedKey = selectedTagIds.join("\u0000");
  const selectedEntries = useMemo(
    () => selectedTagIds.map((id) => directory.find((entry) => entry.id === id)).filter((entry): entry is TagDirectoryEntry => !!entry),
    [selectedTagIds, directory],
  );
  /** 单标签选中（旧口径入口：行内移除/预览移除/摘要标签名只在恰好选中 1 个时生效）。 */
  const selected = selectedEntries.length === 1 ? selectedEntries[0] : null;
  const selectedTagId = selected?.id ?? null;
  const hasSelection = selectedEntries.length > 0;
  const selectedNamesText = selectedEntries.map((entry) => entry.name).join("、");

  const fullAggregate = useMemo(
    () => buildTagAggregateForTags({ tagIds: selectedTagIds, mode: matchMode, documentLinks, notes, quickNotes, filter: "all" }),
    [selectedTagIds, matchMode, documentLinks, notes, quickNotes],
  );
  const aggregate = useMemo(
    () => buildTagAggregateForTags({ tagIds: selectedTagIds, mode: matchMode, documentLinks, notes, quickNotes, filter: kindFilter }),
    [selectedTagIds, matchMode, documentLinks, notes, quickNotes, kindFilter],
  );
  const visibleItems = useMemo(() => [...aggregate.docs, ...aggregate.quickNotes], [aggregate]);
  const visibleItemKeySet = useMemo(() => new Set(visibleItems.map(itemKey)), [visibleItems]);
  const selectedItems = useMemo(() => visibleItems.filter((item) => selectedKeys.has(itemKey(item))), [visibleItems, selectedKeys]);
  const allVisibleSelected = visibleItems.length > 0 && visibleItems.every((item) => selectedKeys.has(itemKey(item)));

  const sortedDirectory = useMemo(() => sortTagDirectory(directory, dirSort), [directory, dirSort]);
  const unusedEntries = useMemo(() => sortedDirectory.filter(isTagUnused), [sortedDirectory]);
  const visibleDirectory = useMemo(() => filterTagDirectory(sortedDirectory, dirQuery, unusedOnly), [sortedDirectory, dirQuery, unusedOnly]);
  const defaultOrderIds = useMemo(() => sortTagDirectory(directory, "default").map((entry) => entry.id), [directory]);
  const manualOrderActive = dirSort === "manual" || tags.map((tag) => tag.id).join("\u0000") !== defaultOrderIds.join("\u0000");
  /** T3：名称/关联数排序是纯展示视图 ⇒ 禁用拖拽并给提示；默认/手动才允许调序（走既有 onReorderTags）。 */
  const canReorder = dirSort === "default" || dirSort === "manual";
  const dragDisabledHint = dirSort === "name"
    ? "按名称排序时拖拽与 ⌥↑↓ 调序已停用；切回「新的在前」或「手动」可调整顺序。"
    : dirSort === "count"
      ? "按关联数排序时拖拽与 ⌥↑↓ 调序已停用；切回「新的在前」或「手动」可调整顺序。"
      : null;
  const sortLabel = TAG_DIRECTORY_SORTS.find((option) => option.id === dirSort)?.label ?? DEFAULT_TAG_DIRECTORY_SORT;
  /** 行操作 ⋯ 菜单的目标行 + 锚点定位（测量式，不自夹）。 */
  const rowMenuEntry = rowMenu ? directory.find((entry) => entry.id === rowMenu.id) ?? null : null;
  /** 行 ⋯ 菜单与排序菜单互斥复用同一个 Menu 浮层（同一套定位/表面，内联 style 计数不增）。 */
  const menuOpen = sortMenuAnchor !== null || rowMenuEntry !== null;
  const menuAnchor = sortMenuAnchor ?? rowMenu?.anchor ?? null;
  const menuPos = usePopoverPosition({ open: menuOpen, anchor: menuAnchor, gap: 4, margin: 6 });
  const rowMenuVisibleIndex = rowMenuEntry ? visibleDirectory.findIndex((entry) => entry.id === rowMenuEntry.id) : -1;
  const rowMenuCanMoveUp = rowMenuVisibleIndex > 0;
  const rowMenuCanMoveDown = rowMenuVisibleIndex >= 0 && rowMenuVisibleIndex < visibleDirectory.length - 1;

  /** 三栏栅格：够宽 = 左右固定 px + 中栏 minmax(360px,1fr)；过窄 = CSS 固定比例（handle 隐藏）。 */
  const columns = resolveTagColumns(containerWidth, widths);
  const commitWidths = useCallback((next: TagSpaceWidths) => {
    setWidths(next);
    writeLocalStorage(TAG_LAYOUT_STORAGE_KEY, serializeTagLayout(next));
  }, []);
  useEffect(() => {
    const element = colsRef.current;
    if (!element || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      const width = element.getBoundingClientRect().width;
      setContainerWidth(width > 0 ? width : window.innerWidth);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  /** T4① 中栏摘要：当前标签名 + 真实总数（未过滤）+ 最近更新时间（固定全量，不受类型筛选影响）。 */
  const latestUpdatedAt = useMemo(() => {
    const times = [...fullAggregate.docs, ...fullAggregate.quickNotes].map((item) => item.updatedAt).filter((value) => !!value).sort();
    if (times.length > 0) return times[times.length - 1];
    const tagTimes = selectedEntries.map((entry) => entry.updatedAt).filter((value) => !!value).sort();
    return tagTimes.length > 0 ? tagTimes[tagTimes.length - 1] : "";
  }, [fullAggregate, selectedEntries]);
  /** T4② 概览「最近 2–3 条」= 全量聚合按更新时间倒序取前 3（不自动读正文）。 */
  const overviewItems = useMemo(
    () => recentTagAggregateItems(fullAggregate.docs, fullAggregate.quickNotes, 3),
    [fullAggregate],
  );
  /** T4④ 预览头「全部标签」chips：从 documentLinks / quickNotes / directory 派生，不新增存储。 */
  const previewTags = useMemo(() => {
    if (!previewItem) return [];
    return tagIdsOfAggregateItem(previewItem, documentLinks, quickNotes)
      .map((id) => directory.find((entry) => entry.id === id))
      .filter((entry): entry is TagDirectoryEntry => !!entry);
  }, [previewItem, documentLinks, quickNotes, directory]);

  const clearPreview = useCallback(() => {
    previewSeqRef.current += 1;
    setPreviewItem(null);
    setPreviewBody(null);
    setPreviewError(null);
    setPreviewLoading(false);
    setQuickExpanded(false);
  }, []);

  const openPreview = useCallback(async (item: TagAggregateItem) => {
    const seq = ++previewSeqRef.current;
    setPreviewItem(item);
    setPreviewBody(null);
    setPreviewError(null);
    setQuickExpanded(false);
    // 261106 用户验收：文档预览**不内嵌正文**（只显示少量信息，点击 = 打开文档）⇒ 不读正文。
    if (item.kind === "doc") {
      setPreviewLoading(false);
      return;
    }
    setPreviewLoading(true);
    try {
      const body = await onLoadPreview(item);
      if (previewSeqRef.current !== seq) return;
      setPreviewBody(body);
      if (body === null) setPreviewError("正文读取失败或已丢失（可回原空间打开）。");
    } catch (error) {
      if (previewSeqRef.current === seq) setPreviewError(getNativeErrorMessage(error));
    } finally {
      if (previewSeqRef.current === seq) setPreviewLoading(false);
    }
  }, [onLoadPreview]);

  /** 某个选择下的完整聚合条目（filter=all；用于恢复时的预览校验，不受当前筛选影响）。 */
  const fullItemsForSelection = useCallback((tagIds: readonly string[], mode: TagMatchMode): TagAggregateItem[] => {
    const full = buildTagAggregateForTags({ tagIds, mode, documentLinks, notes, quickNotes, filter: "all" });
    return [...full.docs, ...full.quickNotes];
  }, [documentLinks, notes, quickNotes]);

  /**
   * 恢复上次状态（261106 用户验收；T5 多标签兼容）：选中标签 / 匹配方式 / 聚合筛选 / 右栏预览 / 中栏滚动。
   * 数据未就绪（available=false / dataError）时不恢复也不写（防止把降级态写进存储）。
   * 标签已删 ⇒ resolveTagSpaceState 剔除/回落默认；预览条目已不在组合聚合里 ⇒ 只清预览。
   */
  useEffect(() => {
    if (restored) return;
    if (!available || dataError) return;
    const validRestoredIds = restoredState.tagIds.filter((id) => directory.some((entry) => entry.id === id));
    const resolved = resolveTagSpaceState(restoredState, {
      tagIds: directory.map((entry) => entry.id),
      // 校验预览用「当前选择（剔除已删标签后）的完整聚合」（不受当前筛选影响：用户可能是在仅文档下选的小记）。
      items: fullItemsForSelection(validRestoredIds, restoredState.mode),
    });
    if (!sameIds(resolved.tagIds, selectedTagIds)) setSelectedTagIds(resolved.tagIds);
    if (resolved.mode !== matchMode) setMatchMode(resolved.mode);
    if (resolved.filter !== kindFilter) setKindFilter(resolved.filter);
    if (resolved.preview) {
      const item = fullItemsForSelection(resolved.tagIds, resolved.mode).find((candidate) => samePreviewRef(previewRefOf(candidate), resolved.preview));
      if (item) void openPreview(item);
    }
    scrollTopRef.current = resolved.scrollTop;
    setRestored(true);
    if (resolved.scrollTop > 0) {
      // 等中栏渲染出列表后再恢复滚动（不参与状态、不触发重渲染）
      window.setTimeout(() => {
        const element = aggregateRef.current;
        if (element) element.scrollTop = resolved.scrollTop;
      }, 0);
    }
    // fullItemsForSelection 是纯查询函数（依赖已由 directory/documentLinks 覆盖）；恢复只跑一次
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [restored, available, dataError, directory, restoredState, selectedKey, kindFilter, matchMode, openPreview]);

  /** 持久化：恢复完成且数据可用时，把当前状态写回设备本地。 */
  useEffect(() => {
    if (!restored || !available || dataError) return;
    writeTagSpaceState({
      tagIds: selectedTagIds,
      mode: matchMode,
      filter: kindFilter,
      preview: previewItem ? previewRefOf(previewItem) : null,
      scrollTop: scrollTopRef.current,
    });
  }, [restored, available, dataError, selectedTagIds, matchMode, kindFilter, previewItem]);

  /** 中栏滚动位置：滚动不触发重渲染，300ms 合并后连同当前状态一起写存储。 */
  const saveScrollTop = useCallback(() => {
    const element = aggregateRef.current;
    if (!element) return;
    scrollTopRef.current = element.scrollTop;
    if (!restored || !available || dataError) return;
    if (scrollSaveTimerRef.current !== undefined) window.clearTimeout(scrollSaveTimerRef.current);
    scrollSaveTimerRef.current = window.setTimeout(() => {
      writeTagSpaceState({
        tagIds: selectedTagIds,
        mode: matchMode,
        filter: kindFilter,
        preview: previewItem ? previewRefOf(previewItem) : null,
        scrollTop: scrollTopRef.current,
      });
    }, 300);
  }, [restored, available, dataError, selectedTagIds, matchMode, kindFilter, previewItem]);

  useEffect(() => () => {
    if (scrollSaveTimerRef.current !== undefined) window.clearTimeout(scrollSaveTimerRef.current);
  }, []);

  /** 目录变化后（删除/合并/远端同步）选中项失效 ⇒ 剔除已删标签；全没了回到"未选中"。 */
  useEffect(() => {
    if (selectedTagIds.length === 0) return;
    const existing = selectedTagIds.filter((id) => directory.some((entry) => entry.id === id));
    if (existing.length === selectedTagIds.length) return;
    setSelectedTagIds(existing);
    if (existing.length === 0) clearPreview();
  }, [directory, selectedTagIds, clearPreview]);

  /** 预览条目已不在当前选择的全量结果里（删标签/移除关系/合并后）⇒ 回到概览，避免展示已不属于该标签的内容。 */
  useEffect(() => {
    if (!previewItem) return;
    const list = previewItem.kind === "doc" ? fullAggregate.docs : fullAggregate.quickNotes;
    if (!list.some((item) => item.id === previewItem.id)) clearPreview();
  }, [fullAggregate, previewItem, clearPreview]);

  /** 选择范围（标签/匹配方式/类型）变化时退出多选批量态，避免勾选项跨范围残留。 */
  const selectionScopeKey = selectedKey + "\u0001" + matchMode + "\u0001" + kindFilter;
  const lastSelectionScopeRef = useRef(selectionScopeKey);
  useEffect(() => {
    if (lastSelectionScopeRef.current === selectionScopeKey) return;
    lastSelectionScopeRef.current = selectionScopeKey;
    setSelectionMode(false);
    setSelectedKeys(new Set());
    setTagPickerAnchor(null);
  }, [selectionScopeKey]);

  /** 行多选集合随聚合刷新裁剪（批量移除/添加后已消失的行不再算选中）。 */
  useEffect(() => {
    setSelectedKeys((prev) => {
      if (prev.size === 0) return prev;
      let changed = false;
      const next = new Set<string>();
      for (const key of prev) {
        if (visibleItemKeySet.has(key)) next.add(key);
        else changed = true;
      }
      return changed ? next : prev;
    });
  }, [visibleItemKeySet]);

  /** T4③ 预览打开后：↑/↓（及 Home/End）跨文档/小记两组连续切换预览，并让对应行聚焦/滚动到可见。 */
  useEffect(() => {
    if (!previewItem) return;
    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing) return;
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      if (event.key !== "ArrowDown" && event.key !== "ArrowUp" && event.key !== "Home" && event.key !== "End") return;
      const target = event.target;
      if (target instanceof Element && target.closest("input, textarea, select, [contenteditable='true'], .tags-dir, dialog, [role='dialog'], [data-context-menu]")) return;
      const list = [...aggregate.docs, ...aggregate.quickNotes];
      const index = list.findIndex((item) => itemKey(item) === itemKey(previewItem));
      if (index < 0) return;
      const nextIndex = event.key === "ArrowDown" ? index + 1 : event.key === "ArrowUp" ? index - 1 : event.key === "Home" ? 0 : list.length - 1;
      if (nextIndex === index || nextIndex < 0 || nextIndex >= list.length) return;
      event.preventDefault();
      const next = list[nextIndex];
      setReturnFocus(previewRefOf(next));
      void openPreview(next);
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [previewItem, aggregate, openPreview]);

  /** T7 键盘重排后把焦点还给被移动的那一行（目录重排后行会换位置）。 */
  useEffect(() => {
    if (!dirFocusId) return;
    const row = dirListRef.current?.querySelector<HTMLElement>('.tags-dir__row[data-tag-id="' + dirFocusId + '"]');
    const target = row?.querySelector<HTMLButtonElement>(".tags-dir__select");
    if (target) {
      target.focus();
      setDirFocusId(null);
    }
  }, [dirFocusId, visibleDirectory]);

  const run = useCallback(async (action: () => Promise<void>) => {
    setBusy(true);
    try {
      await action();
    } catch (error) {
      onError(getNativeErrorMessage(error));
    } finally {
      setBusy(false);
    }
  }, [onError]);

  const reload = useCallback(async () => {
    setReloading(true);
    try { await onReload(); } catch (error) { onError(getNativeErrorMessage(error)); } finally { setReloading(false); }
  }, [onReload, onError]);

  const changeDirSort = useCallback((next: TagDirectorySort) => {
    setDirSort(next);
    writeLocalStorage(TAG_DIRECTORY_SORT_STORAGE_KEY, next);
  }, []);

  /** 旧单标签选中入口（新建后自动选中用；保留原名供接线护栏钉住）。 */
  const setSelectedTagId = useCallback((id: string | null) => {
    setSelectedTagIds(id ? [id] : []);
  }, []);

  /** 新建标签（弹窗提交）：创建（目录唯一来源）→ reload → 自动选中新标签；失败在弹窗内显示且不关闭。 */
  const createTag = useCallback(async (name: string) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    setBusy(true);
    setCreateError(null);
    try {
      const id = await onCreateTag(trimmed);
      setCreating(false);
      await onReload();
      if (id) {
        clearPreview();
        setSelectedTagId(id);
      }
    } catch (error) {
      setCreateError(getNativeErrorMessage(error));
      onError(getNativeErrorMessage(error));
    } finally {
      setBusy(false);
    }
  }, [onCreateTag, onReload, onError, clearPreview, setSelectedTagId]);

  const startCreating = useCallback(() => {
    setRowMenu(null);
    setCreateError(null);
    setCreating(true);
  }, []);

  const impactOfEntry = useCallback((entry: TagDirectoryEntry): TagMergeImpact => ({
    docCount: entry.docCount,
    quickNoteCount: entry.quickNoteCount,
  }), []);

  /**
   * 行内改名（T2）：先对当前目录做归一化重名检测；
   * 命中 ⇒ 询问「合并到已有标签「X」？」或「换个名字」；确认走与合并完全相同的写通道。
   * 不命中 ⇒ 正常改名；后端唯一性/非法名报错继续走 onError 兜底。
   */
  const saveRename = useCallback(async (entry: TagDirectoryEntry) => {
    const raw = editName.trim();
    if (!raw || raw === entry.name) { setEditingId(null); return; }
    const normalized = normalizedTagName(raw);
    const clash = normalized
      ? directory.find((candidate) => candidate.id !== entry.id && normalizedTagName(candidate.name) === normalized) ?? null
      : null;
    if (clash) {
      const ok = await confirm(renameTagConflictConfirmOptions(entry.name, clash.name, impactOfEntry(entry)));
      // 取消 = 换个名字：保留编辑态与原输入（用户可直接改），不静默合并。
      if (!ok) return;
      setEditingId(null);
      await run(async () => {
        await onMergeTag(entry.id, clash.id);
        setSelectedTagIds((current) => replaceTagSelection(current, entry.id, clash.id));
        await onReload();
        notify(tagNotice.merged(entry.name, clash.name));
      });
      return;
    }
    setEditingId(null);
    await run(async () => {
      await onRenameTag(entry.id, raw);
      await onReload();
      notify(tagNotice.renamed(raw));
    });
  }, [editName, directory, confirm, impactOfEntry, run, onMergeTag, onRenameTag, onReload, notify]);

  const removeTag = useCallback(async (entry: TagDirectoryEntry) => {
    const ok = await confirm(deleteTagConfirmOptions(entry.name, impactOfEntry(entry)));
    if (!ok) return;
    await run(async () => {
      await onDeleteTag(entry.id);
      setSelectedTagIds((current) => current.filter((id) => id !== entry.id));
      await onReload();
      notify(tagNotice.deleted(entry.name));
    });
  }, [confirm, impactOfEntry, run, onDeleteTag, onReload, notify]);

  /** 目录 ⋯「合并到…」：选中目标后先确认（源/目标/影响面/不可撤销），确认后走合并写通道。 */
  const mergeInto = useCallback(async (target: TagDirectoryEntry) => {
    if (!mergeSource || mergeSource.id === target.id) { setMergeSource(null); return; }
    const source = mergeSource;
    setMergeSource(null);
    const ok = await confirm(mergeTagConfirmOptions(source.name, target.name, impactOfEntry(source)));
    if (!ok) return;
    await run(async () => {
      await onMergeTag(source.id, target.id);
      setSelectedTagIds((current) => replaceTagSelection(current, source.id, target.id));
      await onReload();
      notify(tagNotice.merged(source.name, target.name));
    });
  }, [mergeSource, confirm, impactOfEntry, run, onMergeTag, onReload, notify]);

  /** 拖拽排序（仅默认/手动排序可用）：走既有 onReorderTags 写 sort_order；切换为手动展示以免拖完被默认排序弹回。 */
  const drop = useCallback(async (targetId: string) => {
    const source = dragId;
    setDragId(null);
    if (!source || source === targetId || !canReorder) return;
    const ids = sortedDirectory.map((entry) => entry.id);
    const next = moveTagOrder(ids, source, targetId, "before");
    if (next.join("\u0000") === ids.join("\u0000")) return;
    await run(async () => {
      await onReorderTags(next);
      changeDirSort("manual");
      await onReload();
    });
  }, [dragId, canReorder, sortedDirectory, run, onReorderTags, changeDirSort, onReload]);

  /** T7 键盘重排（⌥↑↓ 或行菜单上移/下移）：在可见目录顺序里与相邻行换位，写回完整顺序。 */
  const moveTagByKeyboard = useCallback(async (entry: TagDirectoryEntry, direction: -1 | 1) => {
    if (!canReorder) return;
    const visibleIndex = visibleDirectory.findIndex((item) => item.id === entry.id);
    const neighbor = visibleIndex >= 0 ? visibleDirectory[visibleIndex + direction] : undefined;
    if (!neighbor) return;
    const order = sortedDirectory.map((item) => item.id);
    const next = moveTagOrder(order, entry.id, neighbor.id, direction < 0 ? "before" : "after");
    if (next.join("\u0000") === order.join("\u0000")) return;
    setDirFocusId(entry.id);
    await run(async () => {
      await onReorderTags(next);
      changeDirSort("manual");
      await onReload();
    });
  }, [canReorder, visibleDirectory, sortedDirectory, run, onReorderTags, changeDirSort, onReload]);

  /**
   * T3/T7 恢复默认顺序：只清本机手动排序（设备本地排序偏好回默认）+ 若接入 onResetTagOrder 则清后端
   * device_state 手动标记（App/主进程接线，见最终报告）。**不写 sort_order / manual_order**：未接线时只回到
   * 「新的在前」展示（默认视图按 createdAt DESC 排序，视觉即默认顺序），不调用 onReorderTags。
   */
  const resetDirectoryOrder = useCallback(async () => {
    const ok = await confirm(RESET_TAG_ORDER_CONFIRM);
    if (!ok) return;
    await run(async () => {
      if (onResetTagOrder) await onResetTagOrder();
      changeDirSort("default");
      await onReload();
      notify(tagNotice.resetOrder());
    });
  }, [confirm, run, onResetTagOrder, changeDirSort, onReload, notify]);

  /** 行内 ⋯ 菜单上移/下移（与 ⌥↑↓ 同一处理路径）。 */
  const moveTagByMenu = useCallback((entry: TagDirectoryEntry, direction: -1 | 1) => {
    void moveTagByKeyboard(entry, direction);
  }, [moveTagByKeyboard]);

  /** T2 合并：目录/改名撞名/管理弹窗完成后统一轻提示（由调用方触发 notify）。 */

  /** T5 多标签：普通点击=单选（现状）；⌘/Ctrl 点击=累加/取消。任何切换都回到概览。 */
  const chooseTag = useCallback((entry: TagDirectoryEntry, additive: boolean) => {
    const current = selectedTagIds;
    const next = additive
      ? (current.includes(entry.id) ? current.filter((id) => id !== entry.id) : [...current, entry.id])
      : [entry.id];
    if (sameIds(current, next)) return;
    setSelectedTagIds(next);
    clearPreview();
  }, [selectedTagIds, clearPreview]);

  const toggleTagFromChip = useCallback((tagId: string) => {
    const next = selectedTagIds.filter((id) => id !== tagId);
    if (next.length === selectedTagIds.length) return;
    setSelectedTagIds(next);
    clearPreview();
  }, [selectedTagIds, clearPreview]);

  const clearTagSelection = useCallback(() => {
    if (selectedTagIds.length === 0) return;
    setSelectedTagIds([]);
    clearPreview();
  }, [selectedTagIds, clearPreview]);

  const changeMatchMode = useCallback((mode: TagMatchMode) => {
    if (mode === matchMode) return;
    setMatchMode(mode);
    clearPreview();
  }, [matchMode, clearPreview]);

  const changeKindFilter = useCallback((next: TagAggregateKindFilter) => {
    if (next === kindFilter) return;
    setKindFilter(next);
    clearPreview();
  }, [kindFilter, clearPreview]);

  /**
   * T4④ 预览头标签 chip 点击：跳到对应标签；该条仍在目标标签下则保留预览，否则回到概览。
   * 单选目标（跳转语义），切换前用目标标签完整聚合校验成员关系。
   */
  const jumpToTag = useCallback((tagId: string) => {
    const target = directory.find((entry) => entry.id === tagId);
    if (!target) return;
    const currentItem = previewItem;
    const targetFull = buildTagAggregateForTags({ tagIds: [tagId], mode: "and", documentLinks, notes, quickNotes, filter: "all" });
    const stillThere = currentItem
      ? [...targetFull.docs, ...targetFull.quickNotes].some((item) => item.kind === currentItem.kind && item.id === currentItem.id)
      : false;
    if (!sameIds(selectedTagIds, [tagId])) setSelectedTagIds([tagId]);
    if (!stillThere) clearPreview();
  }, [directory, previewItem, documentLinks, notes, quickNotes, selectedTagIds, clearPreview]);

  /** T7 未使用标签批量删除：复用删除确认口径（只移除标签，不删文档与小记）。 */
  const removeUnusedTags = useCallback(async () => {
    const targets = unusedEntries;
    if (targets.length === 0) return;
    const ok = await confirm(deleteUnusedTagsConfirmOptions(targets.length));
    if (!ok) return;
    await run(async () => {
      for (const entry of targets) await onDeleteTag(entry.id);
      setSelectedTagIds((current) => current.filter((id) => !targets.some((entry) => entry.id === id)));
      await onReload();
      notify(tagNotice.unusedDeleted(targets.length));
    });
  }, [unusedEntries, confirm, run, onDeleteTag, onReload, notify]);

  /** T7 未使用标签批量合并：选定目标后确认，把其余未使用标签逐个合并进去（复用 onMergeTag）。 */
  const mergeUnusedInto = useCallback(async (target: TagDirectoryEntry) => {
    setUnusedMergeOpen(false);
    const sources = unusedEntries.filter((entry) => entry.id !== target.id);
    if (sources.length === 0) return;
    const ok = await confirm(mergeUnusedTagsConfirmOptions(sources.length, target.name));
    if (!ok) return;
    const sourceIds = new Set(sources.map((entry) => entry.id));
    await run(async () => {
      for (const source of sources) await onMergeTag(source.id, target.id);
      setSelectedTagIds((current) => {
        const next: string[] = [];
        for (const id of current) {
          const mapped = sourceIds.has(id) ? target.id : id;
          if (!next.includes(mapped)) next.push(mapped);
        }
        return next;
      });
      await onReload();
      notify(tagNotice.unusedMerged(sources.length, target.name));
    });
  }, [unusedEntries, confirm, run, onMergeTag, onReload, notify]);

  /** 目录行键盘：⌥↑ / ⌥↓ 移动标签（与行菜单上移/下移同一路径）；文本输入内不劫持。 */
  const handleDirRowKeyDown = useCallback((event: ReactKeyboardEvent<HTMLDivElement>, entry: TagDirectoryEntry) => {
    if (event.defaultPrevented || event.nativeEvent.isComposing) return;
    if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
    const target = event.target as HTMLElement | null;
    if (target && target.closest("input, textarea, select, [contenteditable='true']")) return;
    if (editingId === entry.id) return;
    event.preventDefault();
    event.stopPropagation();
    void moveTagByKeyboard(entry, event.key === "ArrowUp" ? -1 : 1);
  }, [editingId, moveTagByKeyboard]);

  /** 「移除该标签」= 取消这一条与该标签的关系（可逆、无二次确认），成功后刷新目录/聚合。 */
  const removeTagFromItem = useCallback(async (item: TagAggregateItem) => {
    const tagId = selectedTagId;
    if (!tagId) return;
    const key = itemKey(item);
    setRemovingKey(key);
    try {
      await onRemoveTagFromItem(item, tagId);
      // 这一条可能已不在当前标签下 ⇒ 预览随之关闭，避免展示已移除的内容。
      if (previewItem && previewItem.kind === item.kind && previewItem.id === item.id) {
        clearPreview();
      }
      await onReload();
      notify(tagNotice.removedTag(selected?.name ?? ""));
    } catch (error) {
      onError(getNativeErrorMessage(error));
    } finally {
      setRemovingKey(null);
    }
  }, [selectedTagId, onRemoveTagFromItem, previewItem, clearPreview, onReload, onError, notify, selected]);

  const exitSelectionMode = useCallback(() => {
    setSelectionMode(false);
    setSelectedKeys(new Set());
    setTagPickerAnchor(null);
  }, []);

  /** 当前结果清空（批量移除最后一批/切筛选后已退出）时别把选择模式悬空。 */
  useEffect(() => {
    if (selectionMode && aggregate.total === 0) exitSelectionMode();
  }, [selectionMode, aggregate.total, exitSelectionMode]);

  const toggleSelectionMode = useCallback(() => {
    if (selectionMode) exitSelectionMode();
    else setSelectionMode(true);
  }, [selectionMode, exitSelectionMode]);

  const toggleItemSelection = useCallback((item: TagAggregateItem) => {
    const key = itemKey(item);
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }, []);

  const toggleSelectAll = useCallback(() => {
    if (allVisibleSelected) setSelectedKeys(new Set());
    else setSelectedKeys(new Set(visibleItems.map(itemKey)));
  }, [allVisibleSelected, visibleItems]);

  /**
   * T6 批量移除当前标签（多标签选择时移除全部已选标签）：
   * 复用既有 onRemoveTagFromItem；多标签分轮执行，每轮后 reload 并用 callbacksRef 取到最新回调，
   * 避免同一篇内容连续写时读到旧关系快照；最后刷新目录/聚合，尽量保持选中标签与滚动位置。
   */
  const batchRemoveSelected = useCallback(async () => {
    const items = selectedItems;
    const tagIds = selectedTagIds;
    if (items.length === 0 || tagIds.length === 0) return;
    const names = selectedEntries.map((entry) => entry.name);
    setBatchBusy(true);
    try {
      for (let index = 0; index < tagIds.length; index += 1) {
        const tagId = tagIds[index];
        for (const item of items) await callbacksRef.current.onRemoveTagFromItem(item, tagId);
        if (index < tagIds.length - 1) {
          await callbacksRef.current.onReload();
          await new Promise<void>((resolve) => { window.setTimeout(resolve, 0); });
        }
      }
      await callbacksRef.current.onReload();
      setSelectedKeys(new Set());
      callbacksRef.current.onNotify?.(tagNotice.batchRemoved(items.length, names));
    } catch (error) {
      onError(getNativeErrorMessage(error));
    } finally {
      setBatchBusy(false);
    }
  }, [selectedItems, selectedTagIds, selectedEntries, onError]);

  /** 批量添加器选中集 = 当前选中条目都带的标签（用于选择器勾选态）。 */
  const commonSelectedTagIds = useMemo(() => {
    if (selectedItems.length === 0) return [];
    const sets = selectedItems.map((item) => new Set(tagIdsOfAggregateItem(item, documentLinks, quickNotes)));
    const first = sets[0];
    return [...first].filter((id) => sets.every((set) => set.has(id)));
  }, [selectedItems, documentLinks, quickNotes]);

  /**
   * T6 批量标签选择器（复用统一 QuickNoteTagPicker）：
   * 勾选 = 给所有选中条目补该标签（onAddTagToItem）；取消勾选 = 从所有选中条目移除该标签（onRemoveTagFromItem）。
   * 每次只改一个标签；写后 reload，目录/聚合/选择器勾选态同步刷新。
   */
  const applyBatchTagToggle = useCallback(async (tagId: string, checked: boolean) => {
    const items = selectedItems;
    if (items.length === 0) return;
    const tag = directory.find((entry) => entry.id === tagId);
    const tagName = tag?.name ?? "";
    setBatchBusy(true);
    try {
      let changed = 0;
      if (checked) {
        const addTag = callbacksRef.current.onAddTagToItem;
        if (!addTag) {
          onError("当前版本暂不支持批量添加标签");
          return;
        }
        for (const item of items) {
          if (tagIdsOfAggregateItem(item, documentLinks, quickNotes).includes(tagId)) continue;
          await addTag(item, tagId);
          changed += 1;
        }
        await callbacksRef.current.onReload();
        if (changed > 0) callbacksRef.current.onNotify?.(tagNotice.batchAdded(changed, tagName));
      } else {
        for (const item of items) {
          if (!tagIdsOfAggregateItem(item, documentLinks, quickNotes).includes(tagId)) continue;
          await callbacksRef.current.onRemoveTagFromItem(item, tagId);
          changed += 1;
        }
        await callbacksRef.current.onReload();
        if (changed > 0) callbacksRef.current.onNotify?.(tagNotice.batchRemoved(changed, [tagName]));
      }
    } catch (error) {
      onError(getNativeErrorMessage(error));
    } finally {
      setBatchBusy(false);
    }
  }, [selectedItems, directory, documentLinks, quickNotes, onError]);

  const directoryEmpty = directory.length === 0;
  const emptySelectionText = selectedEntries.length >= 2
    ? (matchMode === "and" ? "没有同时满足所选标签的内容。" : "所选标签下暂无内容。")
    : "该标签下暂无内容。";
  let aggregateBody: ReactNode;
  if (!available) {
    aggregateBody = <p className="tags-empty" role="status">标签数据暂不可用：请升级到支持文档标签的版本。</p>;
  } else if (dataError) {
    aggregateBody = <p className="tags-empty" role="status">{dataError}</p>;
  } else if (directoryEmpty) {
    aggregateBody = <p className="tags-empty" role="status">还没有标签。新建一个标签，或在文档属性/右键菜单里设置标签。</p>;
  } else if (!hasSelection) {
    aggregateBody = <p className="tags-empty" role="status">从左侧选择一个标签，查看它下面的文档与小记。</p>;
  } else if (fullAggregate.total === 0) {
    aggregateBody = (
      <div className="tags-aggregate__empty-result">
        <p className="tags-empty" role="status">{emptySelectionText}</p>
        {selectedEntries.length >= 2 && matchMode === "and" && (
          <button type="button" className="ln-btn ln-btn--secondary ln-btn--compact" onClick={() => changeMatchMode("or")}>改用「任一满足」</button>
        )}
      </div>
    );
  } else if (aggregate.total === 0) {
    // T1：类型筛选只影响下方列表；真实总数 > 0 但当前类型为空 ⇒ 空结果 + 清除筛选入口。
    aggregateBody = (
      <div className="tags-aggregate__empty-result">
        <p className="tags-empty" role="status">当前筛选下没有{kindFilter === "doc" ? "文档" : "小记"}。</p>
        <button type="button" className="ln-btn ln-btn--secondary ln-btn--compact" onClick={() => changeKindFilter("all")}>查看全部内容</button>
      </div>
    );
  } else {
    aggregateBody = (
      <div className="tags-aggregate__groups">
        {aggregate.docs.length > 0 && <TagResultGroup items={aggregate.docs} label="文档"
          icon={<FileText size={14} aria-hidden="true" />} scrollRef={aggregateRef}
          previewOpen={previewItem !== null}
          returnFocusId={returnFocus?.kind === "doc" ? returnFocus.id : null}
          onFocusReturned={clearReturnFocus} renderItem={renderAggregateRow} />}
        {aggregate.quickNotes.length > 0 && <TagResultGroup items={aggregate.quickNotes} label="小记"
          icon={<StickyNote size={14} aria-hidden="true" />} scrollRef={aggregateRef}
          previewOpen={previewItem !== null}
          returnFocusId={returnFocus?.kind === "quickNote" ? returnFocus.id : null}
          onFocusReturned={clearReturnFocus} renderItem={renderAggregateRow} />}
      </div>
    );
  }

  function renderAggregateRow(item: TagAggregateItem) {
    const selectedRow = previewItem?.kind === item.kind && previewItem.id === item.id;
    const key = itemKey(item);
    const checked = selectedKeys.has(key);
    const docKind = item.kind === "doc" ? (item.docKind ?? "doc") : undefined;
    return (
      <div className={"ln-row tags-aggregate__row" + (selectedRow ? " is-selected" : "") + (checked ? " is-checked" : "")}
        title={item.title} data-item-kind={item.kind} data-doc-kind={docKind}>
        {selectionMode && (
          <button type="button" role="checkbox" aria-checked={checked} aria-label={"选择 " + item.title}
            className={"ln-check tags-aggregate__check" + (checked ? " is-on" : "")}
            onClick={() => toggleItemSelection(item)}>{checked && <Check size={13} aria-hidden="true" />}</button>
        )}
        <button type="button" className="ln-row__main ln-row__main--row tags-aggregate__open"
          onClick={() => { if (selectionMode) toggleItemSelection(item); else void openPreview(item); }}>
          {item.kind === "doc" ? docKindIcon(item.docKind) : <StickyNote size={14} aria-hidden="true" />}
          <span className="ln-ellipsis tags-aggregate__row-title">{item.title}</span>
          <time className="tags-aggregate__row-time" dateTime={item.updatedAt} title={formatUpdated(item.updatedAt)}>{formatTagUpdatedTime(item.updatedAt)}</time>
        </button>
        {/* 「移除该标签」= 可逆动作（不删标签、无二次确认）；行悬停/键盘聚焦可见。多标签/选择模式下用批量条移除 */}
        {selected && !selectionMode && (
          <button type="button" className="ln-iconbtn ln-iconbtn--compact tags-aggregate__remove"
            aria-label={"移除标签 " + (selected?.name ?? "")} title="移除该标签"
            disabled={removingKey === key}
            onClick={() => void removeTagFromItem(item)}><X size={12} /></button>
        )}
      </div>
    );
  }

  const previewEmpty = !previewItem;

  return (
    <section className="tags-space" aria-label="标签" data-tags-space={active ? "active" : "idle"}>
      <div className={"tags-space__cols" + (columns.mode === "fallback" ? " is-fallback" : "")} ref={colsRef}
        style={columns.templateColumns ? { gridTemplateColumns: columns.templateColumns } : undefined}>
        {/* 左栏 = 空间头（261231 六空间统一：图标 + 名称 + 计数）+ 新建/管理/刷新。 */}
        <div className="tags-dir-pane">
        <SpaceHeader glyph="tags" name="标签" meta={directory.length} className="tags-dir__head">
          {available && (
            <button type="button" className="ln-iconbtn ln-iconbtn--compact ln-iconbtn--accent" aria-label="新建标签" title="新建标签" disabled={busy}
              onClick={startCreating}><Plus size={14} aria-hidden="true" /></button>
          )}
          {available && (
            <button type="button" className="ln-iconbtn ln-iconbtn--compact ln-iconbtn--accent" aria-label="标签管理" title="标签管理"
              onClick={() => setTagManagerOpen(true)}><Tags size={14} aria-hidden="true" /></button>
          )}
          <button type="button" className="ln-iconbtn ln-iconbtn--compact ln-iconbtn--accent" aria-label="刷新标签" title="刷新标签" disabled={reloading}
            onClick={() => void reload()}><RefreshCw size={14} className={reloading ? "spin" : undefined} aria-hidden="true" /></button>
        </SpaceHeader>
        <div className="tags-dir" role="listbox" aria-label="标签目录" aria-multiselectable="true" ref={dirListRef}>
          {directoryEmpty
            ? (creating ? null : (
              <div className="tags-dir__empty">
                <p className="tags-empty tags-empty--inset" role="status">
                  {available ? "还没有标签。新建一个标签，或在文档属性/右键菜单里设置标签。" : "标签目录暂不可用。"}
                </p>
                {available && (
                  <button type="button" className="ln-btn ln-btn--secondary" aria-label="新建标签" disabled={busy} onClick={startCreating}>
                    <Plus size={13} aria-hidden="true" />新建标签
                  </button>
                )}
              </div>
            ))
            : (
              <>
                {/* T3 目录工具行：搜索（n / N、可清除）+ 排序（纯展示视图，不写 sort_order）+ 未使用筛选 */}
                <div className="tags-dir__tools">
                  <div className="ln-input ln-input--search tags-dir__search">
                    <Search size={13} className="ln-input__icon" aria-hidden="true" />
                    <input
                      className="ln-input__field"
                      value={dirQuery}
                      onChange={(event) => setDirQuery(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === "Escape" && !event.nativeEvent.isComposing) {
                          event.preventDefault();
                          setDirQuery("");
                        }
                      }}
                      placeholder="搜索标签"
                      aria-label="搜索标签"
                    />
                    {dirQuery && (
                      <button type="button" className="ln-iconbtn ln-iconbtn--compact" aria-label="清除搜索" title="清除搜索" onClick={() => setDirQuery("")}>
                        <X size={12} aria-hidden="true" />
                      </button>
                    )}
                  </div>
                  <span className="tags-dir__search-count" aria-live="polite">{visibleDirectory.length} / {directory.length}</span>
                  <button type="button"
                    className={"ln-iconbtn ln-iconbtn--compact tags-dir__sort" + (sortMenuAnchor ? " is-active" : "")}
                    aria-label="排序标签" title={"排序：" + sortLabel} aria-haspopup="menu" aria-expanded={sortMenuAnchor !== null}
                    onClick={(event) => {
                      const anchor = event.currentTarget;
                      setRowMenu(null);
                      setSortMenuAnchor((current) => current ? null : anchor);
                    }}><ArrowUpDown size={14} aria-hidden="true" /></button>
                </div>
                <div className="tags-dir__filters">
                  <button type="button" className={"ln-chip ln-chip--compact" + (unusedOnly ? " is-selected" : "")}
                    aria-pressed={unusedOnly} onClick={() => setUnusedOnly((value) => !value)}>
                    <span>未使用</span><span className="ln-chip__count">{unusedEntries.length}</span>
                  </button>
                  {dragDisabledHint && <span className="tags-dir__hint">{dragDisabledHint}</span>}
                </div>
                {unusedOnly && unusedEntries.length > 0 && (
                  <div className="tags-dir__unused-bar" role="group" aria-label="未使用标签整理">
                    <span className="tags-dir__unused-count">未使用 {unusedEntries.length} 个</span>
                    <button type="button" className="ln-btn ln-btn--ghost ln-btn--compact" disabled={busy || directory.length < 2}
                      onClick={() => setUnusedMergeOpen(true)}>合并到…</button>
                    <button type="button" className="ln-btn ln-btn--ghost ln-btn--compact tags-dir__danger" disabled={busy}
                      onClick={() => void removeUnusedTags()}>删除未使用</button>
                  </div>
                )}
                {visibleDirectory.length === 0 ? (
                  <div className="tags-dir__empty">
                    <p className="tags-empty tags-empty--inset" role="status">
                      {dirQuery.trim()
                        ? (unusedOnly ? "没有匹配的未使用标签。" : "没有匹配的标签。")
                        : "没有未使用的标签。"}
                    </p>
                    <div className="tags-dir__empty-actions">
                      {dirQuery && (
                        <button type="button" className="ln-btn ln-btn--secondary ln-btn--compact" onClick={() => setDirQuery("")}>清除搜索</button>
                      )}
                      {unusedOnly && (
                        <button type="button" className="ln-btn ln-btn--secondary ln-btn--compact" onClick={() => setUnusedOnly(false)}>显示全部标签</button>
                      )}
                    </div>
                  </div>
                ) : visibleDirectory.map((entry) => (
                  <div key={entry.id} role="option" aria-selected={selectedTagIds.includes(entry.id)} data-tag-id={entry.id}
                    className={"ln-row tags-dir__row" + (selectedTagIds.includes(entry.id) ? " is-selected" : "") + (dragId === entry.id ? " is-dragging" : "")}
                    draggable={!busy && editingId !== entry.id && canReorder}
                    onDragStart={() => { if (canReorder) setDragId(entry.id); }}
                    onDragOver={(event) => { if (canReorder) event.preventDefault(); }}
                    onDrop={() => { if (canReorder) void drop(entry.id); }}
                    onKeyDown={(event) => handleDirRowKeyDown(event, entry)}>
                    <span className="tags-dir__grip" aria-hidden="true"><GripVertical size={12} /></span>
                    {editingId === entry.id ? (
                      <InlineRenameInput className="ln-input__field tags-dir__rename" value={editName} autoFocus
                        ariaLabel={"重命名标签 " + entry.name} emptyPolicy="reject"
                        onChange={setEditName} onCommit={() => void saveRename(entry)} onCancel={() => setEditingId(null)} />
                    ) : (
                      // 261224 用户：左行也显示关联数（文档+小记总数）；更新时间仍只在选中后的中栏摘要展示。
                      // T5：普通点击 = 单选；⌘/Ctrl 点击 = 累加/取消（多标签 AND/OR 浏览）。
                      <button type="button" className="ln-row__main ln-row__main--row tags-dir__select"
                        onClick={(event) => chooseTag(entry, event.metaKey || event.ctrlKey)} title={entry.name}>
                        <span className="ln-ellipsis tags-dir__name">{entry.name}</span>
                      </button>
                    )}
                    <span className="tags-dir__counts" aria-label={`${tagAssociationCount(entry)} 个关联`} title={`${entry.docCount} 篇文档、${entry.quickNoteCount} 条小记`}>({tagAssociationCount(entry)})</span>
                    {editingId === entry.id ? (
                      <button type="button" className="ln-iconbtn ln-iconbtn--compact" aria-label="保存名称" onClick={() => void saveRename(entry)}><Check size={13} /></button>
                    ) : (
                      // 固定可见的行操作入口（不再只在 hover 出现；键盘可聚焦、aria-haspopup/expanded 齐全）
                      <button type="button" className={"ln-iconbtn ln-iconbtn--compact tags-dir__more" + (rowMenu?.id === entry.id ? " is-active" : "")}
                        aria-label={"标签操作 " + entry.name} title="标签操作" aria-haspopup="menu" aria-expanded={rowMenu?.id === entry.id}
                        disabled={busy}
                        onClick={(event) => {
                          const anchor = event.currentTarget;
                          setSortMenuAnchor(null);
                          setRowMenu((current) => current?.id === entry.id ? null : { id: entry.id, anchor });
                        }}><MoreVertical size={14} /></button>
                    )}
                  </div>
                ))}
              </>
            )}
        </div>
        </div>
        <SplitHandle
          ariaLabel="调整标签目录宽度"
          className="tags-split tags-split--dir"
          containerRef={colsRef}
          width={columns.dir}
          minWidth={TAG_DIR_MIN}
          maxWidth={TAG_DIR_MAX}
          // 261224 报「左栏拖不动」：右预览拖宽后 left clamp 上界=213 已贴顶。拖任一侧改为
          // 先保证另一侧 ≥ 最小值，仍不够就让另一侧让位（中栏始终 ≥270）——不会卡死在边界。
          softClamp={(next) => clampTagDirWidth(next, containerWidth, TAG_PREVIEW_MIN)}
          onPreview={(next) => setWidths((current) => {
            const dir = clampTagDirWidth(next, containerWidth, TAG_PREVIEW_MIN);
            return { ...current, dir, preview: clampTagPreviewWidth(current.preview, containerWidth, dir) };
          })}
          onCommit={(next) => commitWidths({ ...widthsRef.current, dir: next ?? TAG_DIR_DEFAULT })}
        />
        <div className="tags-aggregate" aria-label="标签内容" ref={aggregateRef} onScroll={saveScrollTop}>
          {/* T5 多标签：已选标签 chips + 同时满足/任一满足 + 清除（选中少于 2 个时保持现状，不显示） */}
          {selectedEntries.length >= 2 && (
            <div className="tags-aggregate__multi" role="group" aria-label="多标签筛选">
              <div className="tags-aggregate__multi-chips">
                {selectedEntries.map((entry) => (
                  <span key={entry.id} className="ln-chip ln-chip--compact ln-chip--static tags-aggregate__multi-chip">
                    <span className="ln-ellipsis">{entry.name}</span>
                    <button type="button" className="tags-aggregate__chip-remove" aria-label={"取消选择标签 " + entry.name} title="取消选择"
                      onClick={() => toggleTagFromChip(entry.id)}><X size={11} aria-hidden="true" /></button>
                  </span>
                ))}
              </div>
              <div className="tags-aggregate__multi-mode" role="group" aria-label="多标签匹配方式">
                <button type="button" className={"ln-chip ln-chip--compact" + (matchMode === "and" ? " is-selected" : "")}
                  aria-pressed={matchMode === "and"} onClick={() => changeMatchMode("and")}>同时满足</button>
                <button type="button" className={"ln-chip ln-chip--compact" + (matchMode === "or" ? " is-selected" : "")}
                  aria-pressed={matchMode === "or"} onClick={() => changeMatchMode("or")}>任一满足</button>
              </div>
              <button type="button" className="ln-btn ln-btn--ghost ln-btn--compact tags-aggregate__clear-btn" onClick={clearTagSelection}>清除</button>
            </div>
          )}
          <div className="ln-tabs tags-aggregate__tabs" role="tablist" aria-label="内容类型">
            {KIND_TABS.map((tab) => {
              // T1：类型 tab 用未过滤总数标注（全部 n / 仅文档 a / 仅小记 b）
              const count = tab.id === "all" ? fullAggregate.total : tab.id === "doc" ? fullAggregate.docs.length : fullAggregate.quickNotes.length;
              return (
                <button key={tab.id} type="button" role="tab" aria-selected={kindFilter === tab.id}
                  className={"ln-tabs__item" + (kindFilter === tab.id ? " is-active" : "")}
                  onClick={() => changeKindFilter(tab.id)}>{tab.label}<span className="ln-tabs__count">{count}</span></button>
              );
            })}
          </div>
          {hasSelection && (
            <div className="tags-aggregate__hint">
              <span className="tags-aggregate__hint-tag">{selectedNamesText}</span>
              <span className="tags-aggregate__hint-main">共 {fullAggregate.docs.length} 篇文档、{fullAggregate.quickNotes.length} 条小记，当前显示 {aggregate.total} 条</span>
              <span className="tags-aggregate__hint-meta">
                按更新时间倒序{latestUpdatedAt ? "，更新于 " + formatTagUpdatedTime(latestUpdatedAt) : ""}
              </span>
              {aggregate.total > 0 && (
                <button type="button" className="ln-btn ln-btn--ghost ln-btn--compact tags-aggregate__select-toggle"
                  aria-pressed={selectionMode} onClick={toggleSelectionMode}>
                  <ListChecks size={13} aria-hidden="true" />{selectionMode ? "完成" : "选择"}
                </button>
              )}
            </div>
          )}
          {/* T6 多选批量条：全选当前结果 / 移除当前标签 / 添加标签…（不改正文，只改关系） */}
          {selectionMode && hasSelection && aggregate.total > 0 && (
            <div className="tags-aggregate__batch" role="group" aria-label="批量操作">
              <button type="button" className={"ln-check" + (allVisibleSelected ? " is-on" : "")} role="checkbox"
                aria-checked={allVisibleSelected} aria-label="全选当前结果" onClick={toggleSelectAll}>
                {allVisibleSelected && <Check size={13} aria-hidden="true" />}
              </button>
              <span className="tags-aggregate__batch-count">已选 {selectedItems.length} 项</span>
              <button type="button" className="ln-btn ln-btn--secondary ln-btn--compact"
                disabled={selectedItems.length === 0 || batchBusy} onClick={() => void batchRemoveSelected()}>
                <X size={13} aria-hidden="true" />{selectedEntries.length > 1 ? "移除所选标签" : "移除当前标签"}
              </button>
              <button type="button" className="ln-btn ln-btn--secondary ln-btn--compact"
                disabled={selectedItems.length === 0 || batchBusy || !onAddTagToItem}
                title={!onAddTagToItem ? "当前版本暂不支持批量添加标签" : undefined}
                onClick={(event) => setTagPickerAnchor(event.currentTarget)}>
                <Plus size={13} aria-hidden="true" />添加标签…
              </button>
              <button type="button" className="ln-btn ln-btn--ghost ln-btn--compact" onClick={exitSelectionMode}>取消</button>
            </div>
          )}
          {aggregateBody}
        </div>
        <SplitHandle
          ariaLabel="调整标签预览宽度"
          className="tags-split tags-split--preview"
          containerRef={colsRef}
          width={columns.preview}
          minWidth={TAG_PREVIEW_MIN}
          maxWidth={TAG_PREVIEW_MAX}
          invert
          softClamp={(next) => clampTagPreviewWidth(next, containerWidth, TAG_DIR_MIN)}
          onPreview={(next) => setWidths((current) => {
            const preview = clampTagPreviewWidth(next, containerWidth, TAG_DIR_MIN);
            return { ...current, preview, dir: clampTagDirWidth(current.dir, containerWidth, preview) };
          })}
          onCommit={(next) => commitWidths({ ...widthsRef.current, preview: next ?? TAG_PREVIEW_DEFAULT })}
        />
        <div className="tags-preview" aria-label="只读预览">
          {previewEmpty ? (
            hasSelection ? (
              /* T4② 未选中条目：右栏显示标签概览（标签名/计数/最近更新/最近 3 条可点项），不自动读正文 */
              <div className="tags-preview__overview">
                <header className="tags-preview__overview-head">
                  <span className="tags-preview__kind">{selectedEntries.length >= 2 ? (matchMode === "and" ? "标签概览（同时满足）" : "标签概览（任一满足）") : "标签概览"}</span>
                  <strong className="tags-preview__overview-title">{selectedNamesText}</strong>
                </header>
                <p className="tags-preview__overview-meta">共 {fullAggregate.docs.length} 篇文档、{fullAggregate.quickNotes.length} 条小记</p>
                {latestUpdatedAt && <p className="tags-preview__overview-meta">最近更新：{formatTagUpdatedTime(latestUpdatedAt)}</p>}
                {overviewItems.length > 0 ? (
                  <>
                    <h4 className="tags-preview__overview-heading">最近内容</h4>
                    <ul className="tags-preview__overview-list">
                      {overviewItems.map((item) => (
                        <li key={itemKey(item)}>
                          <button type="button" className="ln-row tags-preview__overview-item" onClick={() => void openPreview(item)}>
                            {item.kind === "doc" ? docKindIcon(item.docKind) : <StickyNote size={14} aria-hidden="true" />}
                            <span className="ln-ellipsis tags-preview__overview-item-title">{item.title}</span>
                            <time className="tags-preview__overview-item-time" dateTime={item.updatedAt} title={formatUpdated(item.updatedAt)}>{formatTagUpdatedTime(item.updatedAt)}</time>
                          </button>
                        </li>
                      ))}
                    </ul>
                  </>
                ) : (
                  <p className="tags-empty tags-empty--inset" role="status">{emptySelectionText}</p>
                )}
              </div>
            ) : (
              <p className="tags-empty tags-empty--inset" role="status">从左侧选择一个标签，查看标签概览与只读预览。</p>
            )
          ) : (
            <>
              <header className="tags-preview__head">
                <span className="tags-preview__kind">
                  {previewItem.kind === "doc" ? (DOC_KIND_LABELS[previewItem.docKind ?? "doc"] ?? "文档") : "小记"}
                </span>
                <strong className="ln-ellipsis tags-preview__title">{previewItem.title}</strong>
                {selected && (
                  <button type="button" className="ln-btn ln-btn--secondary" aria-label={"移除标签 " + (selected?.name ?? "")}
                    disabled={removingKey === itemKey(previewItem)}
                    onClick={() => void removeTagFromItem(previewItem)} title="移除该标签">移除标签</button>
                )}
                <button type="button" className="ln-iconbtn ln-iconbtn--compact" aria-label="关闭预览" title="关闭预览"
                  onClick={() => {
                    const items = previewItem.kind === "doc" ? aggregate.docs : aggregate.quickNotes;
                    if (items.some(item => item.id === previewItem.id)) setReturnFocus(previewRefOf(previewItem));
                    clearPreview();
                  }}><X size={13} /></button>
                {/* T4④ 预览头显示该条目的全部标签 chips；点击跳转到对应标签（不在目标标签下则回到概览） */}
                <div className="tags-preview__tags" aria-label="条目标签">
                  {previewTags.length > 0
                    ? previewTags.map((tag) => (
                      <button key={tag.id} type="button"
                        className={"ln-chip ln-chip--compact" + (selectedTagIds.includes(tag.id) ? " is-selected" : "")}
                        aria-label={"跳转到标签 " + tag.name} title={"跳转到标签 " + tag.name}
                        onClick={() => jumpToTag(tag.id)}>
                        <TagIcon size={11} aria-hidden="true" /><span className="ln-ellipsis">{tag.name}</span>
                      </button>
                    ))
                    : <span className="tags-preview__tags-empty">无标签</span>}
                </div>
              </header>
              <div className="tags-preview__body">
                {previewItem.kind === "doc" ? (
                  /* 文档预览 = 少量信息 + 整卡点击打开（261106：不再内嵌整篇正文） */
                  <button type="button" className="tags-preview__open-doc" onClick={() => onOpenDocument(previewItem.id)}
                    aria-label={"打开文档 " + previewItem.title}>
                    <span className="tags-preview__open-doc-kind">{DOC_KIND_LABELS[previewItem.docKind ?? "doc"] ?? "文档"}</span>
                    <strong className="tags-preview__open-doc-title">{previewItem.title}</strong>
                    <span className="tags-preview__open-doc-meta">
                      {previewItem.updatedAt ? "更新于 " + formatTagUpdatedTime(previewItem.updatedAt) : "本地文档"}
                    </span>
                    <span className="tags-preview__open-doc-hint">点击打开文档</span>
                  </button>
                ) : (
                  <>
                    {previewLoading && <p className="tags-empty" role="status">正在读取正文…</p>}
                    {!previewLoading && previewError && <p className="tags-empty" role="status">{previewError}</p>}
                    {!previewLoading && !previewError && previewBody !== null && (
                      <div className={"tags-preview__note-card" + (quickExpanded ? " is-expanded" : "")}>
                        <div className="tags-preview__note-body">
                          <Suspense fallback={<p className="tags-empty" role="status">正在加载只读预览…</p>}>
                            <TagPreviewBody kind="quickNote" body={previewBody} noteId={previewItem.id} />
                          </Suspense>
                        </div>
                        <div className="tags-preview__note-actions">
                          <button type="button" className="ln-btn ln-btn--ghost ln-btn--compact" aria-expanded={quickExpanded}
                            onClick={() => setQuickExpanded((value) => !value)}>{quickExpanded ? "收起" : "展开"}</button>
                          <button type="button" className="ln-btn ln-btn--secondary" onClick={() => onOpenQuickNote(previewItem.id)}>编辑</button>
                        </div>
                      </div>
                    )}
                  </>
                )}
              </div>
            </>
          )}
        </div>
      </div>
      <NamePromptDialog
        open={creating}
        title="新建标签"
        inputLabel="新标签名称"
        placeholder="输入标签名称"
        busy={busy}
        error={createError}
        onSubmit={createTag}
        onClose={() => { if (!busy) setCreating(false); }}
      />
      {menuOpen && (
        <Menu onDismiss={() => { setRowMenu(null); setSortMenuAnchor(null); }} surfaceClassName="context-menu"
          surfaceRef={menuPos.surfaceRef} style={menuPos.style ?? { visibility: "hidden" }}>
          {sortMenuAnchor ? (
            <>
              {TAG_DIRECTORY_SORTS.map((option) => (
                <button key={option.id} role="menuitemradio" aria-checked={dirSort === option.id} className="ln-menu__item" onClick={() => {
                  changeDirSort(option.id);
                  setSortMenuAnchor(null);
                }}>
                  <span className="ln-menu__check" aria-hidden="true">{dirSort === option.id ? <Check size={14} /> : null}</span>
                  <span className="ln-menu__label">{option.label}</span>
                </button>
              ))}
              <div className="context-menu-sep" role="separator" />
              <button role="menuitem" className="ln-menu__item" disabled={!manualOrderActive || busy} onClick={() => {
                setSortMenuAnchor(null);
                void resetDirectoryOrder();
              }}><RotateCcw size={14} aria-hidden="true" /><span>恢复默认顺序</span></button>
            </>
          ) : rowMenuEntry ? (
            <>
              <button role="menuitem" className="ln-menu__item" onClick={() => {
                setRowMenu(null);
                setEditingId(rowMenuEntry.id);
                setEditName(rowMenuEntry.name);
              }}><Pencil size={14} aria-hidden="true" /><span>重命名</span></button>
              <button role="menuitem" className="ln-menu__item" disabled={directory.length <= 1} onClick={() => {
                setRowMenu(null);
                setMergeSource(rowMenuEntry);
              }}><Merge size={14} aria-hidden="true" /><span>合并到…</span></button>
              <button role="menuitem" className="ln-menu__item" disabled={!canReorder || busy || !rowMenuCanMoveUp} onClick={() => {
                setRowMenu(null);
                moveTagByMenu(rowMenuEntry, -1);
              }}><ArrowUp size={14} aria-hidden="true" /><span>上移</span></button>
              <button role="menuitem" className="ln-menu__item" disabled={!canReorder || busy || !rowMenuCanMoveDown} onClick={() => {
                setRowMenu(null);
                moveTagByMenu(rowMenuEntry, 1);
              }}><ArrowDown size={14} aria-hidden="true" /><span>下移</span></button>
              <div className="context-menu-sep" role="separator" />
              <button role="menuitem" className="ln-menu__item tags-dir__danger" onClick={() => {
                setRowMenu(null);
                void removeTag(rowMenuEntry);
              }}><Trash size={14} aria-hidden="true" /><span>删除</span></button>
            </>
          ) : null}
        </Menu>
      )}
      {mergeSource && (
        <NativeDialog open onDismiss={() => setMergeSource(null)} label="合并标签" className="tags-merge-dialog">
          <div className="ln-dialog__body">
            <h3>把「{mergeSource.name}」合并到…</h3>
            <p className="tags-merge-dialog__hint">{MERGE_TAG_HINT}</p>
            <div className="tags-merge-dialog__list">
              {directory.filter((entry) => entry.id !== mergeSource.id).map((entry) => (
                <button key={entry.id} type="button" className="ln-row" disabled={busy} onClick={() => void mergeInto(entry)}>
                  <span className="ln-ellipsis">{entry.name}</span>
                  <span className="tags-dir__counts">{entry.docCount} 篇文档、{entry.quickNoteCount} 条小记</span>
                </button>
              ))}
            </div>
            <footer className="tags-merge-dialog__footer">
              <button type="button" className="ln-btn ln-btn--ghost" onClick={() => setMergeSource(null)}>取消</button>
            </footer>
          </div>
        </NativeDialog>
      )}
      {unusedMergeOpen && (
        <NativeDialog open onDismiss={() => setUnusedMergeOpen(false)} label="合并未使用标签" className="tags-merge-dialog">
          <div className="ln-dialog__body">
            <h3>把未使用的 {unusedEntries.length} 个标签合并到…</h3>
            <p className="tags-merge-dialog__hint">合并后这些未使用标签消失；只移除标签，不删文档与小记，合并不可撤销。</p>
            <div className="tags-merge-dialog__list">
              {directory.map((entry) => (
                <button key={entry.id} type="button" className="ln-row" disabled={busy} onClick={() => void mergeUnusedInto(entry)}>
                  <span className="ln-ellipsis">{entry.name}</span>
                  <span className="tags-dir__counts">{entry.docCount} 篇文档、{entry.quickNoteCount} 条小记</span>
                </button>
              ))}
            </div>
            <footer className="tags-merge-dialog__footer">
              <button type="button" className="ln-btn ln-btn--ghost" onClick={() => setUnusedMergeOpen(false)}>取消</button>
            </footer>
          </div>
        </NativeDialog>
      )}
      {tagPickerAnchor && selectionMode && selectedItems.length > 0 && (
        <QuickNoteTagPicker
          anchor={tagPickerAnchor}
          options={managerTags}
          selected={commonSelectedTagIds}
          disabled={batchBusy}
          onToggle={(tagId, checked) => { if (!batchBusy) void applyBatchTagToggle(tagId, checked); }}
          onCreate={onCreateTag}
          onClose={() => setTagPickerAnchor(null)}
        />
      )}
      <QuickNoteTagManager
        open={tagManagerOpen}
        tags={managerTags}
        onClose={() => setTagManagerOpen(false)}
        onChanged={async () => { await onReload(); }}
        onError={onError}
        onNotify={onNotify}
      />
      {confirmElement}
    </section>
  );
}
