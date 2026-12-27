/** 桌面顶栏（§20 Phase C 收尾：topBarLeading 与右侧搜索钮从 App.tsx 移出）。
 *  261213 用户定稿：一级空间入口搬到左侧常驻活动轨（DesktopActivityRail）。
 *  261221 用户定稿：左上角改回「工作区菜单 + 云同步状态」一组；资源 / 回收站 / 设置从活动轨移入菜单。
 *  顶栏右侧只留分屏（知识库）与全文搜索；七个空间共用同一份 left 元素与槽位 provider。 */
import { ChevronDown, Columns2, Paperclip, Search, Settings, Trash } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { Menu } from "../components/ui/Overlay";
import { Tooltip } from "../components/ui/Tooltip";
import { usePopoverPosition } from "../hooks/usePopoverPosition";
import { SyncStatusPopover } from "../components/app/SyncStatusPopover";
import { topBarLeadingSlotView, useDesktopWorkspaceSlot } from "./desktopWorkspaceSlot";
import type { DesktopWorkspace } from "./desktopTypes";
import type { ConflictSnapshotNotice, SyncConflictRow, SyncStatus, SyncPendingSummary } from "../lib/types";
import { detectPlatform, DISPLAY_ONLY_SHORTCUTS } from "../lib/shortcuts/registry";

export interface DesktopTopBarLeadingProps {
  desktopWorkspace: DesktopWorkspace;
  /** 共享 ref：由组件按所在槽位判断是否接管（只有活动空间那一份挂，见 desktopWorkspaceSlot）。 */
  syncBtnRef?: RefObject<HTMLButtonElement>;
  sync: SyncStatus;
  pendingSummary: SyncPendingSummary;
  cloudEnabled: boolean;
  cloudConfigured: boolean;
  conflictSnapshots: ConflictSnapshotNotice[];
  onSync: () => void;
  /** 工作区菜单「设置」：走通用设置分类。 */
  onOpenSettings: () => void;
  /** 同步浮层「去设置云同步 / 同步设置」：直达同步分类。 */
  onOpenSyncSettings: () => void;
  onOpenResources: () => void;
  onOpenTrash: () => void;
  onOpenHistory: (noteId: string, space?: "lake" | "quickNotes") => void;
  /** 261224：同步记录恢复成功 → 宿主刷新小记列表/编辑草稿。 */
  onConflictRestored?: (row: SyncConflictRow, result: { noteId: string; restoredFromHistory: boolean }) => void;
  /** 261224：同步记录恢复前先保存正在编辑的小记（false = 保存失败，中止恢复）。 */
  onConflictBeforeRestore?: (row: SyncConflictRow) => boolean | Promise<boolean>;
  onOpenNote: (noteId: string) => void;
}

interface DesktopWorkspaceMenuProps {
  visible: boolean;
  onOpenResources: () => void;
  onOpenTrash: () => void;
  onOpenSettings: () => void;
}

/** 左上工作区菜单：资源 / 回收站 / 设置（一层平铺，设置用分隔线收尾）。 */
function DesktopWorkspaceMenu({ visible, onOpenResources, onOpenTrash, onOpenSettings }: DesktopWorkspaceMenuProps) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuElRef = useRef<HTMLElement | null>(null);
  const { surfaceRef, style, placed } = usePopoverPosition({ open, anchor: triggerRef.current, align: "start", gap: 6, margin: 8 });
  const setMenuSurface = useCallback((el: HTMLElement | null) => {
    menuElRef.current = el;
    surfaceRef(el);
  }, [surfaceRef]);
  const settingsShortcut = DISPLAY_ONLY_SHORTCUTS.find((item) => item.settingId === "shortcut-settings");
  // 仅 macOS 有应用的「设置」菜单 accelerator 接线；Windows 展示 Ctrl+, 会是一个按了没反应的假提示。
  const shortcutHint = settingsShortcut && detectPlatform() === "mac" ? settingsShortcut.mac : "";

  useEffect(() => {
    if (!visible) setOpen(false);
  }, [visible]);

  // 打开后把焦点送进菜单：键盘点击/鼠标点击都能立刻用 ↑↓ 导航；Esc 关闭由 Overlay 统一处理。
  useEffect(() => {
    if (!open || !placed) return;
    menuElRef.current?.querySelector<HTMLElement>('[role="menuitem"]:not([disabled])')?.focus({ preventScroll: true });
  }, [open, placed]);

  const dismissMenu = useCallback(() => {
    setOpen(false);
    // 只有焦点本来就在菜单里（Esc / 外点）时才交还触发器；点按钮去开设置对话框时不抢焦点。
    if (menuElRef.current?.contains(document.activeElement)) triggerRef.current?.focus({ preventScroll: true });
  }, []);

  const choose = (action: () => void) => {
    setOpen(false);
    action();
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className="ln-btn ln-btn--ghost ln-btn--compact workspace-menu-trigger"
        data-workspace-menu-trigger="true"
        aria-label="Lakex 工作区菜单"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => {
          if (open) { setOpen(false); triggerRef.current?.focus({ preventScroll: true }); }
          else setOpen(true);
        }}
        onKeyDown={(event) => {
          if (!open && event.key === "ArrowDown") { event.preventDefault(); setOpen(true); }
        }}
      >
        <span>Lakex</span>
        <ChevronDown size={13} aria-hidden="true" />
      </button>
      <Menu
        open={open}
        label="工作区菜单"
        className="workspace-menu"
        onDismiss={dismissMenu}
        surfaceRef={setMenuSurface}
        style={style ?? undefined}
        ignoreOutside={(target) => Boolean(triggerRef.current?.contains(target))}
      >
        <button type="button" role="menuitem" className="ln-menu__item" data-workspace-menu-action="resources" onClick={() => choose(onOpenResources)}>
          <Paperclip size={15} aria-hidden="true" /><span className="ln-menu__label">资源</span>
        </button>
        <button type="button" role="menuitem" className="ln-menu__item" data-workspace-menu-action="trash" onClick={() => choose(onOpenTrash)}>
          <Trash size={15} aria-hidden="true" /><span className="ln-menu__label">回收站</span>
        </button>
        <div className="ln-menu__sep" role="separator" />
        <button type="button" role="menuitem" className="ln-menu__item" data-workspace-menu-action="settings" onClick={() => choose(onOpenSettings)}>
          <Settings size={15} aria-hidden="true" /><span className="ln-menu__label">设置</span>
          {shortcutHint && <span className="ln-menu__hint">{shortcutHint}</span>}
        </button>
      </Menu>
    </>
  );
}

/** 左上工作区组（261221）：工作区菜单在左，云同步 / 磁盘状态紧贴其右。
 *  同一个悬浮弹窗（复用 SyncStatusPopover）：已配置且开启 = 云端同步内容；
 *  未配置 S3 或关闭云同步 = HardDrive 磁盘图标 + 「当前仅本地」+「去设置云同步」（判据 = isCloudActive）。
 *
 *  DT-09：七个空间共用**同一个**渲染点（App 里只构造一份元素）。本组件按
 *  `DesktopWorkspaceSlotProvider` 声明的槽位推导 `visible` 与共享 ref 归属，
 *  保证 keep-alive 下只有活动副本可见且接管 ref（见 desktopWorkspaceSlot）。 */
export function DesktopTopBarLeading(props: DesktopTopBarLeadingProps) {
  const {
    desktopWorkspace, syncBtnRef, sync,
    pendingSummary, cloudEnabled, cloudConfigured, conflictSnapshots,
    onSync, onOpenSettings, onOpenSyncSettings, onOpenResources, onOpenTrash, onOpenHistory, onConflictRestored, onConflictBeforeRestore, onOpenNote,
  } = props;
  const slot = useDesktopWorkspaceSlot();
  const { visible, sharedRefs } = topBarLeadingSlotView(desktopWorkspace, slot);
  return (
    <>
      <DesktopWorkspaceMenu
        visible={visible}
        onOpenResources={onOpenResources}
        onOpenTrash={onOpenTrash}
        onOpenSettings={onOpenSettings}
      />
      <SyncStatusPopover
        buttonRef={sharedRefs ? syncBtnRef : undefined}
        visible={visible}
        sync={sync}
        pendingDocuments={pendingSummary.documents}
        pendingFolders={pendingSummary.folders}
        pendingQuickNotes={pendingSummary.quickNotes}
        pendingTags={pendingSummary.tags}
        cloudEnabled={cloudEnabled}
        cloudConfigured={cloudConfigured}
        conflictSnapshots={conflictSnapshots}
        conflictSnapshotText={conflictSnapshots.length > 0 ? "检测到远端版本差异，已保留历史快照" : null}
        onSync={onSync}
        onOpenSettings={onOpenSyncSettings}
        onOpenHistory={onOpenHistory}
        onConflictRestored={onConflictRestored}
        onConflictBeforeRestore={onConflictBeforeRestore}
        onOpenNote={onOpenNote}
      />
    </>
  );
}


export interface DesktopTopBarSearchProps {
  onOpenSearch: () => void;
}

/** 顶栏最右侧：全文搜索（原在左侧工作空间下拉里；⇧⌘F 亦可）。外观切换见「偏好设置 → 外观」。 */
export function DesktopTopBarSearch(props: DesktopTopBarSearchProps) {
  const { onOpenSearch } = props;
  return (
    <Tooltip label="全文搜索（⇧⌘F）">
      <button className="ln-iconbtn ln-iconbtn--compact" onClick={onOpenSearch} aria-label="全文搜索">
        <Search size={15} />
      </button>
    </Tooltip>
  );
}
export interface DesktopSplitButtonProps {
  /** 已打开的标签（标题 + 类型图标展示用）。 */
  openTabs: Array<{ noteId: string; title: string; kind?: string }>;
  activeNoteId: string | null;
  /** 已经在分屏中：点击 = 直接取消分屏（快捷；右栏右上角菜单里也有同一项）。 */
  splitActive: boolean;
  onEnterSplit: (noteId: string) => void;
  onExitSplit: () => void;
}

/** 顶栏右侧：文档分屏入口（左右两栏、最多两个、不同文档、临时不持久化）。
 *  未分屏时点开列出**除当前标签外**的已打开标签；已分屏时点击直接取消。 */
export function DesktopSplitButton({ openTabs, activeNoteId, splitActive, onEnterSplit, onExitSplit }: DesktopSplitButtonProps) {
  const [open, setOpen] = useState(false);
  const btnRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLElement | null>(null);
  const { surfaceRef, style } = usePopoverPosition({ open, anchor: btnRef.current, align: "end" });
  /** Menu 是 portal 到 body 的：outside-dismiss 必须把浮层表面也算「里面」，否则真实鼠标 pointerdown 会先把菜单关掉、选择被吞。 */
  const setMenuRef = useCallback((el: HTMLElement | null) => { menuRef.current = el; surfaceRef(el); }, [surfaceRef]);
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as HTMLElement;
      if (!target.closest("[data-split-menu]") && !menuRef.current?.contains(target)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);
  const candidates = openTabs.filter((t) => t.noteId !== activeNoteId);
  return (
    <span className="split-entry" data-split-menu>
      <Tooltip label={splitActive ? "分屏选项（点击取消分屏）" : "分屏：从右侧选择一个已打开的标签"}>
        <button
          ref={btnRef}
          type="button"
          className="ln-iconbtn ln-iconbtn--compact"
          disabled={!splitActive && candidates.length === 0}
          onClick={() => {
            if (splitActive) { setOpen(false); onExitSplit(); return; }
            setOpen((o) => !o);
          }}
          aria-label="分屏"
          aria-haspopup="menu"
          aria-expanded={open}
        >
          <Columns2 size={15} />
        </button>
      </Tooltip>
      {open && (
        <Menu surfaceClassName="tab-switcher-menu" label="选择分屏标签" onDismiss={() => setOpen(false)} surfaceRef={setMenuRef} style={style ?? undefined}>
          <div className="tab-switcher-heading"><strong>选择右侧标签</strong><span>{candidates.length}</span></div>
          <div className="tab-switcher-list">
            {candidates.map((t) => (
              <Tooltip key={t.noteId} label={t.title || "无标题"}>
                <button
                  type="button"
                  className="tab-switcher-select"
                  onClick={() => { onEnterSplit(t.noteId); setOpen(false); }}
                >
                  <span className="tab-switcher-title ln-ellipsis">{t.title || "无标题"}</span>
                </button>
              </Tooltip>
            ))}
          </div>
        </Menu>
      )}
    </span>
  );
}
