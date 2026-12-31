/**
 * 桌面知识库主区（§20 Phase B：从 src/App.tsx 拆出）。
 * 渲染 MultiTabEditor + 思源式面包屑 + 空态。所有状态/回调由 App 注入，本组件不持有业务状态。
 */
import { useRef, type ReactNode, type RefObject } from "react";
import { useEditorTopVar } from "../hooks/useEditorTopVar";
import { MultiTabEditor, type TabInfo } from "../features/editor/MultiTabEditor";
import type { LibraryRecentNote } from "../features/editor/libraryRecent";
import type { LakeEditorInstance } from "../features/editor/lakeRuntime";
import type { EditorCaptureRegistrar } from "../core/editorCapture";

export interface DesktopLibraryProps {
  tabs: TabInfo[];
  activeNoteId: string | null;
  tocEnabled: boolean;
  outlineEnhance: boolean;
  /** 261221：左上工作区菜单 + 云同步/磁盘状态由 App 通过这个通用槽注入。 */
  topbarLeading?: ReactNode;
  topbarTrailing: ReactNode;
  wideMode: boolean;
  editorPrefs: { fontSize: number; showToolbar?: boolean; floatingToolbar?: boolean; blockHandle?: boolean };
  /** 每个文档 tab 的笔记本名（面包屑首段）：透传给 EditorTab，由它自渲染面包屑。 */
  notePathTitle: (noteId: string) => string | null;
  /** 每个文档 tab 的父文档链（K3 面包屑，不含笔记本与当前文档）：透传给 EditorTab。 */
  notePathAncestors?: (noteId: string) => ReadonlyArray<{ noteId: string; title: string }>;
  /** 点面包屑祖先文档（K3）：上层先走保存闸再在当前页签打开。 */
  onOpenAncestor?: (noteId: string) => void;
  /** 工作区级可见性（keep-alive：小记模式隐藏知识库但不卸载，切回时避免重建全部 Lake 编辑器） */
  visible?: boolean;
  moreMenuWrapRef: RefObject<HTMLDivElement>;
  onToggleMoreMenu: () => void;
  lockedNoteIds: ReadonlySet<string>;
  /** 「云端已删除（仅本地）」副本 id：只读原因横幅据此区分云端已删除与普通回收站（261112）。 */
  cloudDeletedNoteIds?: ReadonlySet<string>;
  /** 锁定/解锁活动文档（透传给多维表右上角菜单）。 */
  onToggleNoteLock?: () => void;
  /** 多维表导出 CSV（透传给多维表右上角菜单）。 */
  onExportBitableCsv?: (noteId: string) => void;
  /** 活动标签在回收站中：横幅里的"打开回收站"出口。 */
  onOpenTrash?: () => void;
  /** 正文文件缺失面板：打开历史版本。 */
  onOpenHistory?: (noteId: string) => void;
  /** 正文文件缺失面板：重新读取（同步拉回正文后）。 */
  onRetryBody?: (noteId: string) => void;
  pinnedNoteIds: ReadonlySet<string>;
  onTabChange: (noteId: string) => void;
  onTabClose: (noteId: string) => void;
  /** 分屏（261008）：左右两栏的文档；null = 未分屏。 */
  splitPair?: { left: string; right: string } | null;
  /** 点标签栏里的**合并分屏标签** = 回到分屏区域（261008，Edge 式）。 */
  onActivateSplit?: () => void;
  /** 合并标签上的 ×：取消分屏（两个标签都保留）。 */
  onCloseSplit?: () => void;
  onExitSplit?: () => void;
  onSwapSplit?: () => void;
  onTabsReorder: (ordered: string[]) => void;
  onTogglePin: (noteId: string) => void;
  onContentChange: (noteId: string, content?: string) => void;
  onPreserveBitableDraft?: (noteId: string, content: string) => void;
  onEditorReady: (noteId: string, editor: LakeEditorInstance | null) => void;
  onEditorCapture?: EditorCaptureRegistrar;
  /** 外部改动正文后重载该文档 tab（附件重命名用） */
  onReloadNote: (noteId: string) => void;
  /** 正文开头标题改名（261213）：复用目录树 renameTreeNode（树/标签页/搜索一起刷新）。 */
  onRenameTitle: (noteId: string, title: string) => void | boolean | Promise<void | boolean>;
  /** 文档标题左侧图标改名（261214）：复用目录树 setNodeIcon。 */
  onChangeIcon?: (noteId: string, icon: string | null) => void;
  onCreateNote: () => void;
  /** 知识库空态分型（K1）：false = 库内无活跃文档；true = 有文档没开页签；null = 目录尚未加载完。 */
  libraryHasDocs?: boolean | null;
  /** 空态次级「搜索笔记」= 打开搜索面板（⌘K）。 */
  onOpenSearch?: () => void;
  /** 刚关闭的知识库页签数（K2）：给空态/切换器/标签右键菜单的「重新打开关闭的页签」。 */
  closedTabCount?: number;
  onReopenClosedTab?: () => void;
  /** 知识库空态「最近打开」（261231 第四轮）：设备本地，最多 8 条；无有效记录不占位。 */
  recentNotes?: readonly LibraryRecentNote[];
  onOpenRecentNote?: (noteId: string) => void;
  onRemoveRecentNote?: (noteId: string) => void;
  onClearRecentNotes?: () => void;
  /**
   * 增强大纲：作为「编辑区内部的一块」渲染在 .document-pane 里（260922 A 方案）。
   * 由 App 传入（它持有大纲状态/回调），但 DOM 落在编辑区内 ⇒ 与编辑区同一块表面、
   * 受同一裁剪/层叠上下文，顶边由 --lake-editor-top 动态给。
   */
  outlineSlot?: ReactNode;
}

export function DesktopLibrary(props: DesktopLibraryProps) {
  const {
    tabs, activeNoteId, tocEnabled, outlineEnhance, topbarLeading, topbarTrailing,
    wideMode, editorPrefs,
    moreMenuWrapRef, onToggleMoreMenu, notePathTitle, notePathAncestors, onOpenAncestor,
    lockedNoteIds, cloudDeletedNoteIds, onToggleNoteLock, onExportBitableCsv, pinnedNoteIds,
    onTabChange, onTabClose, onTabsReorder, onTogglePin, onContentChange,
    splitPair, onActivateSplit, onCloseSplit, onExitSplit, onSwapSplit,
    onEditorReady,
  onEditorCapture, onReloadNote, onCreateNote, onOpenTrash, outlineSlot, onRenameTitle, onChangeIcon,
    libraryHasDocs, onOpenSearch, closedTabCount, onReopenClosedTab,
    recentNotes, onOpenRecentNote, onRemoveRecentNote, onClearRecentNotes,
    visible = true,
  } = props;

  // 动态顶：把 pane 内顶部停靠 chrome（面包屑 + 内核工具条）的底边写进 --lake-editor-top，
  // 供「编辑区内部」的大纲面板使用（工具条换高/隐藏/将来浮动都能跟上）。
  const paneRef = useRef<HTMLElement | null>(null);
  useEditorTopVar(paneRef, activeNoteId);


  return (
    <section ref={paneRef} className={`document-pane${wideMode ? " wide-mode" : ""}`}>
      <MultiTabEditor
        visible={visible}
        tabs={tabs}
        activeNoteId={activeNoteId}
        tocEnabled={tocEnabled}
        outlineEnhance={outlineEnhance}
        topbarLeading={topbarLeading}
        topbarTrailing={topbarTrailing}
        notePathTitle={notePathTitle}
        notePathAncestors={notePathAncestors}
        onOpenAncestor={onOpenAncestor}
        moreMenuWrapRef={moreMenuWrapRef}
        onToggleMoreMenu={onToggleMoreMenu}
        onTabChange={onTabChange}
        onTabClose={onTabClose}
        splitPair={splitPair}
        onActivateSplit={onActivateSplit}
        onCloseSplit={onCloseSplit}
        onExitSplit={onExitSplit}
        onSwapSplit={onSwapSplit}
        onTabsReorder={onTabsReorder}
        lockedNoteIds={lockedNoteIds}
        cloudDeletedNoteIds={cloudDeletedNoteIds}
        onToggleNoteLock={onToggleNoteLock}
        onExportBitableCsv={onExportBitableCsv}
        onOpenTrash={onOpenTrash}
        pinnedNoteIds={pinnedNoteIds}
        onTogglePin={onTogglePin}
        onContentChange={onContentChange}
        onPreserveBitableDraft={props.onPreserveBitableDraft}
        prefs={editorPrefs}
        onEditorReady={onEditorReady}
        onEditorCapture={onEditorCapture}
        onReloadNote={onReloadNote}
        onRenameTitle={onRenameTitle}
        onChangeIcon={onChangeIcon}
        onOpenHistory={props.onOpenHistory}
        onRetryBody={props.onRetryBody}
        libraryHasDocs={libraryHasDocs}
        onCreateNote={onCreateNote}
        onOpenSearch={onOpenSearch}
        closedTabCount={closedTabCount}
        onReopenClosedTab={onReopenClosedTab}
        recentNotes={recentNotes}
        onOpenRecentNote={onOpenRecentNote}
        onRemoveRecentNote={onRemoveRecentNote}
        onClearRecentNotes={onClearRecentNotes}
      />
      {outlineSlot}
    </section>
  );
}
