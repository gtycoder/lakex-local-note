import { DesktopRecoveryBoundary } from "./components/ui/DesktopRecoveryBoundary";
import { retryableLazy as lazy } from "./lib/retryableLazy";
/**
 * App.tsx —— 桌面端**组合根**：壳层布局 + 空间分发 + 跨域协调（D-05/D-13 头注释，261125）。
 *
 * 职责边界：装配各域 hook 并把动作接到六个空间视图（知识库/小记/标签/AI 写作/日记/回收站+资源）
 * 与全局浮层；**本文件只留组合与布局，不留域逻辑**（域逻辑在下述 hook 或 core）。
 * hook 分工：状态 useWorkspaceState/useDesktopShell · 保存 useSavePipeline(±Glue) · 标签 useTabLifecycle/
 * useDocumentTabs/useTabSessionPersistence · 树 useTreeActions · 日记 useDiarySpaceHandlers ·
 * 活动轨召唤 useRailReveal · 同步 useSyncController/useSyncProgress/useSyncRefresh · 快捷键 useWindowShortcuts。
 * 单一来源指针：浮层走 components/ui/Overlay、确认走 useConfirm、gone 判据走 isGoneNote（useTabLifecycle）、
 * 保存失败/退出闸走 core/unloadGuard.blockingDirtyTabs（HANDOFF §7#12b）、空间可见性走 core/hiddenSpaces。
 * ⚠️ hooks 顺序红线：`if (!workspace) return` 之上的 hook/effect **不得后移**（首渲染提前 return、随后多跑一个
 * hook = hooks 顺序变化 ⇒ 白屏；本文件内已有两处同类教训的注释）。
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { isCloudActive } from "./core/cloudState";
import { DesktopDiaryTabStrip } from "./desktop/DesktopDiaryTabStrip";
import { Sidebar } from "./components/app/Sidebar";
import { SIDEBAR_CORRIDOR_SELECTORS, isInSidebarCorridor } from "./components/model/sidebarCorridor";
import { useWindowShortcuts } from "./hooks/useWindowShortcuts";
import { useTopMenus } from "./hooks/useTopMenus";
import { DesktopStatusBar } from "./components/app/DesktopStatusBar";
import { SafeModeBanner } from "./components/app/SafeModeBanner";
import { NamePromptDialog } from "./components/app/NamePromptDialog";
import { getDocumentStatus } from "./components/model/documentStatusModel";
import { useDiarySpaceHandlers } from "./hooks/useDiarySpaceHandlers";
import { useRailReveal } from "./hooks/useRailReveal";
import { clearScrollMemory } from "./features/editor/editorViewport";
import { prefetchEditorKernel, prefetchEditorKernelNow } from "./features/editor/kernelPrefetch";

import { setNoteRefHost } from "./features/editor/noteRef";
import { TablePasteGuardDialog } from "./features/editor/TablePasteGuardDialog";
import { OutlineSidebar } from "./features/outline/OutlineSidebar";

import { useDocumentStats } from "./hooks/useDocumentStats";
import { useNoteActions } from "./hooks/useNoteActions";
import { useSyncRefresh } from "./hooks/useSyncRefresh";
import { useSyncConflictHost } from "./hooks/useSyncConflictHost";
import { useSplitTabs } from "./hooks/useSplitTabs";
import { useSyncProgress } from "./hooks/useSyncProgress";
import { deriveDesktopView } from "./hooks/desktopDerivedState";
import { useDesktopLifecycle } from "./hooks/useDesktopLifecycle";
import { useOutlineSync } from "./hooks/useOutlineSync";
import { useWorkspaceState } from "./hooks/useWorkspaceState";
import { useSavePipelineGlue } from "./hooks/useSavePipelineGlue";
import { useDesktopHandlers } from "./hooks/useDesktopHandlers";
import { useBootstrap } from "./hooks/useBootstrap";
import { useClosedLibraryTabs } from "./hooks/useClosedLibraryTabs";
import { useBreadcrumbAncestor } from "./hooks/useBreadcrumbAncestor";
import { useLibraryRecent } from "./hooks/useLibraryRecent";
import { isLibraryClosedTab } from "./features/editor/closedTabs";
import { resolveNewNoteParent } from "./features/sidebar/newDocumentTarget";
import { useTreeActions } from "./hooks/useTreeActions";
import { useTabLifecycle } from "./hooks/useTabLifecycle";
import { useNoteLifecycle } from "./hooks/useNoteLifecycle";
import { useSavePipeline } from "./hooks/useSavePipeline";
import { useTagSpaceData } from "./hooks/useTagSpaceData";
import type { TagAggregateItem } from "./features/tags/tagsModel";
import { createConflictCopy } from "./hooks/saveConflictCopy";
import { useSyncShell } from "./hooks/useSyncShell";
import { useSyncController } from "./hooks/useSyncController";
import { FirstEncounterDialog } from "./components/app/FirstEncounterDialog";
import { useDocumentTabs } from "./hooks/useDocumentTabs";
import { ImageLightbox } from "./features/editor/ImageLightbox";
import { AttachmentPreview } from "./features/attachment/AttachmentPreview";
import { NativeTitleTips } from "./components/ui/NativeTitleTips";
import { native } from "./lib/native";
import { hostCapabilities } from "./lib/hostCapabilities";
import { getNativeErrorMessage } from "./lib/nativeErrors";
import type { TreeNode } from "./lib/types";
/** P12：回收站/单据属性弹窗都挂 Lake 内核（HistorySnapshotPreview → useHistorySnapshotViewer），
 *  只在真正打开时才需要 ⇒ 懒加载，避免内核重新进入首屏静态图。 */
const NoteInfoDialog = lazy(() => import("./components/app/NoteInfoDialog").then((m) => ({ default: m.NoteInfoDialog })));
import { saveSettings } from "./lib/settings";
import { useSafeModeStatus } from "./hooks/useSafeModeStatus";
import { useTabSessionPersistence } from "./hooks/useTabSessionPersistence";
import { type DesktopWorkspace, type OpenTab, OUTLINE_SIDEBAR_MAX_WIDTH, OUTLINE_SIDEBAR_MIN_WIDTH, SIDEBAR_MAX_WIDTH, SIDEBAR_MIN_WIDTH, patchTabById, treeNodePath } from "./desktop/desktopTypes";
import { SaveConflictDialog } from "./components/app/SaveConflictDialog";
import { DesktopOverlays } from "./desktop/DesktopOverlays";
import { AiAssistantHost } from "./features/ai/AiAssistantHost";
import { openAiAssistant } from "./features/ai/aiAssistantSession";
import { DesktopLibrary } from "./desktop/DesktopLibrary";
// 261231：小记工作区改为按需加载（首屏预算）。保持常驻挂载语义不变（quickNotesRef / 隐藏时不建内核实例），
// 只是不再把整份 QuickNotesWorkspace 及其选择器静态打进入口图。
const DesktopQuickNotes = lazy(() => import("./desktop/DesktopQuickNotes").then((m) => ({ default: m.DesktopQuickNotes })));
// AI 写作空间按需加载（261109 发版前 review P2-4）：静态 import 会把入口 +28KB、首屏余量压到 13.9KB。
const AiWritingWorkspace = lazy(() => import("./features/aiWriting/AiWritingWorkspace").then((m) => ({ default: m.AiWritingWorkspace })));
import { useDesktopShell } from "./desktop/useDesktopShell";
import { DesktopActivityRail } from "./desktop/DesktopActivityRail";
import { DesktopSplitButton, DesktopTopBarLeading, DesktopTopBarSearch } from "./desktop/DesktopTopBar";
import { DesktopWorkspaceSlotProvider } from "./desktop/desktopWorkspaceSlot";
import { BrandLaunchMark } from "./components/app/BrandLaunchMark";
const TrashPanel = lazy(() => import("./components/app/TrashPanel").then((m) => ({ default: m.TrashPanel })));
/** 日记空间（docs/DIARY.md）：左栏年月 + 主区复用 EditorTab；组件内部再懒一层内核边界。 */
const DiaryWorkspace = lazy(() => import("./features/diary/DiaryWorkspace").then((m) => ({ default: m.DiaryWorkspace })));
import { documentTreeWithoutDiary, diaryEntryIds } from "./features/diary/diaryTree";
import { searchSpaceForWorkspace } from "./features/search/searchSpace";
import { formatDiaryDateKey } from "./core/diary";
/** P1 标签空间（一级入口「标签」）：只读聚合 + 就地元数据管理；预览正文由组件内部再懒加载（内核边界）。 */
const TagsWorkspace = lazy(() => import("./features/tags/TagsWorkspace").then((m) => ({ default: m.TagsWorkspace })));
/** 261228 本地 Markdown 编辑器（独立文件服务；不接 Lake 标签/同步/DB）。 */
const LocalMarkdownWorkspace = lazy(() => import("./features/localMarkdown/LocalMarkdownWorkspace"));
import { AssetsBrowser } from "./components/app/AssetsBrowser";

export function App() {
  // ===== 状态装配（workspace / 壳层 / 标签空间数据）=====
  const {
    workspace, setWorkspace, notes, setNotes, treeNodes, setTreeNodes, openTabs, setOpenTabs,
    activeNoteId, setActiveNoteId, splitPair, setSplitPair, conflictSnapshotNotice, setConflictSnapshotNotice,
    activeHistoryCount, setActiveHistoryCount,
    moreMenuRef, moreMenuWrapRef, syncBtnRef,
    sync, setSync, cloudEnabled, setCloudEnabled, cloudConfigured, setCloudConfigured,
    setS3Settings, pendingSummary, setPendingSummary, draftEntries, setDraftEntries,
    syncAnchorRect, setSyncAnchorRect, pendingRenameId, setPendingRenameId,
    settings, setSettings, pinnedNoteIds, setPinnedNoteIds, tocEnabled, outlineEnhance, wideMode,
    quickNotesDirty, setQuickNotesDirty, openTabsRef, quickNotesRef, noteReloadGuardRef, editorsRef,
  } = useWorkspaceState();
  const { topMenuOpen, setTopMenuOpen, closeMenus } = useTopMenus({
    moreTriggerRef: moreMenuWrapRef,
    moreMenuRef,
  });
  const [infoNote, setInfoNote] = useState<TreeNode | null>(null);
  const [revealNodeId, setRevealNodeId] = useState<string | null>(null);
  /** K1：目录树已读回（bootstrap 完成 listTreeNodes 后置 true）——用作空态分型的加载门，避免先闪「开始写第一篇」。 */
  const [treeLoaded, setTreeLoaded] = useState(false);
  /** 261217：全局搜索命中 AI 写作会话 → 切到 AI 写作后由空间消费这个 pending id 打开会话。 */
  const [pendingAiWritingConversationId, setPendingAiWritingConversationId] = useState<string | null>(null);
  /**
   * 顶栏「更多 → AI 助手」入口（用户 261005 定稿）：**永远纯提问** —— 只问 + 复制。
   * **不读选区、不提供「替换选区 / 插入到选区后」**：选区滚出可视区后从右上角进入会有锚点/滚动难题，
   * 所以这里彻底不参与正文写回；要替换 / 插入请用**选区浮动工具栏**的 AI（它只在有选中时出现）。
   */

  const { syncToast, setSyncToast, showSyncToast } = useSyncShell();
  const shell = useDesktopShell({ quickNotesRef });
  // ===== P1 标签空间（一级入口「标签」）=====
  // 标签目录与文档关系都在 quick-notes 库；标签页与搜索共用这一份数据。
  const tagSpace = useTagSpaceData();
  /** 标签目录元数据管理：目录仍走既有 quick-notes 标签通道（主进程负责跨库协调文档关系）。 */
  const tagSpaceActions = useMemo(() => ({
    rename: async (id: string, name: string) => { await native.updateQuickNoteTag(id, { name }); },
    merge: async (sourceId: string, targetId: string) => { await native.mergeQuickNoteTags(sourceId, targetId); },
    remove: async (id: string) => { await native.deleteQuickNoteTag(id); },
    reorder: async (ids: string[]) => { await native.reorderQuickNoteTags(ids); },
    reset: async () => { await native.resetQuickNoteTagOrder(); },
  }), []);
  /** 标签页只读预览取正文（文档 = readNote；小记 = readQuickNote 的 lake body）。 */
  const loadTagPreview = useCallback(async (item: TagAggregateItem): Promise<string | null> => {
    if (item.kind === "doc") {
      const note = await native.readNote(item.id);
      return note.content ?? "";
    }
    const quick = await native.readQuickNote(item.id);
    return quick.content?.body || quick.content?.text || "";
  }, []);
  /** 「移除该标签」= 取消这一条与标签的关系（可逆、无二次确认）：文档 setNoteTags / 小记 setQuickNoteTags。 */
  const removeTagFromItem = useCallback(async (item: TagAggregateItem, tagId: string): Promise<void> => {
    if (item.kind === "doc") {
      const current = tagSpace.links[item.id] ?? [];
      await native.setNoteTags(item.id, current.filter((id) => id !== tagId));
      return;
    }
    const quick = tagSpace.quickNotes.find((note) => note.id === item.id);
    await native.setQuickNoteTags(item.id, (quick?.tagIds ?? []).filter((id) => id !== tagId));
  }, [tagSpace.links, tagSpace.quickNotes]);
  /** T6 批量「添加标签…」：给一条内容补一个已存在的标签（关系幂等；不重复、不改正文）。 */
  const addTagToItem = useCallback(async (item: TagAggregateItem, tagId: string): Promise<void> => {
    if (item.kind === "doc") {
      const current = tagSpace.links[item.id] ?? [];
      if (current.includes(tagId)) return;
      await native.setNoteTags(item.id, [...current, tagId]);
      return;
    }
    const quick = tagSpace.quickNotes.find((note) => note.id === item.id);
    const current = quick?.tagIds ?? [];
    if (current.includes(tagId)) return;
    await native.setQuickNoteTags(item.id, [...current, tagId]);
  }, [tagSpace.links, tagSpace.quickNotes]);
  const {
    // sidebar
    sidebarMode, sidebarRenderMode, narrowOverlay, setSidebarMode, sidebarWidth, sidebarResizing, sidebarResizingRef,
    updateSidebarWidth, commitSidebarWidth, handleSidebarResizeActiveChange,
    showSidebarPreview, hideSidebarPreview, toggleSidebarDock, clearSidebarPreviewTimer, holdSidebarExpanded,
    // outline
    outlineMode, activeOutlineEmpty, setActiveOutlineEmpty,
    outlineEmptyOverride, setOutlineEmptyOverride,
    outlineTabsVersion, outlineSidebarWidth, outlineResizing, setOutlineResizing,
    collapseOutline, pinOutline,
    updateOutlineSidebarWidth, commitOutlineSidebarWidth,
    // workspace
    desktopWorkspace, setDesktopWorkspace, switchDesktopWorkspace,
    // panels & misc
    focusMode, setFocusMode, notice, setNotice, showNotice, showNoticeWithAction, error, setError,
    searchPanelOpen, setSearchPanelOpen, searchPanelQuery, setSearchPanelQuery,
    setTrashOpen, historyOpen, setHistoryOpen, historyNoteId, setHistoryNoteId,
    settingsOpen, setSettingsOpen, settingsCategory, setSettingsCategory,
    confirmDelete, setConfirmDelete,
  } = shell;
  /** 进入标签空间时重读一次（目录/关系可能在别处改过：属性面板、小记页、同步）。 */
  useEffect(() => {
    if (desktopWorkspace === "tags") void tagSpace.reload();
  }, [desktopWorkspace, tagSpace.reload]);
  /** 本地文件空间只在首次进入时挂载；之后 keep-alive，切换空间不丢未保存内容，退出即卸载。 */
  const [localFilesKeepAlive, setLocalFilesKeepAlive] = useState(false);
  /** 261229：本地 Markdown 未保存状态 + 退出前保存句柄（由 LocalMarkdownWorkspace 注册）。 */
  const [localMarkdownDirty, setLocalMarkdownDirty] = useState(false);
  const localMarkdownSaveRef = useRef<(() => Promise<boolean>) | null>(null);
  const handleLocalMarkdownDirtyChange = useCallback((dirty: boolean) => setLocalMarkdownDirty(dirty), []);
  const registerLocalMarkdownSave = useCallback((saver: (() => Promise<boolean>) | null) => { localMarkdownSaveRef.current = saver; }, []);
  useEffect(() => {
    if (desktopWorkspace === "local-files") setLocalFilesKeepAlive(true);
  }, [desktopWorkspace]);
  const layoutWidthsRef = useRef({ sidebar: sidebarWidth, outline: outlineSidebarWidth });
  layoutWidthsRef.current = { sidebar: sidebarWidth, outline: outlineSidebarWidth };
  // ===== 保存管线与版本守卫（useSavePipeline 单一来源）=====
  // V5 Phase 4：保存管线（串行队列 + 防抖定时器 + revision 竞态保护）收拢到 useSavePipeline。
  // 审计 #7：每篇笔记的编辑 revision——保存请求发出后若有新编辑（revision 增长），
  // 旧响应不得覆盖最新草稿/清除 dirty。
  // V5 Phase 4：保存管线回调 useCallback 化——persistTab 依赖稳定，避免每次渲染重建（打字路径抖动收敛）。
  // pending 计数刷新已收敛为主进程 IPC 层事件广播（思源模式）：pending-summary-changed 单点订阅，
  // 渲染层不再需要各操作点手动触发（历史上 10+ 处手动刷新屡有遗漏）。
  // 表格内核 = 一个 ≈6.8MB 的懒加载 chunk（Univer 全量 preset）：首开才拉 ⇒ 空白/灰底 → 表格（用户 261022
  // 报「打开表格先变白再变灰再出现表格，感觉卡」）。就绪后**空闲预取**，把下载 + 解析挪到点击之前；
  // 真正首开仍可能有实例初始化的几百 ms（那是内核 init，不是下载）。失败静默：非表格用户不为它付可见代价。
  useEffect(() => {
    if (!workspace) return;
    const prewarm = (): void => { void import("./features/usheet/UniverSheetEditor").catch(() => undefined); };
    if (typeof window.requestIdleCallback === "function") {
      const handle = window.requestIdleCallback(prewarm, { timeout: 8000 });
      return () => window.cancelIdleCallback(handle);
    }
    const handle = window.setTimeout(prewarm, 4000);
    return () => window.clearTimeout(handle);
  }, [workspace]);
  // 261023：macOS 原生全屏状态广播 → :root.window-fullscreen。261221 用户撤回「全屏顶栏向左对齐」：
  // 顶栏仍按默认 82px 留红绿灯位置；该根类现在只供全屏附件预览工具栏收口（window-chrome.css）。
  useEffect(() => {
    const root = document.documentElement;
    const apply = (fullscreen: boolean) => root.classList.toggle("window-fullscreen", fullscreen);
    let off: (() => void) | undefined;
    try { off = native.onWindowFullscreen(apply); } catch { /* 非 Electron（浏览器预览/测试）忽略 */ }
    return () => { off?.(); root.classList.remove("window-fullscreen"); };
  }, []);

  // macOS 菜单「设置…（⌘,）」→ 打开设置面板（参考思源：菜单点击只发事件，渲染层决定开哪块）。
  useEffect(() => {
    let off: (() => void) | undefined;
    try { off = native.onOpenSettings(() => setSettingsOpen(true)); } catch { /* 非 Electron（浏览器预览/测试）忽略 */ }
    return () => { off?.(); };
  }, [setSettingsOpen]);

  // boot 窗口：等 workspace（或启动错误）已经渲染到主窗口后再显示，避免主窗口先露白/重复播 splash。
  useEffect(() => {
    if (!workspace && !error) return;
    let sent = false;
    const notifyReady = () => {
      if (sent) return;
      sent = true;
      const bridge = (window as unknown as { lakeNative?: { rendererReady?: () => void } }).lakeNative;
      bridge?.rendererReady?.();
    };
    let second = 0;
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => {
        notifyReady();
      });
    });
    // 主窗在 boot 下是隐藏的；renderer 崩溃后重新挂 boot 时，隐藏窗口的 rAF 可能被节流/暂停。
    // 不能让 renderer-ready 永远等不到（否则 8s fallback 会露出一块尚未绘制的空窗）。
    const fallback = window.setTimeout(notifyReady, 250);
    return () => {
      cancelAnimationFrame(first);
      if (second) cancelAnimationFrame(second);
      window.clearTimeout(fallback);
    };
  }, [workspace, error]);

  const { handleNoteSaved, handleOpenTabsApplied, handleBaseHashRefreshed, handleDraftCleared, handleSaveError, handleGetOpenTab, handleGetEditorCaches, handleCaptureContent, handleCaptureReady } = useSavePipelineGlue({
    setNotes, setTreeNodes, setSync, setOpenTabs, setDraftEntries, setError, openTabsRef, editorsRef,
  });

  // 稳定保存失败回调：否则 persistTab → openNote → sidebarSelect 每次渲染都换引用，整树行缓存失效。
  // 261114：保存被「回收站 / 已 purge」拦下 = 这篇内容永远写不进去（不是临时失败）。必须同时：
  // ① 把标签置 deleted（编辑器当场只读，不再反复自动保存）；② 清 dirty —— beforeunload 的
  // 「有脏标签就拦退出」只对可保存内容成立，否则这个标签会永久卡住 ⌘Q / 关窗（用户现场实测）。
  const handleBlockedSave = useCallback((noteId: string) => {
    setOpenTabs((tabs) => tabs.map((tab) => (tab.noteId === noteId ? { ...tab, deleted: true, dirty: false } : tab)));
    showNotice("文档已在回收站或已被彻底删除，编辑不会保存；恢复后才能继续写。");
  }, [setOpenTabs, showNotice]);

  const {
    saveStates, setSaveState,
    persistTab, scheduleSave, scheduleDraftJournal,
    bumpRevision, resetRevision, clearNote, flushTimers,
    saveTimers, draftTimers, failedSavesRef,
    saveConflicts, clearSaveConflict,
  } = useSavePipeline({
    onNoteSaved: handleNoteSaved,
    onOpenTabsApplied: handleOpenTabsApplied,
    onBaseHashRefreshed: handleBaseHashRefreshed,
    onDraftCleared: handleDraftCleared,
    onError: handleSaveError,
    // 回收站/被 purge 文档被丢弃保存时出声（编辑器此时已只读，这里是最后一道闸）
    onBlockedSave: handleBlockedSave,
    getOpenTab: handleGetOpenTab,
    getEditorCaches: handleGetEditorCaches,
    captureContent: handleCaptureContent,
  });

  /**
   * 261228（状态流转审计 P0）：恢复历史版本 / 手动建快照前，先把该文档编辑器里的实时输入落盘。
   *  否则「恢复前先保存当前版本」的实际来源是旧磁盘正文，恢复后还会被仍在排队的保存定时器覆盖。
   *  先取消该文档的保存/草稿定时器 → dirty 时 persistTab（捕获实时正文、带版本守卫）；保存失败返回 false 由调用方中止。
   */
  const prepareForHistoryRestore = useCallback(async (noteId: string): Promise<boolean> => {
    const saveTimer = saveTimers.current.get(noteId);
    if (saveTimer !== undefined) { window.clearTimeout(saveTimer); saveTimers.current.delete(noteId); }
    const draftTimer = draftTimers.current.get(noteId);
    if (draftTimer !== undefined) { window.clearTimeout(draftTimer); draftTimers.current.delete(noteId); }
    const tab = openTabsRef.current.find((item) => item.noteId === noteId);
    // 未打开 / 只读缺正文 / 已 gone 的标签：没有可写的实时编辑（正文缺失时本就不能保存）。
    if (!tab || tab.deleted || tab.bodyMissing) return true;
    if (!tab.dirty) return true;
    const outcome = await persistTab(noteId);
    return outcome.ok;
  }, [saveTimers, draftTimers, openTabsRef, persistTab]);

  /**
   * Batch4-D 保存版本守卫：磁盘正文被外部/他端改过时管线返回 external_changed 并**挂起该文档的自动保存**，
   * 这里弹三选项确认（另存副本 / 覆盖磁盘 / 放弃并载入磁盘版），处理完才恢复自动保存。
   */
  const [saveConflictBusy, setSaveConflictBusy] = useState(false);
  const saveConflict = useMemo(() => Object.values(saveConflicts)[0] ?? null, [saveConflicts]);

  const preserveBitableDraft = useCallback((noteId: string, content: string) => {
    const saveTimer = saveTimers.current.get(noteId);
    if (saveTimer !== undefined) { window.clearTimeout(saveTimer); saveTimers.current.delete(noteId); }
    const draftTimer = draftTimers.current.get(noteId);
    if (draftTimer !== undefined) { window.clearTimeout(draftTimer); draftTimers.current.delete(noteId); }
    // 已经在途的旧保存响应不能清掉这份恢复草稿。
    bumpRevision(noteId);
    const title = openTabsRef.current.find((tab) => tab.noteId === noteId)?.title ?? "无标题";
    const entry = { noteId, title, content, updatedAt: new Date().toISOString() };
    void native.saveDraftJournal(entry).then(() => {
      setDraftEntries((entries) => [...entries.filter((item) => item.noteId !== noteId), entry]);
      showNotice("文档已只读，切换前的未保存输入已保留为本机草稿；解锁或恢复后可恢复草稿。");
    }).catch((reason) => setError("保留多维表草稿失败：" + getNativeErrorMessage(reason)));
  }, [saveTimers, draftTimers, bumpRevision, openTabsRef, setDraftEntries, showNotice, setError]);

  const { evictTabsForLimit, openNote, restoreTabs, restoreDraft, discardDraft } = useTabLifecycle({
    settingsMaxOpenTabs: settings.maxOpenTabs,
    pinnedNoteIds,
    openTabsRef,
    persistTab,
    scheduleSave,
    resetRevision,
    showNotice,
    setError,
    setOpenTabs,
    setActiveNoteId,
    setPinnedNoteIds,
    setDraftEntries,
    setSaveState,
  });

  /** 全局搜索命中「小记」：切到小记工作区并定位/高亮该条（不进编辑态；结果 id 不在 tree_nodes，不能走 openNote）。 */
  const openQuickNoteFromSearch = useCallback(async (id: string) => {
    await switchDesktopWorkspace("quick-notes");
    await quickNotesRef.current?.revealNote(id);
  }, [switchDesktopWorkspace, quickNotesRef]);
  /** 261224：同步冲突提示「查看历史」不但在小记内可用：先切到小记空间，再开该条历史版本面板。 */
  const openQuickNoteHistoryFromNotice = useCallback(async (id: string) => {
    const switched = await switchDesktopWorkspace("quick-notes");
    if (switched) await quickNotesRef.current?.openHistory(id);
  }, [switchDesktopWorkspace, quickNotesRef]);
  /**
   * 261217：全局搜索命中「AI 写作」会话 → 切到 AI 写作空间，再把会话 id 交给空间消费。
   * 只有切换真的成功（小记离开确认未取消）才设 pending，避免在别的空间留下待消费的 id。
   */
  const openAiWritingConversationFromSearch = useCallback(async (id: string) => {
    const switched = await switchDesktopWorkspace("ai-writing");
    if (switched) setPendingAiWritingConversationId(id);
  }, [switchDesktopWorkspace]);
  const clearPendingAiWritingConversation = useCallback(() => setPendingAiWritingConversationId(null), []);

  // 「文档引用」卡片的宿主注入（R2，261008）：自定义卡由**内核自己的 React 树**渲染，拿不到我们的
  // context/props ⇒ 把「文档清单 + 打开文档」注册到模块级注册表（与 imagePreview 同一姿势）。
  // 依赖 notes/openNote：每次 notes 变化都重注册，卡片读到的永远是最新快照。
  useEffect(() => {
    setNoteRefHost({
      listNotes: () => notes,
      openNote,
      /** 知识库全路径（`笔记本/分组/文档`）：「复制引用」复制的就是它（见 noteRef.ts 的 host 注释）。 */
      pathOf: (noteId) => {
        const path = treeNodePath(treeNodes, noteId);
        return path.length > 0 ? path.map((node) => node.title || "无标题").join("/") : null;
      },
    });
    return () => setNoteRefHost(null);
  }, [notes, openNote, treeNodes]);

  const { handleContentChange, createNoteIn, createUsheetIn, createBitableIn, createBoardIn, createInkIn, deleteTreeNode } = useNoteLifecycle({
    bumpRevision,
    resetRevision,
    clearNote,
    scheduleDraftJournal,
    scheduleSave,
    evictTabsForLimit,
    showNotice,
    setError,
    treeNodes,
    notes,
    openTabsRef,
    settingsMaxOpenTabs: settings.maxOpenTabs,
    newNotePosition: settings.newNotePosition,
    pinnedNoteIds,
    activeNoteId,
    setNotes,
    setTreeNodes,
    setOpenTabs,
    setActiveNoteId,
    setPinnedNoteIds,
    setDraftEntries,
  });
  // 261123 win32 融合标题栏：Windows 复用 mac 的「顶栏即标题栏」形态（拖拽区 + 窗口控制按钮让位）。
  // 平台判据仍是 navigator.platform（与附件预览 .is-mac 同口径），别另立第二套。
  const shellPlatformClass = /Mac|iPhone|iPad/.test(navigator.platform)
    ? "platform-mac"
    : /Win/.test(navigator.platform) ? "platform-win" : "platform-native-titlebar";

  useEffect(() => { openTabsRef.current = openTabs; }, [openTabs]);

  // P2-4：图标查找 Map 化——消除每次渲染 O(标签数 × 树节点数) 的线性 find（打字路径每帧都在跑）。
  // 注意：useMemo 必须位于 if (!workspace) early-return 之前（hooks 顺序规则）。
  const iconByNoteId = useMemo(() => {
    const map = new Map<string, string | null>();
    for (const node of treeNodes) {
      if (node.noteFileId && !map.has(node.noteFileId)) map.set(node.noteFileId, node.icon ?? null);
    }
    return map;
  }, [treeNodes]);

  const docStats = useDocumentStats(openTabs, activeNoteId, null, "");

  // 顶栏冲突提醒可以在 12 秒后消失，但当前文档的“历史 N”是持久事实，
  // 不能随着 toast 消失；切换文档/打开历史面板时重新读取本地快照数量。



  // 钉住状态由 App 持有：自动淘汰/关闭后可感知并清理残留，淘汰逻辑能保护钉住标签。




  // ===== 启动与会话（bootstrap / 标签会话 / 安全模式 / 内核预取）=====
  // 主题与自定义 CSS：设置变化即应用（data-theme 驱动 b3 令牌切换；首帧前已由 main.tsx 预应用）

  useBootstrap({
    setWorkspace, setNotes, setSync, setCloudEnabled, setS3Settings, setCloudConfigured,
    setConflictSnapshotNotice, setPendingSummary, setDraftEntries, setTreeNodes, onTreeLoaded: () => setTreeLoaded(true), setError, openNote, restoreTabs,
  });

  // 桌面标签会话（device-local）：标签/活动页变化即落盘；开启「退出时关闭全部标签」时清掉、不恢复。
  // Batch4-D：安全模式（或判据还没到达）下**完全不碰**会话文件——安全模式不恢复标签，若照旧写回 []
  // 会把用户的原会话覆盖掉（下次正常启动也恢复不回来）。
  // 判据单一来源 = useSafeModeStatus 的会话写入门（组件里不再各写一套 if）。
  const safeModeStatus = useSafeModeStatus();
  useTabSessionPersistence({
    ready: Boolean(workspace),
    openTabs,
    activeNoteId,
    clearTabsOnExit: settings.clearTabsOnExit,
    safeModeStatus,
  });

  /** Batch3-B：内核预取只按启动时的安全模式判定一次（避免每次标签变化都打 IPC）。 */
  const safeModeCheckedRef = useRef(false);

  // 261111 冷启动预热：安全模式判据（启动最早的 IPC 之一）一到就**立即**预取内核 chunk。
  // 恢复标签时 EditorTab 在几百 ms 内就挂载（261114 用户裁决：没有可恢复标签就保持空态、不硬开文档）；
  // 等 workspace 再排空闲已经错过这段窗口（旧实现 3s ⇒ 首篇必看「正在加载编辑器…」）。
  // 安全模式仍不预热（Batch3-B 契约）；幂等，判据未知/active 时什么也不做。
  useEffect(() => {
    if (safeModeStatus === "inactive") prefetchEditorKernelNow();
  }, [safeModeStatus]);

  // P12：启动就绪后（首个 workspace 到达）安排一次内核 chunk 的空闲预取（失败/未知判据的兜底）；幂等，后续标签变化再调无副作用。
  // Batch3-B：安全模式**不预热内核 chunk**（崩溃排查时少一个后台重活）⇒ 就绪后问一次主进程，结果只问一次。
  // 注：这里保留自己的查询（与上面会话判据分开问）——预取是另一件事，Batch3-B 的既有契约（含其静态护栏）
  // 不因会话门槛而改变；两处都是「启动时一次」，代价可忽略。
  useEffect(() => {
    if (!workspace || safeModeCheckedRef.current) return;
    safeModeCheckedRef.current = true;
    void native.getSafeModeState()
      .then((state) => { if (!state.active) prefetchEditorKernel(); })
      .catch(() => prefetchEditorKernel());
  }, [workspace]);

  // ===== 同步进度、桌面生命周期与回收站对账 =====
  useSyncProgress({
    setSync, setCloudEnabled, setNotes, setTreeNodes, setOpenTabs,
    setConflictSnapshotNotice, setHistoryNoteId, setHistoryOpen, setNotice, setTrashOpen,
    showNoticeWithAction, showNotice, quickNotesRef, openTabsRef,
    openQuickNoteHistory: (id) => { void openQuickNoteHistoryFromNotice(id); },
    // 261208：同步收到新标签后标签空间（目录/文档关系/小记分组）自动刷新。
    // 标签空间与标签目录共用同一份数据 ⇒ 不在标签页时也要刷（hook 内不按可见性 gate）。
    reloadTagSpace: () => { void tagSpace.reload(); },
    // 261028 P1：epoch 不一致时状态栏提示里的「打开同步设置」入口（最小新增 prop）。
    openSyncSettings: () => { setSettingsCategory("sync"); setSettingsOpen(true); },
  });



  // 261114 用户裁决：保存**真的被拒绝**时允许丢弃未保存内容、保证能正常退出。
  // 只认 failedSavesRef（保存请求 catch 的失败）；外部改动冲突是等用户决策的拦截，仍阻塞退出。
  const isSaveFailed = useCallback((noteId: string) => failedSavesRef.current.has(noteId), [failedSavesRef]);
  /** 261226：退出闸拦下后，小记的未保存草稿也走「离开前默认保存」这条唯一路径。 */
  const saveQuickNotesBeforeQuit = useCallback(async () => {
    const handle = quickNotesRef.current;
    return handle ? handle.confirmLeave() : false;
  }, [quickNotesRef]);
  const saveLocalMarkdownBeforeQuit = useCallback(async () => {
    const saver = localMarkdownSaveRef.current;
    return saver ? saver() : true;
  }, []);

  // bootstrap 首拉 + 主进程广播订阅（写操作后的刷新由 pending-summary-changed 事件驱动，单点更新）
  const { handleTogglePin } = useDesktopLifecycle({
    onSwitchDesktopWorkspace: (w) => void switchDesktopWorkspace(w),
    syncToast, syncBtnRef, setSyncAnchorRect, activeNoteId,
    conflictSnapshotCount: conflictSnapshotNotice.length, historyOpen, setActiveHistoryCount,
    openTabs, setPinnedNoteIds, theme: settings.theme, setSettings,
    setSearchPanelQuery, setSearchPanelOpen, flushTimers, openTabsRef, draftTimers, saveTimers,
    layoutWidthsRef, quickNotesDirty, persistTab, captureContent: handleCaptureContent, isSaveFailed,
    shortcutsSuspended: desktopWorkspace === "local-files",
    saveQuickNotesBeforeQuit,
    localMarkdownDirty,
    saveLocalMarkdownBeforeQuit,
  });

  useOutlineSync({
    activeNoteId, outlineTabsVersion, setOutlineEmptyOverride, setActiveOutlineEmpty,
  });

  const { refreshDraftEntries, handleTrashRestored, handleHistoryRestored, reloadNoteTab } = useSyncRefresh({
    setPendingSummary, setDraftEntries, setTreeNodes, setNotes, setOpenTabs, noteReloadGuardRef, openTabsRef, bumpRevision,
  });
  // 同步记录（顶栏浮窗 / 设置同步诊断共用）的宿主回调只在这里构造一份。
  const syncConflictHost = useSyncConflictHost({
    openNote, quickNotesRef, handleHistoryRestored, prepareForHistoryRestore,
    openQuickNoteHistory: openQuickNoteHistoryFromNotice,
    setHistoryNoteId, setHistoryOpen,
  });

  /**
   * 回收站发生变化（彻底删除 / 清空）后的本机对账（261114）：本机 purge 不会通知已打开的标签，
   * 旧实现会让一篇已被物理删除的文档继续挂在编辑器里（自动保存报「笔记不存在」、关标签被保存失败挡住、
   * 脏标签还会卡住退出）。判据 = getNoteDigest 返回 null（DB 行不存在 = 已 purge）；
   * 仍在回收站（可恢复）的条目 digest.deleted 为 true，不收标签——那是只读态，用户可恢复。
   */
  const handleTrashChanged = useCallback(() => {
    void refreshDraftEntries();
    void (async () => {
      const purgedIds: string[] = [];
      for (const tab of openTabsRef.current) {
        const digest = await native.getNoteDigest(tab.noteId).catch(() => null);
        if (!digest) purgedIds.push(tab.noteId);
      }
      if (purgedIds.length === 0) return;
      const removed = new Set(purgedIds);
      for (const id of purgedIds) clearNote(id);
      const next = openTabsRef.current.filter((tab) => !removed.has(tab.noteId));
      setOpenTabs(next);
      setActiveNoteId((current) => (current && removed.has(current) ? next[next.length - 1]?.noteId ?? null : current));
      showNotice(`${purgedIds.length} 篇已彻底删除的文档已从标签栏移除`);
    })();
  }, [refreshDraftEntries, clearNote, openTabsRef, setOpenTabs, setActiveNoteId, showNotice]);

  // 261228：定时自动过期 purge 不经 IPC，只广播 library-changed(trash_timer_purge)；
  // 监听它走同一套 handleTrashChanged，把已被物理删除的文档从标签栏摘掉（否则自动保存报「笔记不存在」）。
  useEffect(() => {
    return native.onLibraryChanged((detail) => {
      if (detail?.channel === "trash_timer_purge") handleTrashChanged();
    });
  }, [handleTrashChanged]);

  // 保存管线已收拢到 useSavePipeline（persistTab 由 hook 提供）
  /** 创建副本前把涉及的 dirty 标签先落盘（同一份 persistTab，含版本守卫/冲突处理）。 */
  const flushNotesBeforeDuplicate = useCallback(async (ids: readonly string[]) => {
    const dirty = new Set(openTabsRef.current.filter((tab) => tab.dirty).map((tab) => tab.noteId));
    for (const id of ids) {
      if (!dirty.has(id)) continue;
      // 保存失败/被拦截 ⇒ 不创建副本（宁可让用户重试，也不复制旧内容）——与移动端统一。
      const outcome = await persistTab(id);
      if (!outcome || outcome.ok !== true) throw new Error("保存失败，未创建副本");
    }
  }, [persistTab]);

  /**
   * 「正文缺失」面板的重新读取（261023）：同步把正文拉回来后刷该 tab；仍缺失就明确告知，不静默。
   */
  const retryMissingBody = useCallback(async (noteId: string) => {
    try {
      const note = await native.readNote(noteId);
      if (note.bodyMissing) {
        showNotice(`《${note.title || "无标题"}》的正文仍然缺失（可等同步拉回或从历史恢复）。`);
        return;
      }
      setOpenTabs((tabs) => tabs.map((tab) => tab.noteId === noteId
        ? { ...tab, title: note.title, content: note.content, bodyMissing: false, dirty: false, reloadKey: (tab.reloadKey ?? 0) + 1, lastDigest: { title: note.title, updatedAt: note.updatedAt }, ...(note.contentHash ? { baseHash: note.contentHash } : {}) }
        : tab));
      showNotice("已重新读取正文。");
    } catch (reason) {
      setError(getNativeErrorMessage(reason));
    }
  }, [setOpenTabs, setError, showNotice]);


  /** 超限自动淘汰：返回被关闭的 noteId 列表（dirty 内容先持久化，绝不淘汰当前激活标签）。 */


  // scheduleDraftJournal / scheduleSave 已收拢到 useSavePipeline（hook 提供）
  // notice/showNotice 已收拢到 useDesktopShell（Phase C）

  // ===== 标签操作与分屏（261008：左右两栏、临时不持久化）=====
  const { handleTabChange: handleTabChangeBase, reorderTabs, closeTab: closeTabBase } = useDocumentTabs<OpenTab>({
    tabsRef: openTabsRef,
    activeNoteId,
    setTabs: setOpenTabs,
    setActiveNoteId,
    setSaveState,
    saveTimers,
    persistTab,
    clearScrollMemory,
  });

  // ---- 分屏（261008）：左右两栏、最多两个、不同文档、临时不持久化（状态机在 useSplitTabs）----
  const { enterSplit, exitSplit, swapSplit, activateSplit, closeSplit, closeTab } = useSplitTabs({
    splitPair, setSplitPair, activeNoteId, setActiveNoteId, openTabs, closeMenus, closeTabBase,
  });

  /** 壳层快捷键 ⇧⌘[ / ⇧⌘]（注册表 prev-tab / next-tab）：在本空间标签间循环。
   *  单标签/无标签 no-op（不跨空间、不新建）；顺序 = 打开顺序（与标签条一致）。 */
  const cycleTab = useCallback((delta: 1 | -1) => {
    if (desktopWorkspace !== "library" && desktopWorkspace !== "diary") return;
    const ids = openTabs
      .filter((tab) => (tab.space ?? "library") === desktopWorkspace)
      .map((tab) => tab.noteId);
    if (ids.length < 2) return;
    const index = activeNoteId ? ids.indexOf(activeNoteId) : -1;
    const next = ids[(index + delta + ids.length) % ids.length];
    if (next) handleTabChangeBase(next);
  }, [activeNoteId, desktopWorkspace, handleTabChangeBase, openTabs]);

  // 云同步 toast 壳已收拢到 useSyncShell（busy 常驻，ok/error/其他自动消失）
  const runSync = useSyncController({
    setSync,
    setCloudConfigured,
    setCloudEnabled,
    setSyncToast,
    setConflictSnapshotNotice,
    setSettingsCategory,
    setSettingsOpen,
    showSyncToast,
    showNoticeWithAction,
    setHistoryNoteId,
    setHistoryOpen,
    openQuickNoteHistory: openQuickNoteHistoryFromNotice,
  });

  const { handleS3SettingsChanged, handleSyncSettingsChanged, handleEditorReady, toggleNoteLock, handleQuickNoteConverted } = useDesktopHandlers({
    setS3Settings, setCloudConfigured, setCloudEnabled, editorsRef,
    activeNoteId, notes, openTabsRef, persistTab, setNotes, setTreeNodes,
    setDesktopWorkspace, openNote, setError,
  });
  const { copyMarkdownById, exportNoteById, copyPathsById, setNodeIcon, copyMarkdownFromCache, exportAs, copyNotePaths } = useNoteActions({ showNotice, setError, setTreeNodes });

  const {
    refreshTree, renameTreeNode,
    sidebarSelect, sidebarCreate, sidebarRename, sidebarMove,
    sidebarRequestDelete, sidebarSetIcon, sidebarOpenHistory, sidebarOpenSearch, sidebarPendingRenameConsumed,
  } = useTreeActions({
    createNoteIn, createUsheetIn, createBitableIn, createBoardIn, createInkIn, newNotePosition: settings.newNotePosition, openNote, setNodeIcon, treeNodes,
    setTreeNodes, setNotes, setOpenTabs, setConfirmDelete,
    setHistoryNoteId, setHistoryOpen, setSearchPanelQuery, setSearchPanelOpen,
    setPendingRenameId, setError,
  });

  // ===== 日记空间（261109，片B：桌面空间 UI）=====
  /** 文档空间目录树 = 全树 − 日记笔记本（表现层过滤，存储不动：DIARY.md 硬规则 5）。 */
  const sidebarTreeNodes = useMemo(() => documentTreeWithoutDiary(treeNodes), [treeNodes]);
  /** 日记条目 id 集合：知识库同篇去重（见 libraryTabs）与「打开某天」判定共用。 */
  const diaryNoteIds = useMemo(() => diaryEntryIds(treeNodes), [treeNodes]);
  /** K1 空态分型：目录树已读回才判「库内是否有活跃文档」；null = 还在加载（不闪错误空态）。 */
  const libraryHasDocs = treeLoaded ? sidebarTreeNodes.some((node) => node.nodeType === "note") : null;

  /** 261231 第四轮：知识库活跃文档投影（sidebarTreeNodes 已排除日记；回收站不在树里）——
   *  最近打开只记这些，标题取当前目录树（改名即时生效）；树加载中由 hook 跳过记录/裁剪/展示。 */
  const libraryRecentDocuments = useMemo(
    () => sidebarTreeNodes
      .filter((node) => node.nodeType === "note" && node.noteFileId)
      .map((node) => ({ noteId: node.noteFileId as string, title: node.title || "无标题" })),
    [sidebarTreeNodes],
  );
  const {
    recentNotes: libraryRecentNotes,
    removeRecentNote: removeLibraryRecentNote,
    clearRecentNotes: clearLibraryRecentNotes,
  } = useLibraryRecent({ documents: libraryRecentDocuments, treeLoaded, activeNoteId });

  // ---- K2：重新打开刚关闭的知识库页签（会话内栈；⌘⇧T / 标签右键 / 切换器 / 空态）----
  const { rememberClosedTab, forgetClosedTab, reopenLastClosedTab, closedTabCount } = useClosedLibraryTabs({
    openTabsRef,
    readNote: (noteId) => native.readNote(noteId),
    openNote,
    focusOpenTab: handleTabChangeBase,
    ensureLibrary: () => switchDesktopWorkspace("library"),
    showNotice,
  });
  /** 关闭页签统一入口：乐观记入「重开」栈；保存闸拦下（实际没关）时撤回，不留下假记录。 */
  const closeTabAndRemember = useCallback(async (noteId: string): Promise<boolean> => {
    const tab = openTabsRef.current.find((item) => item.noteId === noteId);
    const remember = Boolean(tab) && isLibraryClosedTab(tab!, diaryNoteIds);
    if (remember && tab) rememberClosedTab({ noteId: tab.noteId, title: tab.title });
    const closed = await closeTab(noteId);
    if (!closed && remember) forgetClosedTab(noteId);
    return closed;
  }, [closeTab, diaryNoteIds, forgetClosedTab, openTabsRef, rememberClosedTab]);

  /** K3：点面包屑祖先文档 —— 先走既有保存/冲突闸（失败或冲突中止，留在当前文档），再切到知识库并打开/聚焦该祖先。 */
  const openBreadcrumbAncestor = useBreadcrumbAncestor({
    activeNoteId,
    openTabsRef,
    persistTab,
    switchToLibrary: () => switchDesktopWorkspace("library"),
    focusOpenTab: handleTabChangeBase,
    openNote,
    showNotice,
  });

  // 8 个 handleDiary* 在 hooks/useDiarySpaceHandlers（D-05 纯搬家；showNotice/setError 等调用面在此注入）。
  const {
    handleDiaryWriteToday, handleDiaryConvertEntry, handleDiaryCreateEntry, handleDiaryDeleteEntry,
    handleDiaryRenameNotebook, handleDiarySetNotebookIcon, handleDiaryToQuickNote, handleDiaryOpenSearch,
  } = useDiarySpaceHandlers({
    treeNodes, openNote, refreshTree, showNotice, setError,
    sidebarRequestDelete, sidebarOpenSearch,
  });

  /** 知识库空态「新建文档」= 统一新建弹窗（261105 用户验收：所有需要写名字的新建都弹窗）。 */
  const [newNoteOpen, setNewNoteOpen] = useState(false);
  const [newNoteBusy, setNewNoteBusy] = useState(false);
  const [newNoteError, setNewNoteError] = useState<string | null>(null);
  const submitNewNote = useCallback(async (title: string) => {
    // K8：新建文档落点 = 当前活动文档的父级（同父级兄弟）；找不到/无活动文档 ⇒ null，
    // 由主进程 createNote 回落默认笔记本 /「未分类」（认固定 id）。位置仍走 settings.newNotePosition。
    const parentId = resolveNewNoteParent(sidebarTreeNodes, activeNoteId);
    setNewNoteBusy(true);
    setNewNoteError(null);
    try {
      const id = await createNoteIn(parentId, title);
      setNewNoteOpen(false);
      if (id) setRevealNodeId(id);
    } catch (reason) {
      setNewNoteError(getNativeErrorMessage(reason));
    } finally {
      setNewNoteBusy(false);
    }
  }, [sidebarTreeNodes, activeNoteId, createNoteIn]);
  /** 壳层快捷键 ⌘N（注册表 new-document）：知识库 = 复用「新建文档」弹窗（261105 用户验收：要写名字的都弹窗）；
   *  日记 = 今天新建（一天可多篇，无名字可写）；其它空间先回知识库再弹窗。 */
  const handleShortcutNewDocument = useCallback(() => {
    if (desktopWorkspace === "diary") { void handleDiaryCreateEntry(formatDiaryDateKey()); return; }
    if (desktopWorkspace !== "library") void switchDesktopWorkspace("library");
    setNewNoteError(null);
    setNewNoteOpen(true);
  }, [desktopWorkspace, handleDiaryCreateEntry, setNewNoteError, setNewNoteOpen, switchDesktopWorkspace]);
  /** 壳层快捷键 ⌥H（注册表 history）：打开**当前文档**的历史版本面板（无活动文档 no-op）。 */
  const handleShortcutHistory = useCallback(() => {
    if (!activeNoteId) return;
    const node = treeNodes.find((item) => item.noteFileId === activeNoteId);
    if (node) void sidebarOpenHistory(node);
  }, [activeNoteId, sidebarOpenHistory, treeNodes]);

  /** 保存冲突三选项（Batch4-D）。每个分支都先记审计日志（渲染层 console 由主进程统一落盘）。 */
  const resolveSaveConflict = useCallback(async (choice: "copy" | "overwrite" | "discard") => {
    if (!saveConflict || saveConflictBusy) return;
    const conflict = saveConflict;
    const tab = openTabsRef.current.find((item) => item.noteId === conflict.noteId);
    const title = tab?.title || "无标题";
    const parentId = notes.find((item) => item.id === conflict.noteId)?.parentId ?? null;
    console.info(
      "[save-conflict] 用户选择 " + choice + " noteId=" + conflict.noteId + " diskHash=" + conflict.diskHash.slice(0, 12),
    );
    setSaveConflictBusy(true);
    try {
      if (choice === "overwrite") {
        clearSaveConflict(conflict.noteId);
        // 用冲突时看到的 diskHash 作为显式 baseHash 重试：期间磁盘若再次变化会被再拦一次（不静默覆盖）。
        await persistTab(conflict.noteId, undefined, undefined, { baseHash: conflict.diskHash });
        return;
      }
      if (choice === "copy") {
        // 本地改动另存为一篇新文档（kind/父级跟着原文档走；原文档随后载入磁盘版本）。
        const content = handleCaptureContent(conflict.noteId) ?? tab?.content ?? "";
        const created = await createConflictCopy({
          ports: {
            createNote: (copyParent, copyTitle) => native.createNoteIn(copyParent, copyTitle),
            createUsheet: (copyParent, copyTitle) => native.createUsheetIn(copyParent, copyTitle),
            createBitable: (copyParent, copyTitle) => native.createBitableIn(copyParent, copyTitle),
            createBoard: (copyParent, copyTitle) => native.createBoardIn(copyParent, copyTitle),
            createInk: (copyParent, copyTitle) => native.createInkIn(copyParent, copyTitle),
            saveNote: (copyId, copyTitle, body) => native.saveNote(copyId, copyTitle, body),
          },
          kind: tab?.kind ?? "doc",
          parentId,
          title,
          content,
        });
        clearSaveConflict(conflict.noteId);
        await refreshTree();
        setNotes(await native.listNoteSummaries());
        // Review-B P1-6：提示说「原文档将载入磁盘上的版本」就必须真的载入；
        // 否则原标签页仍是旧内容+旧 baseHash，下次保存再次判冲突、反复生成副本。
        const fresh = await native.readNote(conflict.noteId);
        setOpenTabs(patchTabById(conflict.noteId, {
          title: fresh.title,
          content: fresh.content,
          dirty: false,
          reloadKey: (tab?.reloadKey ?? 0) + 1,
          ...(fresh.contentHash ? { baseHash: fresh.contentHash } : {}),
        }));
        bumpRevision(conflict.noteId);
        showNotice("本次修改已另存为《" + created.title + "》，原文档将载入磁盘上的版本。");
      }
      if (choice === "discard") {
        clearSaveConflict(conflict.noteId);
        const fresh = await native.readNote(conflict.noteId);
        setOpenTabs(patchTabById(conflict.noteId, {
          title: fresh.title,
          content: fresh.content,
          dirty: false,
          reloadKey: (tab?.reloadKey ?? 0) + 1,
          ...(fresh.contentHash ? { baseHash: fresh.contentHash } : {}),
        }));
        bumpRevision(conflict.noteId);
        showNotice("已放弃本地未保存的修改，载入磁盘上的版本。");
      }
    } catch (error) {
      setError(getNativeErrorMessage(error));
    } finally {
      setSaveConflictBusy(false);
    }
  }, [saveConflict, saveConflictBusy, openTabsRef, notes, clearSaveConflict, persistTab, handleCaptureContent, refreshTree, setNotes, showNotice, setOpenTabs, bumpRevision, setError]);

  useEffect(() => {
    if (sidebarMode !== "floating") return;
    const isInside = (x: number, y: number, selector: string) => {
      const rect = document.querySelector<HTMLElement>(selector)?.getBoundingClientRect();
      return Boolean(rect && x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom);
    };
    const onPointerMove = (event: PointerEvent) => {
      if (sidebarResizingRef.current) return;
      // 活动轨（261213 起整条轨是召唤区）与目录面板都算"留在目录里"：从面板移回轨上不该被自动收起。
      const inCorridor = isInSidebarCorridor(SIDEBAR_CORRIDOR_SELECTORS.map((selector) => isInside(event.clientX, event.clientY, selector)));
      if (inCorridor) {
        clearSidebarPreviewTimer();
      } else {
        hideSidebarPreview();
      }
    };
    window.addEventListener("pointermove", onPointerMove, true);
    return () => window.removeEventListener("pointermove", onPointerMove, true);
  }, [sidebarMode, clearSidebarPreviewTimer, hideSidebarPreview]);

  // ── 左侧活动轨 = 目录栏召唤区（261213 用户定稿：删除左缘跟手把手；文档空间里整条轨都能唤出悬浮目录）
  // 只有文档空间（知识库）接指针；拖动排序开始时取消驻留 + 收起正在浮出的目录。──
  const railReveal = useRailReveal({
    enabled: desktopWorkspace === "library",
    showSidebarPreview, hideSidebarPreview, sidebarRenderMode,
  });

  // 切换标签时，大纲数据会在编辑器注册后异步更新；期间禁止壳层 grid 动画，
  // 避免“旧列宽 → 新列宽”与正文淡入同时发生，造成 tab 切换时主区横向抖动。

  // 跟踪当前文档是否为空大纲；切换标签时清除豁免、重新评估。

  /** 只读锁切换：先保存脏草稿，再写 SQLite（锁状态随 v3 索引条目同步；v3 无 manifest） */
  /** 空间切换：活动标签必须属于当前空间（日记/文档各自独立的 tab 集合，261109）。
   *  ⚠️ 必须放在下面 `if (!workspace) return` **之前**：放到早期 return 之后会让首渲染少跑一个 hook
   *  ⇒ React「Hooks 顺序变化」并直接白屏（本文件下方注释已有同类教训）。这里用 openTabs 判据
   *  （`tabInfos` 在早期 return 之后才派生，不能在这里用）。 */
  useLayoutEffect(() => {
    if (desktopWorkspace !== "diary" && desktopWorkspace !== "library") return;
    const space = desktopWorkspace === "diary" ? "diary" : "library";
    const isDiaryTab = (tab: OpenTab): boolean => tab.space ? tab.space === "diary" : diaryNoteIds.has(tab.noteId);
    const inSpace = openTabs.filter((tab) => space === "diary" ? isDiaryTab(tab) : !isDiaryTab(tab));
    if (activeNoteId && inSpace.some((tab) => tab.noteId === activeNoteId)) return;
    const next = inSpace[inSpace.length - 1]?.noteId ?? null;
    // 目标空间没有有效 active（如关闭标签后相邻落在另一空间、跨空间旧 tab、空空间）⇒ 立刻回落并清掉旧值。
    // 261221 排查多标签切换偶发空白：原 effect 只依赖 desktopWorkspace ⇒ 同一空间内 active 悬空时不修复，
    // libraryTabs 全被过滤 ⇒ 整个 tab-panels 被 visibility:hidden，空白会一直留着。用 layout effect 避免
    // 等首帧 paint 才修。依赖补齐 activeNoteId/openTabs/diaryNoteIds，任何一轮状态变化都必须自洽。
    setActiveNoteId(next);
  }, [desktopWorkspace, activeNoteId, openTabs, diaryNoteIds]);

  /** 261110：重启后若上次活动的是日记 tab（workspace 默认回 library），把它切回日记空间，
   *  否则 tab 被空间分流隐藏、activeNoteId 悬空 ⇒ 编辑区空白（最容易被当成"又白屏"）。 */
  const initialSpaceRestoredRef = useRef(false);
  useEffect(() => {
    if (initialSpaceRestoredRef.current) return;
    initialSpaceRestoredRef.current = true;
    if (!activeNoteId) return;
    const tab = openTabs.find((item) => item.noteId === activeNoteId);
    if (!tab) return;
    const isDiaryTab = tab.space ? tab.space === "diary" : diaryNoteIds.has(tab.noteId);
    if (isDiaryTab && desktopWorkspace === "library") void switchDesktopWorkspace("diary");
    // 只在首次挂载跑一次（后续由空间切换 effect 接管）。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ===== 壳层快捷键（键位单一来源 = src/lib/shortcuts/registry.ts）=====
  // 壳层快捷键（261114）：键位/展示单一来源 = src/lib/shortcuts/registry.ts（思源口径，暂不支持自定义）。
  // 放在所有被引用动作（closeTab / cycleTab / runSync / handleShortcutNewDocument）之后、早期 return 之前：
  // 全部是已初始化的绑定，无 TDZ 风险；匹配/保留键规则见 registry 与其单测。
  useWindowShortcuts({
    onEscape: closeMenus,
    suspended: desktopWorkspace === "local-files",
    run: {
      "global-search": () => { setSearchPanelQuery(""); setSearchPanelOpen(true); closeMenus(); },
      "focus-mode": () => { setFocusMode((value) => !value); closeMenus(); },
      "toggle-sidebar": () => { toggleSidebarDock(); closeMenus(); },
      "close-tab": () => { if (activeNoteId) void closeTabAndRemember(activeNoteId); },
      "reopen-closed-tab": () => { void reopenLastClosedTab(); },
      "prev-tab": () => cycleTab(-1),
      "next-tab": () => cycleTab(1),
      "sync": () => { void runSync(); },
      "new-document": () => handleShortcutNewDocument(),
      "lock-doc": () => { if (activeNoteId) void toggleNoteLock(); },
      "history": () => handleShortcutHistory(),
    },
  });

  if (!workspace) return <main className="loading-screen"><BrandLaunchMark label="正在打开本地知识库" />{error && <small>{error}</small>}</main>;

  // 字数/图片统计（W-2-A）：从渲染体移出，避免每次按键对整篇正文跑两次 O(n) 正则。
  const {
    activeNodeDirty, activeNodeConflict, editorPrefs, notePathTitle, notePathAncestors,
    tabInfos, outlineVisible, lockedNoteIds, cloudDeletedNoteIds, effectiveOutlineMode, shellStyle, activeKind,
  } = deriveDesktopView({
    activeNoteId, treeNodes, notes, openTabs, iconByNoteId,
    fontSize: settings.fontSize, showToolbar: settings.showToolbar, floatingToolbar: settings.floatingToolbar,
    tocEnabled, outlineEnhance,
    desktopWorkspace, activeOutlineEmpty, outlineEmptyOverride, outlineMode,
    sidebarWidth, sidebarMode, narrowOverlay, outlineSidebarWidth,
  });
  /**
   * 日记空间打开某篇日记时，**知识库视图不再挂同一篇**：EditorTab 每篇只能有一个实例
   * （内核实例按 noteId 注册到 editorsRef，capture 会互相覆盖 ⇒ 保存丢字）。
   * 知识库视图此时是 display:none（keep-alive），少挂这一篇用户看不见；离开日记空间立即恢复。
   *
   * 注意：这里**不用 useMemo** —— 该行位于 `if (!workspace) return` 之后，加 hook 会让
   * 「首次渲染提前 return、随后渲染多跑一个 hook」触发 hooks 顺序错误；过滤本身是 O(标签数)。
   */
  /** 两个空间各自独立 tab 条（261109）：按 tab 的 `space` 分流。
   *  兜底：**加 space 之前**打开的旧 tab 没有该字段 ⇒ 用「当前树里它是不是日记条目」判一次，
   *  否则旧会话的日期 tab 会一直粘在文档空间（用户报过「tab 混在一起」）。 */
  const ownsDiary = (tab: { noteId: string; space?: "library" | "diary" }): boolean =>
    tab.space ? tab.space === "diary" : diaryNoteIds.has(tab.noteId);
  const libraryTabs = tabInfos.filter((tab) => !ownsDiary(tab));
  const diaryTabs = tabInfos.filter((tab) => ownsDiary(tab));
  /** 日记标签显示顺序：**钉住的始终在前**（思源式固定页签），其余保持打开顺序（与文档标签同口径）。 */
  const diaryTabsOrdered = [
    ...diaryTabs.filter((tab) => pinnedNoteIds.has(tab.noteId)),
    ...diaryTabs.filter((tab) => !pinnedNoteIds.has(tab.noteId)),
  ];


  /** 顶栏左上组 = **唯一渲染点**（DT-09）：七个空间共用这一个元素（261221：工作区菜单 + 云同步 / 磁盘键）。
   *  各自在槽位用 `DesktopWorkspaceSlotProvider` 声明归属，可见性与共享 ref 仍由组件按槽位推导
   *  （只有活动空间那份可展开浮窗 / 接管 syncBtnRef）。 */
  const topBarLeading = (
    <DesktopTopBarLeading
      desktopWorkspace={desktopWorkspace}
      sync={sync}
      pendingSummary={pendingSummary}
      cloudEnabled={cloudEnabled}
      cloudConfigured={cloudConfigured}
      conflictSnapshots={conflictSnapshotNotice}
      syncBtnRef={syncBtnRef}
      onSync={() => { void runSync(); }}
      onOpenSettings={() => { setSettingsCategory("general"); setSettingsOpen(true); }}
      onOpenSyncSettings={() => { setSettingsCategory("sync"); setSettingsOpen(true); }}
      onOpenResources={() => { void switchDesktopWorkspace("resources"); }}
      onOpenTrash={() => { void switchDesktopWorkspace("trash"); }}
      onOpenHistory={(noteId: string, space?: "lake" | "quickNotes") => {
        if (space === "quickNotes") { void openQuickNoteHistoryFromNotice(noteId); return; }
        setHistoryNoteId(noteId); setHistoryOpen(true);
      }}
      onConflictRestored={syncConflictHost.onConflictRestored}
      onConflictBeforeRestore={syncConflictHost.onConflictBeforeRestore}
      onOpenNote={(noteId: string) => { void openNote(noteId); }}
    />
  );
  /** 全文搜索（原在左侧工作空间下拉里；⇧⌘F 亦可）。 */
  const topBarSearch = (
    <DesktopTopBarSearch onOpenSearch={() => sidebarOpenSearch()} />
  );
  /** 顶栏 leading 槽（七个空间一致）：槽位 provider 只在 App 这一处模板化。 */
  const topBarLeadingFor = (workspace: DesktopWorkspace) => (
    <DesktopWorkspaceSlotProvider workspace={workspace}>{topBarLeading}</DesktopWorkspaceSlotProvider>
  );
  /** 顶栏 trailing 的公共段（七个空间一致）：只留全文搜索；云已回到左上组。 */
  const topBarTrailingFor = (_workspace: DesktopWorkspace) => topBarSearch;
  /** 文档页顶栏最右侧：分屏入口 + 全文搜索（分屏位置不变）。 */
  const topBarTrailing = (
    <>
      <DesktopSplitButton
        openTabs={openTabs}
        activeNoteId={activeNoteId}
        splitActive={splitPair != null}
        onEnterSplit={enterSplit}
        onExitSplit={exitSplit}
      />
      {topBarSearch}
    </>
  );

  /** 宿主能力读取放在加载完成之后（与旧目录栏按钮同一时机，避免桥接未就绪时提前抛错）。 */
  const localFilesAvailable = hostCapabilities().localFileSystem;
  const mountLocalFiles = localFilesAvailable && (localFilesKeepAlive || desktopWorkspace === "local-files");

  // ===== 渲染：壳层布局与空间分发 =====
  return (
    <div className={`app-shell ${shellPlatformClass} sidebar-${sidebarRenderMode} outline-${effectiveOutlineMode} ${focusMode ? "focus-mode" : ""} ${desktopWorkspace === "quick-notes" ? "quick-notes-active" : ""} ${desktopWorkspace === "ai-writing" ? "ai-writing-active" : ""} ${desktopWorkspace === "diary" ? "diary-space-active" : ""} ${desktopWorkspace === "trash" ? "trash-space-active" : ""} ${desktopWorkspace === "resources" ? "resources-space-active" : ""} ${desktopWorkspace === "tags" ? "tags-space-active" : ""} ${desktopWorkspace === "local-files" ? "local-files-active" : ""} ${sidebarResizing ? "sidebar-resizing" : ""} ${outlineResizing ? "outline-resizing" : ""}`} style={shellStyle}>
      {/* 单例控制器只配一个应用级宿主，keep-alive 编辑器/历史/小记共享。 */}
      <ImageLightbox />
      <AttachmentPreview />
      {/* 261006：全局把原生 title 提示换成自绘 .ln-tip（一处实现覆盖全仓 168 处）。 */}
      <NativeTitleTips />
      {/* 261213 用户定稿：一级空间入口 = 左侧常驻活动轨（顶栏不再有空间下拉；菜单里的工作空间也一并在轨上）。 */}
      <DesktopActivityRail
        desktopWorkspace={desktopWorkspace}
        onSwitchWorkspace={(workspace) => { void switchDesktopWorkspace(workspace); }}
        localFilesAvailable={localFilesAvailable}
        // 261213：文档空间里整条轨 = 目录浮层召唤区（不再有左缘跟手把手）；其它空间不接指针。
        hover={desktopWorkspace === "library" ? {
          onPointerEnter: railReveal.onRailPointerEnter,
          onPointerLeave: railReveal.onRailPointerLeave,
          onPointerCancel: railReveal.onRailPointerCancel,
          // 轨上按下（切空间/开始拖动）：取消驻留计时，别在按住时弹目录。
          onPointerDown: railReveal.cancelRailReveal,
        } : undefined}
        onReorderStart={() => { railReveal.cancelRailReveal(); hideSidebarPreview(); }}
      />
      {/* 一级空间入口 = 左侧常驻活动轨（见上方 DesktopActivityRail）；顶栏不再渲染空间菜单，⌘1–5 仍可用 */}
      {/* keep-alive：Sidebar 常驻，小记/回收站空间由 shell class 隐藏（避免切回时重建目录树） */}
      <Sidebar nodes={sidebarTreeNodes} activeId={activeNoteId} mode={sidebarRenderMode} width={sidebarWidth} minWidth={SIDEBAR_MIN_WIDTH} maxWidth={SIDEBAR_MAX_WIDTH} onRefreshTree={refreshTree} onSelect={sidebarSelect} onCreate={sidebarCreate} onRename={sidebarRename} onMoveNode={sidebarMove} onRequestDelete={sidebarRequestDelete} onCopyMarkdown={copyMarkdownFromCache} onExportAs={exportAs} onCopyPaths={copyNotePaths} onBeforeDuplicate={flushNotesBeforeDuplicate} onSetIcon={sidebarSetIcon} onShowInfo={(node) => setInfoNote(node)} onOpenHistory={sidebarOpenHistory} lockedNoteIds={lockedNoteIds} onToggleLockNote={(node) => { if (node.noteFileId) void toggleNoteLock(node.noteFileId); }} revealNodeId={revealNodeId} onRevealConsumed={() => setRevealNodeId(null)} pendingRenameId={pendingRenameId} onPendingRenameConsumed={sidebarPendingRenameConsumed} onPreviewEnter={showSidebarPreview} onPreviewLeave={hideSidebarPreview} onResizeActiveChange={handleSidebarResizeActiveChange} onWidthChange={updateSidebarWidth} onWidthCommit={commitSidebarWidth} onToggleDock={toggleSidebarDock} docked={sidebarMode === "docked"} onSidebarHold={holdSidebarExpanded}
        holdForDialog={desktopWorkspace === "library" && !!(confirmDelete || infoNote || historyOpen)}
        onCreateDocument={() => { setNewNoteError(null); setNewNoteOpen(true); }}
        onTagsChanged={() => { void tagSpace.reload(); }} />
      <main className="workspace" onPointerDownCapture={(event) => {
        const clickedDocument = (event.target as HTMLElement).closest(".document-pane, .empty-workspace");
        // 点正文收起目录栏：宽窗沿用原语义（只有"悬停预览"那种临时浮动态会收）；
        // 窄窗的停靠态本身就是悬浮抽屉（`sidebarRenderMode`），所以窄窗额外把停靠态也纳入——
        // 用户 260915 定稿，且**仅窄窗生效**：宽窗停靠态点正文不会收起（隔离靠 narrowOverlay）。
        const shouldCollapse = sidebarMode === "floating" || (narrowOverlay && sidebarMode === "docked");
        if (clickedDocument && shouldCollapse) setSidebarMode("collapsed");
      }}>
        {/* Batch3-B：安全模式常驻提示条（非安全模式时渲染 null） */}
        <SafeModeBanner />
        {error && <div className="error-banner"><span>{error}</span><button onClick={() => setError(null)}>关闭</button></div>}
        <div className={"workspace-view" + (desktopWorkspace === "library" ? "" : " workspace-view--hidden")}>
          <DesktopLibrary
            visible={desktopWorkspace === "library"}
            tabs={libraryTabs}
            activeNoteId={activeNoteId}
            tocEnabled={tocEnabled}
            outlineEnhance={outlineEnhance}
            topbarLeading={topBarLeadingFor("library")}
            topbarTrailing={topBarTrailing}
            splitPair={splitPair}
            onRenameTitle={(noteId, title) => {
              // renameTreeNode 收的是目录节点 id；标签页持有的是笔记 id（历史/远端导入可能不同），先按 noteFileId 反查。
              // 返回 false 时正文标题输入会回退（失败已由 useTreeActions 统一提示）。
              const node = sidebarTreeNodes.find((item) => item.noteFileId === noteId);
              if (!node) {
                // 目录树还没刷新到这篇文档时不要拿 noteId 去冒充当 node id（会落到"节点不存在"分支，甚至改错目标）。
                setError("目录树尚未刷新，请稍后重试");
                return false;
              }
              return renameTreeNode(node.id, title);
            }}
            onChangeIcon={(noteId, icon) => {
              // 与改名同一口径：标签页持有笔记 id，目录树 setNodeIcon 收目录节点（按 noteFileId 反查）。
              // 不改数据（节点未刷新）时静默跳过：图标是装饰性操作，不需要弹错。
              const node = sidebarTreeNodes.find((item) => item.noteFileId === noteId);
              if (node) void setNodeIcon(node, icon);
            }}
            onExitSplit={exitSplit}
            onSwapSplit={swapSplit}
            wideMode={wideMode}
            editorPrefs={editorPrefs}
            notePathTitle={notePathTitle}
            notePathAncestors={notePathAncestors}
            onOpenAncestor={(noteId) => { void openBreadcrumbAncestor(noteId); }}
            moreMenuWrapRef={moreMenuWrapRef}
            onToggleMoreMenu={() => { setTopMenuOpen((o) => !o); }}
            lockedNoteIds={lockedNoteIds}
            cloudDeletedNoteIds={cloudDeletedNoteIds}
            onToggleNoteLock={() => { void toggleNoteLock(); }}
            onExportBitableCsv={(noteId) => { void exportNoteById(noteId, "csv"); }}
            onOpenTrash={() => void switchDesktopWorkspace("trash")}
            pinnedNoteIds={pinnedNoteIds}
            onTabChange={handleTabChangeBase}
            onActivateSplit={activateSplit}
            onCloseSplit={closeSplit}
            onTabClose={closeTabAndRemember}
            closedTabCount={closedTabCount}
            onReopenClosedTab={() => { void reopenLastClosedTab(); }}
            libraryHasDocs={libraryHasDocs}
            onOpenSearch={sidebarOpenSearch}
            recentNotes={libraryRecentNotes}
            onOpenRecentNote={(noteId) => { void openNote(noteId); }}
            onRemoveRecentNote={removeLibraryRecentNote}
            onClearRecentNotes={clearLibraryRecentNotes}
            onTabsReorder={reorderTabs}
            onTogglePin={handleTogglePin}
            onContentChange={handleContentChange}
            onPreserveBitableDraft={preserveBitableDraft}
            onEditorReady={handleEditorReady}
        onEditorCapture={handleCaptureReady}
            onReloadNote={reloadNoteTab}
            onOpenHistory={(noteId) => { setHistoryNoteId(noteId); setHistoryOpen(true); }}
            onRetryBody={(noteId) => { void retryMissingBody(noteId); }}
            onCreateNote={() => { setNewNoteError(null); setNewNoteOpen(true); }}
            outlineSlot={outlineVisible ? (
              <OutlineSidebar
                mode={effectiveOutlineMode}
                activeNoteId={activeNoteId}
                width={outlineSidebarWidth}
                minWidth={OUTLINE_SIDEBAR_MIN_WIDTH}
                maxWidth={OUTLINE_SIDEBAR_MAX_WIDTH}
                onCollapse={collapseOutline}
                onPin={pinOutline}
                onResizeActiveChange={setOutlineResizing}
                onWidthChange={updateOutlineSidebarWidth}
                onWidthCommit={commitOutlineSidebarWidth}
              />
            ) : null}
          />
        </div>
        <div className={"workspace-view" + (desktopWorkspace === "ai-writing" ? "" : " workspace-view--hidden")}>
          {/* 懒加载分包：首次切进空间时才拉（壳层几何在 shell.css 里，空态只是一屏空白）。 */}
          <DesktopRecoveryBoundary scope="AI 写作" title="AI 写作加载失败" onClose={() => void switchDesktopWorkspace("library")} hidden={desktopWorkspace !== "ai-writing"}>
          <AiWritingWorkspace
            active={desktopWorkspace === "ai-writing"}
            treeNodes={treeNodes}
            topbarLeading={topBarLeadingFor("ai-writing")}
            topbarTrailing={topBarTrailingFor("ai-writing")}
            pendingOpenConversationId={pendingAiWritingConversationId}
            onPendingOpenConversationConsumed={clearPendingAiWritingConversation}
            onOpenSettings={() => { setSettingsCategory("ai"); setSettingsOpen(true); }}
            onNotice={(text, action) => { if (action) showNoticeWithAction(text, action); else showNotice(text); }}
            onOpenNote={(noteId) => {
              // 新建的文档要先进树，否则切回知识库时侧栏没有它（tab 能开、目录缺席）。
              void refreshTree().then(() => { void switchDesktopWorkspace("library"); void openNote(noteId); }).catch(() => { void switchDesktopWorkspace("library"); void openNote(noteId); });
            }}
          />
          </DesktopRecoveryBoundary>
        </div>
        <div className={"workspace-view" + (desktopWorkspace === "quick-notes" ? "" : " workspace-view--hidden")}>
          <DesktopRecoveryBoundary scope="小记" title="小记加载失败" hidden={desktopWorkspace !== "quick-notes"} onClose={() => void switchDesktopWorkspace("library")}>
          <DesktopQuickNotes
            notebooks={sidebarTreeNodes}
            visible={desktopWorkspace === "quick-notes"}
            // 判据用 cloudState 的 **UI 判据** isCloudActive（= 已配置 且 开关打开）；关了开关/没配置都算本地、不出网
            cloudReady={isCloudActive(cloudConfigured, cloudEnabled)}
            quickNotesRef={quickNotesRef}
            topbarLeading={topBarLeadingFor("quick-notes")}
            topbarTrailing={topBarTrailingFor("quick-notes")}
            onDirtyChange={setQuickNotesDirty}
            onConverted={(note) => void handleQuickNoteConverted(note)}
            editorPrefs={editorPrefs}
            onOpenGlobalSearch={() => sidebarOpenSearch()}
            />
          </DesktopRecoveryBoundary>
        </div>
        {/* 回收站空间：与小记同构（顶栏 + 整页 pane），非弹窗 */}
        <div className={"workspace-view" + (desktopWorkspace === "trash" ? "" : " workspace-view--hidden")}>
          <header className="tab-bar desktop-only" aria-label="顶栏">
            <div className="tabbar-leading">{topBarLeadingFor("trash")}</div>
            <div className="tab-items" />
            <div className="tabbar-trailing">{topBarTrailingFor("trash")}</div>
          </header>
          {/* P12：TrashPanel 挂内核（HistorySnapshotPreview / useHistorySnapshotViewer）⇒ 仅在回收站空间激活时懒挂载；
              离开发空间即卸载（原先常驻隐藏；回收站列表/选中态本来每次 open 都会重读）。 */}
          {desktopWorkspace === "trash" && (
            <DesktopRecoveryBoundary scope="回收站" title="回收站加载失败" onClose={() => void switchDesktopWorkspace("library")}>
              <TrashPanel
                open
                embed
                onClose={() => void switchDesktopWorkspace("library")}
                onChanged={handleTrashChanged}
                onRestored={handleTrashRestored}
              />
            </DesktopRecoveryBoundary>
          )}
        </div>
        {/* 资源空间：与回收站同构（顶栏 + 整页 pane）；左 2/3 列表、右 1/3 纯预览。261006 */}
        <div className={"workspace-view" + (desktopWorkspace === "resources" ? "" : " workspace-view--hidden")}>
          <header className="tab-bar desktop-only" aria-label="顶栏">
            <div className="tabbar-leading">{topBarLeadingFor("resources")}</div>
            <div className="tab-items" />
            <div className="tabbar-trailing">{topBarTrailingFor("resources")}</div>
          </header>
          <DesktopRecoveryBoundary scope="资源" title="资源加载失败" hidden={desktopWorkspace !== "resources"} onClose={() => void switchDesktopWorkspace("library")}>
          <AssetsBrowser
            active={desktopWorkspace === "resources"}
            onDataChanged={() => { void refreshTree(); handleTrashChanged(); void quickNotesRef.current?.refresh(); }}
            onDocumentRestored={handleHistoryRestored}
          />
          </DesktopRecoveryBoundary>
        </div>
        {/* P1 标签空间：只读聚合视图 + 就地标签元数据管理（不是第三个同步空间） */}
        <div className={"workspace-view" + (desktopWorkspace === "tags" ? "" : " workspace-view--hidden")}>
          <header className="tab-bar desktop-only" aria-label="顶栏">
            <div className="tabbar-leading">{topBarLeadingFor("tags")}</div>
            <div className="tab-items" />
            <div className="tabbar-trailing">{topBarTrailingFor("tags")}</div>
          </header>
          {desktopWorkspace === "tags" && (
            <DesktopRecoveryBoundary scope="标签" title="标签加载失败" onClose={() => void switchDesktopWorkspace("library")}>
              <TagsWorkspace
                active
                tags={tagSpace.tags}
                documentLinks={tagSpace.links}
                notes={notes}
                quickNotes={tagSpace.quickNotes}
                available={tagSpace.available}
                dataError={tagSpace.error}
                onReload={tagSpace.reload}
                onCreateTag={async (name: string) => {
                  // 目录唯一来源 = quick-notes 标签库（文档只存关系）；创建后由组件 reload 目录并选中新标签。
                  const created = await native.createQuickNoteTag(name);
                  return created.id;
                }}
                onRenameTag={tagSpaceActions.rename}
                onMergeTag={tagSpaceActions.merge}
                onDeleteTag={tagSpaceActions.remove}
                onReorderTags={tagSpaceActions.reorder}
                onOpenDocument={(id) => { void switchDesktopWorkspace("library"); void openNote(id); }}
                onOpenQuickNote={(id) => void openQuickNoteFromSearch(id)}
                onLoadPreview={loadTagPreview}
                onRemoveTagFromItem={removeTagFromItem}
                onAddTagToItem={addTagToItem}
                onResetTagOrder={tagSpaceActions.reset}
                onNotify={showNotice}
                onError={setError}
              />
            </DesktopRecoveryBoundary>
          )}
        </div>
        {/* 本地文件空间：左侧活动轨的独立入口；内嵌本地 Markdown 工作区（不进知识库/同步），首次进入才挂载，之后 keep-alive。 */}
        <div className={"workspace-view" + (desktopWorkspace === "local-files" ? "" : " workspace-view--hidden")}>
          {mountLocalFiles && (
            <DesktopRecoveryBoundary scope="本地文件" title="本地文件加载失败" hidden={desktopWorkspace !== "local-files"} onClose={() => void switchDesktopWorkspace("library")}>
              <LocalMarkdownWorkspace
                visible={desktopWorkspace === "local-files"}
                topbarLeading={topBarLeadingFor("local-files")}
                topbarTrailing={topBarTrailingFor("local-files")}
                onDirtyChange={handleLocalMarkdownDirtyChange}
                registerSaveBeforeQuit={registerLocalMarkdownSave}
              />
            </DesktopRecoveryBoundary>
          )}
        </div>
        {/* 日记空间（261109）：独立空间页 —— 左 280 年月栏 + 主区复用 EditorTab；外置目录栏由 shell class 隐藏。 */}
        <div className={"workspace-view" + (desktopWorkspace === "diary" ? "" : " workspace-view--hidden")}>
          <DesktopDiaryTabStrip
            tabs={diaryTabsOrdered}
            activeNoteId={activeNoteId}
            pinnedNoteIds={pinnedNoteIds}
            leading={topBarLeadingFor("diary")}
            trailing={topBarTrailingFor("diary")}
            onOpenTab={(noteId) => { void openNote(noteId, "", false, "diary"); }}
            onCloseTab={closeTabAndRemember}
            onTogglePin={(noteId) => {
              const next = new Set(pinnedNoteIds);
              if (next.has(noteId)) next.delete(noteId);
              else next.add(noteId);
              setPinnedNoteIds(next);
            }}
          />
          {desktopWorkspace === "diary" && (
            <DesktopRecoveryBoundary scope="日记" title="日记加载失败" onClose={() => void switchDesktopWorkspace("library")}>
              <DiaryWorkspace
                active
                treeNodes={treeNodes}
                activeNoteId={activeNoteId}
                tabs={diaryTabs}
                lockedNoteIds={lockedNoteIds}
                tocEnabled={tocEnabled}
                outlineEnhance={outlineEnhance}
                editorPrefs={editorPrefs}
                onOpenEntry={(noteId) => { void openNote(noteId, "", false, "diary"); }}
                onWriteToday={(dateKey) => { void handleDiaryWriteToday(dateKey); }}
                onCreateEntry={(dateKey) => { void handleDiaryCreateEntry(dateKey); }}
                onOpenSearch={handleDiaryOpenSearch}
                onConvertEntry={handleDiaryConvertEntry}
                onConvertToQuickNote={(nodeId) => { void handleDiaryToQuickNote(nodeId); }}
                onDeleteEntry={handleDiaryDeleteEntry}
                onRenameNotebook={handleDiaryRenameNotebook}
                onSetNotebookIcon={handleDiarySetNotebookIcon}
                onContentChange={handleContentChange}
                onEditorReady={handleEditorReady}
                onReloadNote={reloadNoteTab}
              />
            </DesktopRecoveryBoundary>
          )}
        </div>
        <DesktopStatusBar
          showDocumentStats={desktopWorkspace === "library"}
          docKind={activeKind}
          wordCount={docStats.wordCount}
          imageCount={docStats.imageCount}
          locked={activeNoteId !== null && lockedNoteIds.has(activeNoteId)}
          onUnlock={activeNoteId !== null ? () => { void toggleNoteLock(activeNoteId); } : undefined}
          notice={notice}
          documentStatus={getDocumentStatus({
            // 状态栏的「仅本地/待同步」按云同步**是否启用**判定（关开关/没配置都算本地）；
            // 不能用「S3 是否配置过」——否则关掉同步后仍会显示「待同步」（regression 261029）。
            cloudEnabled: isCloudActive(cloudConfigured, cloudEnabled),
            isDirty: activeNodeDirty,
            isConflict: activeNodeConflict,
            isCloudDeleted: activeNoteId !== null && cloudDeletedNoteIds.has(activeNoteId),
            // 只取**活动文档**的保存状态；没有记录时回落到标签自身的 dirty（按文档，后台保存不污染当前状态栏）
            saveState: activeNoteId
              ? (saveStates[activeNoteId] ?? (tabInfos.find((tab) => tab.noteId === activeNoteId)?.dirty ? "dirty" : "idle"))
              : "idle",
            historyCount: activeHistoryCount,
          })}
        />
      </main>
      {infoNote && (
        <DesktopRecoveryBoundary scope="文档信息" title="文档信息加载失败" onClose={() => setInfoNote(null)} overlay>
        <NoteInfoDialog
          note={{ noteFileId: infoNote.noteFileId, title: infoNote.title }}
          onClose={() => setInfoNote(null)}
          onRevealNoteFile={() => { if (infoNote.noteFileId) void native.revealNoteFile(infoNote.noteFileId).catch((reason) => setError(getNativeErrorMessage(reason))); }}
          onOpenAssetsDir={() => { if (infoNote.noteFileId) void native.openNoteAssets(infoNote.noteFileId).catch((reason) => setError(getNativeErrorMessage(reason))); }}
          onOpenHistory={() => { void sidebarOpenHistory(infoNote); setInfoNote(null); }}
          onJumpToNode={(id) => { setInfoNote(null); setRevealNodeId(id); }}
          onTagsChanged={() => { void tagSpace.reload(); }}
        />
        </DesktopRecoveryBoundary>
      )}
      <DesktopOverlays
        confirmDelete={confirmDelete}
        onConfirmDelete={(id) => void deleteTreeNode(id)}
        onCancelDelete={() => setConfirmDelete(null)}
        moreMenuWrapRef={moreMenuWrapRef}
        moreMenuRef={moreMenuRef}
        topMenuOpen={topMenuOpen}
        focusMode={focusMode}
        onToggleFocusMode={() => { setFocusMode((value) => !value); setTopMenuOpen(false); }}
        activeNoteId={activeNoteId}
        activeKind={activeKind}
        lockedNoteIds={lockedNoteIds}
        onToggleNoteLock={() => { void toggleNoteLock(); setTopMenuOpen(false); }}
        onOpenAiAssistant={() => {
          openAiAssistant({
            context: { kind: "none", allowDocument: { noteId: activeNoteId ?? undefined } },
            placement: { kind: "floating" },
            outputs: [],
            applyOutput: () => false,
          });
          setTopMenuOpen(false);
        }}
        // 文档右上角「更多」里的导出：与目录树右键同一套动作，作用于当前文档
        onExportAs={(format) => { void exportNoteById(activeNoteId, format); }}
        onCopyMarkdown={() => void copyMarkdownById(activeNoteId)}
        onCopyPaths={() => void copyPathsById(activeNoteId)}
        onCloseTopMenu={() => setTopMenuOpen(false)}
        draftEntries={draftEntries}
        onRestoreDraft={(entry) => void restoreDraft(entry)}
        onDiscardDraft={discardDraft}
        onCloseDrafts={() => setDraftEntries([])}
        searchPanelOpen={searchPanelOpen}
        searchPanelQuery={searchPanelQuery}
        onOpenNoteFromSearch={(id, query) => {
          // 261110：日记文档被 tab 空间分流排除在文档标签条外 ⇒ 必须切到日记空间并按 diary 打开，
          // 否则 activeNoteId 指向一个不显示的 tab ⇒ 编辑区空白（用户会当成"文档没了"）。
          if (diaryNoteIds.has(id)) {
            void switchDesktopWorkspace("diary");
            void openNote(id, query, false, "diary");
            return;
          }
          void openNote(id, query);
        }}
        onOpenQuickNoteFromSearch={(id) => void openQuickNoteFromSearch(id)}
        onCloseSearch={() => setSearchPanelOpen(false)}
        searchInitialSpace={searchSpaceForWorkspace(desktopWorkspace)}
        searchDiaryNoteIds={diaryNoteIds}
        onOpenAiConversationFromSearch={(id) => void openAiWritingConversationFromSearch(id)}
        trashOpen={desktopWorkspace === "trash"}
        trashEmbed
        onCloseTrash={() => void switchDesktopWorkspace("library")}
        onTrashChanged={handleTrashChanged}
        onTrashRestored={handleTrashRestored}
        historyOpen={historyOpen}
        historyNoteId={historyNoteId}
        onCloseHistory={() => setHistoryOpen(false)}
        onHistoryRestored={handleHistoryRestored}
        onBeforeHistoryAction={prepareForHistoryRestore}
        syncToast={syncToast}
        syncProgress={sync.phase === "syncing" ? sync.progress ?? null : null}
        syncAnchorRect={syncAnchorRect}
        onCloseSyncToast={() => setSyncToast(null)}
        settingsOpen={settingsOpen}
        settingsCategory={settingsCategory}
        settings={settings}
        onCloseSettings={() => setSettingsOpen(false)}
        onSettingsChange={(patch) => saveSettings(patch)}
        onS3SettingsChanged={handleS3SettingsChanged}
        onSyncSettingsChanged={handleSyncSettingsChanged}
        cloudConfigured={cloudConfigured}
        cloudEnabled={cloudEnabled}
        onConflictRestored={syncConflictHost.onConflictRestored}
        onConflictBeforeRestore={syncConflictHost.onConflictBeforeRestore}
        onConflictOpenNote={syncConflictHost.onConflictOpenNote}
        onConflictViewHistory={syncConflictHost.onConflictViewHistory}
      />
      <AiAssistantHost />
      {/* 大表格粘贴护栏（A+B，261008）：超阈值不粘进文档，改为明确提示 + 一键「存为表格文档」 */}
      <TablePasteGuardDialog parentId={notes.find((n) => n.id === activeNoteId)?.parentId ?? null} />
      {/* 知识库空态「新建文档」：与目录栏新建同一套弹窗（预填默认名，可改或直接确认） */}
      <NamePromptDialog
        open={newNoteOpen}
        title="新建文档"
        inputLabel="文档名称"
        placeholder="输入文档名称"
        initialValue="无标题文档"
        busy={newNoteBusy}
        error={newNoteError}
        onSubmit={submitNewNote}
        onClose={() => { if (!newNoteBusy) setNewNoteOpen(false); }}
      />
      {/* Batch4-D 保存版本守卫：磁盘正文被外部/他端改过时三选项确认（自动保存已暂停） */}
      <SaveConflictDialog
        open={saveConflict !== null}
        fileName={saveConflict ? (openTabs.find((tab) => tab.noteId === saveConflict.noteId)?.title ?? "") : ""}
        busy={saveConflictBusy}
        onSaveAsCopy={() => void resolveSaveConflict("copy")}
        onOverwrite={() => void resolveSaveConflict("overwrite")}
        onDiscardAndReload={() => void resolveSaveConflict("discard")}
      />
      {/* 「云端首次相遇」询问弹窗（SYNC-PROTOCOL §21）：仅手动同步路径触发；选定后注入决策并重跑。 */}
      <FirstEncounterDialog onRetry={(choice) => void runSync(choice)} />

    </div>
  );
}
