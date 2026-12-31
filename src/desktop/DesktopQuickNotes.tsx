/**
 * 桌面小记工作区装配（§20 Phase B：从 src/App.tsx 拆出）。
 */
import type { ReactNode, Ref, RefObject } from "react";
import { QuickNotesWorkspace, type QuickNotesWorkspaceHandle } from "../features/quickNotes/QuickNotesWorkspace";
import type { TreeNode } from "../lib/types";

export interface DesktopQuickNotesProps {
  /** 与桌面文档编辑器共用的同一份偏好（字号 / 固定工具条 / 浮动工具栏）。 */
  editorPrefs?: { fontSize?: number; showToolbar?: boolean; floatingToolbar?: boolean };
  notebooks: TreeNode[];
  /** 工作区级可见性（keep-alive：隐藏时不建内核实例，避免按 0 宽度算死工具条布局） */
  visible?: boolean;
  quickNotesRef: RefObject<QuickNotesWorkspaceHandle | null>;
  /** 261221：左上工作区菜单 + 云同步/磁盘状态由 App 通过这个槽注入。 */
  topbarLeading?: ReactNode;
  /** 261217/261218：顶栏最右侧 = 全文搜索 + 云同步（与其它空间共用 App 的 trailing 尾段）。 */
  topbarTrailing?: ReactNode;
  onDirtyChange: (dirty: boolean) => void;
  onConverted: (note: import("../lib/types").NoteDocument) => void;
  /** 云同步可用（canTouchNetwork(cloudStateOf(...))）：false ⇒「保存并同步」置灰（判据在 App 里算，单一来源）。 */
  cloudReady?: boolean;
  /** Q6 空结果出口：打开全局搜索（App 注入；不传则隐藏「用全局搜索」按钮）。 */
  onOpenGlobalSearch?: () => void;
}

export function DesktopQuickNotes(props: DesktopQuickNotesProps) {
  const { notebooks, visible = true, quickNotesRef, topbarLeading, topbarTrailing, onDirtyChange, onConverted, cloudReady = true, editorPrefs, onOpenGlobalSearch } = props;
  return (
    <>
      <header className="tab-bar desktop-only" aria-label="顶栏">
        {topbarLeading && <div className="tabbar-leading">{topbarLeading}</div>}
        <div className="tab-items" />
        {topbarTrailing && <div className="tabbar-trailing">{topbarTrailing}</div>}
      </header>
      <QuickNotesWorkspace ref={quickNotesRef as Ref<QuickNotesWorkspaceHandle>} notebooks={notebooks} visible={visible} cloudReady={cloudReady} onDirtyChange={onDirtyChange} onConverted={onConverted} editorPrefs={editorPrefs} onOpenGlobalSearch={onOpenGlobalSearch} />
    </>
  );
}
