import { DesktopRecoveryBoundary } from "../components/ui/DesktopRecoveryBoundary";
import { retryableLazy as lazy } from "../lib/retryableLazy";
/**
 * 桌面 Overlay 装配（§20 Phase B：从 src/App.tsx 尾部 JSX 拆出）。
 * 只负责渲染浮层：ConfirmDelete / 顶栏两个 portal 菜单 / 草稿恢复 / 搜索 / 回收站 / 历史 / 同步 toast / 设置。
 * 所有状态与回调由 App（或后续 useDesktopShell）注入，本组件不持有业务状态。
 */
import { Menu } from "../components/ui/Overlay";
import { useMemo, type MutableRefObject, type RefObject } from "react";
import { Focus, Lock, LockOpen, Sparkles } from "lucide-react";
import { ConfirmDelete } from "../components/app/Sidebar";
import { ExportSubmenuItem, type ExportFormat } from "../components/ui/ExportSubmenuItem";
import { DraftRecoveryDialog } from "../components/app/DraftRecoveryDialog";
import { SearchPanel } from "../components/app/SearchPanel";
import type { SearchSpace } from "../features/search/searchSpace";
/** P12：回收站/历史面板都挂 Lake 内核（历史快照预览）⇒ 打开时才加载；未打开不挂载（避免启动即拉内核 chunk）。 */
const TrashPanel = lazy(() => import("../components/app/TrashPanel").then((m) => ({ default: m.TrashPanel })));
const HistoryPanel = lazy(() => import("../components/app/HistoryPanel").then((m) => ({ default: m.HistoryPanel })));
import { SyncToast, type SyncToastData } from "../components/app/SyncToast";
import { SettingsPanel, type SettingsCategory } from "../components/app/SettingsPanel";
import type { AppSettings } from "../lib/settings";
import type { DraftJournalEntry, S3Settings, SyncConflictRow, SyncProgress, TreeNode } from "../lib/types";
import { usePopoverPosition } from "../hooks/usePopoverPosition";
import { useHeldValue } from "../hooks/useHeldValue";
import type { NoteKind } from "../core/noteKind";

/**
 * 一个表面只能挂一个 ref：顶栏菜单既要让 usePopoverPosition 量真实尺寸，
 * 又要让 useTopMenus 判「点在菜单内」⇒ 合成一个（外部 ref 先写，再转给测量回调）。
 */
function mergeSurfaceRef(external: RefObject<HTMLElement | null>, measured: (el: HTMLElement | null) => void) {
  return (el: HTMLElement | null) => {
    (external as MutableRefObject<HTMLElement | null>).current = el;
    measured(el);
  };
}

export interface DesktopOverlaysProps {
  confirmDelete: TreeNode | null;
  onConfirmDelete: (id: string) => void;
  onCancelDelete: () => void;

  moreMenuWrapRef: RefObject<HTMLDivElement>;
  moreMenuRef: RefObject<HTMLDivElement>;
  topMenuOpen: boolean;

  focusMode: boolean;
  onToggleFocusMode: () => void;
  activeNoteId: string | null;
  /** 当前活动文档类型；导出菜单按类型区分（doc/usheet/bitable/board/ink），不再只对 doc 显示。 */
  activeKind: NoteKind;
  lockedNoteIds: ReadonlySet<string>;
  onToggleNoteLock: () => void;
  /** 顶栏「更多」→ AI 助手（无选区也能用）。 */
  onOpenAiAssistant: () => void;
  /** 顶栏「更多」里的导出（与目录树右键「导出」子菜单同一套动作，作用于当前文档） */
  onExportAs: (format: ExportFormat) => void;
  onCopyMarkdown: () => void;
  onCopyPaths: () => void;
  /** 顶栏「更多」里点了动作后收起菜单（与目录树右键 onClose 同义） */
  onCloseTopMenu: () => void;

  draftEntries: DraftJournalEntry[];
  onRestoreDraft: (entry: DraftJournalEntry) => void;
  onDiscardDraft: (noteId: string) => void;
  onCloseDrafts: () => void;

  searchPanelOpen: boolean;
  /** 261217：当前桌面空间 ⇒ 搜索面板的默认空间筛选（每次打开按此重置；其它空间 = all）。 */
  searchInitialSpace?: SearchSpace;
  /** 261217：日记条目文档 id 集合（App 始终传入）⇒ 日记筛选 / 知识库排除共用。 */
  searchDiaryNoteIds?: ReadonlySet<string> | null;
  searchPanelQuery: string;
  onOpenNoteFromSearch: (id: string, query: string) => void;
  onOpenQuickNoteFromSearch: (id: string) => void;
  /** 261217：AI 写作会话命中 ⇒ 宿主切到 AI 写作并打开该会话。 */
  onOpenAiConversationFromSearch?: (id: string) => void;
  onCloseSearch: () => void;

  trashOpen: boolean;
  onCloseTrash: () => void;
  onTrashChanged: () => void;
  onTrashRestored: (restoredId?: string) => void;
  /** 成页回收站（空间）：embed 布局与弹窗一致 */
  trashEmbed?: boolean;

  historyOpen: boolean;
  historyNoteId: string | null;
  onCloseHistory: () => void;
  onHistoryRestored: (restoredId: string) => void;
  /** 261228：历史恢复 / 手动快照前先 flush 当前编辑（false = 保存失败应中止）。 */
  onBeforeHistoryAction?: (noteId: string) => boolean | Promise<boolean>;

  syncToast: SyncToastData | null;
  syncAnchorRect: DOMRect | null;
  /** 本轮同步进度（busy toast 渲染时注入；唯一进度来源 = useSyncProgress）。 */
  syncProgress?: SyncProgress | null;
  onCloseSyncToast: () => void;

  settingsOpen: boolean;
  settingsCategory: SettingsCategory;
  settings: AppSettings;
  onCloseSettings: () => void;
  onSettingsChange: (patch: Partial<AppSettings>) => void;
  onS3SettingsChanged: (next: S3Settings) => void;
  onSyncSettingsChanged: (next: { enabled: boolean }) => void;
  cloudConfigured: boolean;
  cloudEnabled: boolean;
  /** 设置→同步诊断的「同步记录」弹窗：与顶栏同步浮窗同一套 App 回调。 */
  onConflictRestored?: (row: SyncConflictRow, result: { noteId: string; restoredFromHistory: boolean }) => void;
  onConflictBeforeRestore?: (row: SyncConflictRow) => boolean | Promise<boolean>;
  onConflictOpenNote?: (row: SyncConflictRow) => void;
  onConflictViewHistory?: (row: SyncConflictRow) => void;
}

export function DesktopOverlays(props: DesktopOverlaysProps) {
  const {
    confirmDelete, onConfirmDelete, onCancelDelete,
    moreMenuWrapRef, moreMenuRef, topMenuOpen,
    focusMode, onToggleFocusMode, activeNoteId, activeKind, lockedNoteIds, onToggleNoteLock, onOpenAiAssistant,
    onExportAs, onCopyMarkdown, onCopyPaths, onCloseTopMenu,
    draftEntries, onRestoreDraft, onDiscardDraft, onCloseDrafts,
    searchPanelOpen, searchPanelQuery, onOpenNoteFromSearch, onOpenQuickNoteFromSearch, onCloseSearch,
    searchInitialSpace, searchDiaryNoteIds, onOpenAiConversationFromSearch,
    trashOpen, onCloseTrash, onTrashChanged, onTrashRestored, trashEmbed = false,
    historyOpen, historyNoteId, onCloseHistory, onHistoryRestored, onBeforeHistoryAction,
    syncToast, syncAnchorRect, syncProgress, onCloseSyncToast,
    settingsOpen, settingsCategory, settings, onCloseSettings, onSettingsChange,
    onS3SettingsChanged, onSyncSettingsChanged, cloudConfigured, cloudEnabled,
    onConflictRestored, onConflictBeforeRestore, onConflictOpenNote, onConflictViewHistory,
  } = props;

  // busy toast 的进度不单独存一份 state：直接注入唯一 owner（useSyncProgress）写入的 sync.progress。
  const syncToastWithProgress = syncToast?.kind === "busy" && syncProgress ? { ...syncToast, progress: syncProgress } : syncToast;

  // 顶栏两个下拉改**测量式**定位（DT-03）：表面先挂到屏外量真实宽高，再按既有几何口径
  // （gap/margin 6、下方优先、放不下翻上、最后夹进视口）落位。旧实现喂 220x260 / 236x200
  // 估算尺寸，行集随 activeKind 变化时必然错（贴底被裁或提前翻转）。
  const moreMenuPos = usePopoverPosition({ open: topMenuOpen, anchor: moreMenuWrapRef.current, gap: 6, margin: 6 });
  const moreSurfaceRef = useMemo(
    () => mergeSurfaceRef(moreMenuRef, moreMenuPos.surfaceRef),
    [moreMenuRef, moreMenuPos.surfaceRef],
  );
  // 261208 D1：下拉改成「常驻组件 + 传 open」⇒ 关闭时靠 Overlay 的 150ms 退场再卸载。
  // usePopoverPosition 在 open 落下时把 style 归零，退场相位里要用最后一次算好的坐标（否则表面会跳到文档流位置）。
  const moreMenuStyle = useHeldValue(moreMenuPos.style);

  return (
    <>
      {confirmDelete && (
        <ConfirmDelete node={confirmDelete}
          onConfirm={() => { const id = confirmDelete.id; onCancelDelete(); onConfirmDelete(id); }}
          onCancel={onCancelDelete} />
      )}
      {/* 顶栏下拉用 portal 渲染到 body 根部，避免被 app-shell 内部堆叠上下文/overflow 覆盖。
          261208 D1：常驻挂载（open 传参），关闭时先播 150ms 退场再卸载。 */}
      <Menu open={topMenuOpen} surfaceClassName="top-menu top-menu--more" label="文档操作" onDismiss={onCloseTopMenu} surfaceRef={moreSurfaceRef}
        style={moreMenuStyle}>
        <button className="ln-menu__item" role="menuitem" onClick={onOpenAiAssistant}>
          <Sparkles size={15} /><span>AI 助手<small>对话</small></span>
        </button>
        <button className="ln-menu__item" role="menuitem" aria-checked={focusMode} onClick={onToggleFocusMode}>
          <Focus size={15} /><span>{focusMode ? "退出专注模式" : "进入专注模式"}<small>⌘⇧Enter</small></span>
        </button>
        {activeNoteId && (
          <button className="ln-menu__item" role="menuitem" onClick={onToggleNoteLock}>
            {lockedNoteIds.has(activeNoteId) ? <Lock size={15} /> : <LockOpen size={15} />}
            <span>{lockedNoteIds.has(activeNoteId) ? "解锁当前文档" : "锁定当前文档（只读）"}</span>
          </button>
        )}
        {/* 导出：与目录树右键「导出」子菜单同一套动作（作用于当前文档），按 activeKind 区分菜单，见 ExportSubmenuItem */}
        {activeNoteId && (
          <ExportSubmenuItem
            kind={activeKind}
            onExportAs={onExportAs}
            onCopyMarkdown={onCopyMarkdown}
            onCopyPaths={onCopyPaths}
            onClose={onCloseTopMenu}
          />
        )}
      </Menu>
      <DraftRecoveryDialog entries={draftEntries} onRestore={onRestoreDraft} onDiscard={onDiscardDraft} onClose={onCloseDrafts} />
      <SearchPanel open={searchPanelOpen} initialQuery={searchPanelQuery} onOpenNote={onOpenNoteFromSearch} onOpenQuickNote={onOpenQuickNoteFromSearch} onOpenAiConversation={onOpenAiConversationFromSearch} onClose={onCloseSearch} initialSpace={searchInitialSpace} diaryNoteIds={searchDiaryNoteIds} />
      {/* 弹窗形态：仅当非 embed 空间仍需浮层时；空间成页在 App 工作区渲染 */}
      {!trashEmbed && trashOpen && (
        <DesktopRecoveryBoundary overlay scope="回收站" title="回收站加载失败" onClose={onCloseTrash}>
          <TrashPanel open onClose={onCloseTrash} onChanged={onTrashChanged} onRestored={onTrashRestored} />
        </DesktopRecoveryBoundary>
      )}
      {historyOpen && (
        <DesktopRecoveryBoundary overlay scope="历史记录" title="历史记录加载失败" onClose={onCloseHistory}>
          <HistoryPanel open noteId={historyNoteId} onClose={onCloseHistory} onRestored={onHistoryRestored} onBeforeHistoryAction={onBeforeHistoryAction} />
        </DesktopRecoveryBoundary>
      )}
      {syncToastWithProgress && <SyncToast data={syncToastWithProgress} onClose={onCloseSyncToast} anchorRect={syncAnchorRect} />}
      <SettingsPanel open={settingsOpen} openCategory={settingsCategory} settings={settings}
        onClose={onCloseSettings} onChange={onSettingsChange}
        onS3SettingsChanged={onS3SettingsChanged} onSyncSettingsChanged={onSyncSettingsChanged}
        cloudConfigured={cloudConfigured} cloudEnabled={cloudEnabled}
        onConflictRestored={onConflictRestored} onConflictBeforeRestore={onConflictBeforeRestore}
        onConflictOpenNote={onConflictOpenNote} onConflictViewHistory={onConflictViewHistory} />
    </>
  );
}
