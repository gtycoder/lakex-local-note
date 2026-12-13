/** 桌面顶栏（§20 Phase C 收尾：topBarLeading 与右侧搜索钮从 App.tsx 移出）。
 *  261213 用户定稿：一级空间入口搬到左侧常驻活动轨（DesktopActivityRail）；
 *  顶栏左侧只显示「当前空间」（图标 + 名，不再带 ▾ / 不再弹菜单）。 */
import { Columns2, Search } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { Menu } from "../components/ui/Overlay";
import { Tooltip } from "../components/ui/Tooltip";
import { usePopoverPosition } from "../hooks/usePopoverPosition";
import { SyncStatusPopover } from "../components/app/SyncStatusPopover";
import { topBarLeadingSlotView, useDesktopWorkspaceSlot } from "./desktopWorkspaceSlot";
import { desktopNavItem } from "./spaceNav";
import type { DesktopWorkspace } from "./desktopTypes";
import type { SyncStatus, SyncPendingSummary } from "../lib/types";

export interface DesktopTopBarLeadingProps {
  desktopWorkspace: DesktopWorkspace;
  /** 共享 ref：由组件按所在槽位判断是否接管（只有活动空间那一份挂，见 desktopWorkspaceSlot）。 */
  syncBtnRef?: RefObject<HTMLButtonElement>;
  sync: SyncStatus;
  pendingSummary: SyncPendingSummary;
  cloudEnabled: boolean;
  cloudConfigured: boolean;
  conflictSnapshots: Array<{ noteId: string; title: string }>;
  onSync: () => void;
  onOpenSettings: () => void;
  onOpenHistory: (noteId: string) => void;
  onOpenNote: (noteId: string) => void;
}

/** 顶栏左侧：当前空间（261213 起**只读展示**；切换入口 = 左侧常驻活动轨）+ 存储/同步段。
 *  同一个悬浮弹窗（复用 SyncStatusPopover）：云同步已启用且配置有效 = 云端同步内容；
 *  否则 = 本地空间图标 + 「当前仅本地」内容 + 「去设置云同步」入口。
 *
 *  DT-09：多个空间共用**同一个**渲染点（App 里只构造一份元素）。本组件按
 *  `DesktopWorkspaceSlotProvider` 声明的槽位推导 `visible` 与共享 ref 归属，
 *  保证 keep-alive 下只有活动副本可见且接管 ref（见 desktopWorkspaceSlot）。 */
export function DesktopTopBarLeading(props: DesktopTopBarLeadingProps) {
  const {
    desktopWorkspace, syncBtnRef, sync,
    pendingSummary, cloudEnabled, cloudConfigured, conflictSnapshots,
    onSync, onOpenSettings, onOpenHistory, onOpenNote,
  } = props;
  const slot = useDesktopWorkspaceSlot();
  const { visible, sharedRefs } = topBarLeadingSlotView(desktopWorkspace, slot);
  const space = desktopNavItem(desktopWorkspace);
  return (
    <>
      <div className="toolbar__item toolbar__workspace toolbar__current-space">
        <span className="toolbar__space-ico" aria-hidden="true"><space.Icon size={12} /></span>
        <span className="toolbar__text">{space.label}</span>
      </div>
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
        onOpenSettings={onOpenSettings}
        onOpenHistory={onOpenHistory}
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
      <button className="toolbar__item" onClick={onOpenSearch} aria-label="全文搜索">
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
          className="toolbar__item"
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
