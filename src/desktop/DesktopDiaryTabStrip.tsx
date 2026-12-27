/**
 * 日记空间顶栏（桌面，261227 从 App.tsx 抽出）：leading/trailing 槽位 + 独立日记标签条 +
 * 切换器菜单 + 标签右键菜单。行为与抽出前逐字一致（视觉原子 TabItemVisual、右键 TabContextMenu 复用）。
 */
import { useState, type ReactNode } from "react";
import { ChevronDown, X } from "lucide-react";
import { Menu } from "../components/ui/Overlay";
import { usePopoverPosition } from "../hooks/usePopoverPosition";
import { TabItemVisual } from "../features/editor/TabItemVisual";
import { TabContextMenu } from "../features/editor/TabContextMenu";
import type { OpenTab } from "./desktopTypes";

export interface DesktopDiaryTabStripProps {
  /** 已按「钉住在前、其余保持打开顺序」排好的日记标签。 */
  tabs: readonly Pick<OpenTab, "noteId" | "title">[];
  activeNoteId: string | null;
  pinnedNoteIds: ReadonlySet<string>;
  leading: ReactNode;
  trailing: ReactNode;
  onOpenTab(noteId: string): void;
  onCloseTab(noteId: string): void;
  onTogglePin(noteId: string): void;
}

export function DesktopDiaryTabStrip({
  tabs, activeNoteId, pinnedNoteIds, leading, trailing, onOpenTab, onCloseTab, onTogglePin,
}: DesktopDiaryTabStripProps) {
  /** 日记标签右键菜单（261110）：动作集与文档标签一致（关闭/关闭其他/全部/左侧/右侧/钉住），复用 TabContextMenu。 */
  const [diaryTabCtx, setDiaryTabCtx] = useState<{ noteId: string; x: number; y: number } | null>(null);
  /** 日记标签切换器（▾）：打开时按可视位置弹菜单；与文档标签的切换器同语义、数据不同。 */
  const [diaryTabMenu, setDiaryTabMenu] = useState<{ x: number; y: number } | null>(null);
  const diaryTabMenuPos = usePopoverPosition({
    open: Boolean(diaryTabMenu),
    at: diaryTabMenu,
  });

  return (
    <header className="tab-bar desktop-only" aria-label="顶栏">
      <div className="tabbar-leading">{leading}</div>
      {tabs.length > 0 && <span className="tabbar-divider" aria-hidden="true" />}
      {/* 日记空间**独立 tab 条**（261109）：只列 `space==="diary"` 的标签，与文档空间互不影响。 */}
      <div className="tab-items" role="tablist" aria-label="打开的日记">
        {tabs.map((tab) => (
          <button
            key={tab.noteId}
            type="button"
            className={"tab-item" + (tab.noteId === activeNoteId ? " active" : "") + (pinnedNoteIds.has(tab.noteId) ? " pinned" : "")}
            role="tab"
            aria-selected={tab.noteId === activeNoteId}
            title={tab.title}
            onClick={() => onOpenTab(tab.noteId)}
            onContextMenu={(event) => {
              event.preventDefault();
              event.stopPropagation();
              setDiaryTabCtx({ noteId: tab.noteId, x: event.clientX, y: event.clientY });
            }}
          >
            {/* 视觉原子与文档标签同源（features/editor/TabItemVisual）；右键动作与文档标签同源（TabContextMenu）。 */}
            <TabItemVisual
              title={tab.title}
              pinned={pinnedNoteIds.has(tab.noteId)}
              onClose={pinnedNoteIds.has(tab.noteId) ? undefined : () => onCloseTab(tab.noteId)}
            />
          </button>
        ))}
      </div>
      {/* 261214：右侧复用文档空间同一套切换器（.tab-switcher-wrap/.tab-switcher + 同款菜单结构）；
          关闭全部走标签右键菜单（TabContextMenu），不再在条上单放一个按钮。 */}
      {tabs.length > 0 && (
        <div className="tab-switcher-wrap">
          <button
            className={"tab-switcher" + (diaryTabMenu ? " open" : "")}
            aria-label={"切换日记标签，共 " + tabs.length + " 个"}
            aria-haspopup="menu"
            aria-expanded={Boolean(diaryTabMenu)}
            title={"切换标签（" + tabs.length + "）"}
            onClick={(event) => {
              const rect = event.currentTarget.getBoundingClientRect();
              setDiaryTabMenu({ x: rect.left, y: rect.bottom + 4 });
            }}
          >
            <ChevronDown size={15} />
          </button>
          {diaryTabMenu && (
            <Menu
              surfaceClassName="tab-switcher-menu"
              surfaceRef={diaryTabMenuPos.surfaceRef}
              style={diaryTabMenuPos.style ?? undefined}
              onDismiss={() => setDiaryTabMenu(null)}
              aria-label="日记标签列表"
            >
              <div className="tab-switcher-heading"><strong>打开的标签</strong><span>{tabs.length}</span></div>
              <div className="tab-switcher-list">
                {tabs.map((tab) => (
                  <div key={tab.noteId} className={"tab-switcher-item" + (tab.noteId === activeNoteId ? " active" : "")} role="menuitem">
                    <button className="tab-switcher-select" onClick={() => { setDiaryTabMenu(null); onOpenTab(tab.noteId); }} title={tab.title || "无标题"}>
                      <span className="tab-switcher-title ln-ellipsis">{tab.title || "无标题"}</span>
                    </button>
                    <button className="tab-switcher-close" onClick={() => { setDiaryTabMenu(null); onCloseTab(tab.noteId); }} aria-label={"关闭" + (tab.title || "无标题")} title={"关闭" + (tab.title || "无标题")}>
                      <X size={13} />
                    </button>
                  </div>
                ))}
              </div>
            </Menu>
          )}
        </div>
      )}
      <div className="tabbar-trailing">{trailing}</div>
      {/* 日记标签右键菜单：与文档标签同一组件（关闭/其他/全部/左右/钉住），钉住项不参与批量关闭。 */}
      {diaryTabCtx && (() => {
        const index = tabs.findIndex((tab) => tab.noteId === diaryTabCtx.noteId);
        const canCloseOthers = tabs.length > 1;
        return (
          <TabContextMenu
            x={diaryTabCtx.x}
            y={diaryTabCtx.y}
            pinned={pinnedNoteIds.has(diaryTabCtx.noteId)}
            canCloseOthers={canCloseOthers}
            hasLeft={index > 0}
            hasRight={index >= 0 && index < tabs.length - 1}
            onTogglePin={() => onTogglePin(diaryTabCtx.noteId)}
            onCloseTab={() => onCloseTab(diaryTabCtx.noteId)}
            onCloseOthers={() => { for (const tab of tabs) { if (tab.noteId !== diaryTabCtx.noteId && !pinnedNoteIds.has(tab.noteId)) onCloseTab(tab.noteId); } }}
            onCloseLeft={() => { for (const tab of tabs.slice(0, index)) { if (!pinnedNoteIds.has(tab.noteId)) onCloseTab(tab.noteId); } }}
            onCloseRight={() => { for (const tab of tabs.slice(index + 1)) { if (!pinnedNoteIds.has(tab.noteId)) onCloseTab(tab.noteId); } }}
            onCloseAll={() => { for (const tab of tabs) { if (!pinnedNoteIds.has(tab.noteId)) onCloseTab(tab.noteId); } }}
            onClose={() => setDiaryTabCtx(null)}
          />
        );
      })()}
    </header>
  );
}
