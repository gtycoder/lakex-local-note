/**
 * 移动端表格编辑态 dock：视觉与几何复用文档 `med-toolbar`（浮动玻璃条 / 49px 上限按钮 / med-toggle 开态）。
 *
 * - 一级按钮顺序 ＝ ＋插入 | T | 数据 | 视图 | ⋯更多 | 撤销 | 重做，右侧固定键盘。
 * - 展开时类别按钮变 ✕（.med-btn.med-toggle.med-open），再点收面板并放回键盘。
 * - 表格特有类别只保留 `.mb-usheet-dock` 宿主标记（键盘审计 / spacer 计算），不再另写一套按钮几何。
 */
import { Filter, Keyboard, KeyboardOff, LayoutGrid, MoreHorizontal, Plus, Redo, Type, Undo, X } from "lucide-react";
import { SHEET_DOCK_ITEMS, type SheetDockId } from "./usheetChromeModel";

const DOCK_ICONS: Record<SheetDockId, typeof Plus> = {
  insert: Plus,
  format: Type,
  data: Filter,
  view: LayoutGrid,
  more: MoreHorizontal,
};

export interface SheetDockProps {
  open: SheetDockId | null;
  keyboardOpen: boolean;
  canUndo: boolean;
  canRedo: boolean;
  onToggle: (id: SheetDockId) => void;
  onUndo: () => void;
  onRedo: () => void;
  onKeyboard: () => void;
}

export function SheetDock({ open, keyboardOpen, canUndo, canRedo, onToggle, onUndo, onRedo, onKeyboard }: SheetDockProps) {
  const kbLabel = open ? "收起面板" : keyboardOpen ? "收起键盘" : "展开键盘";
  return (
    <div className="mb-usheet-dock med-toolbar mb-glass" data-prevent-swipe role="toolbar" aria-label="表格工具">
      <div className="med-toolbar-scroll">
        {SHEET_DOCK_ITEMS.map((item) => {
          const Icon = DOCK_ICONS[item.id];
          const active = open === item.id;
          return (
            <button
              key={item.id}
              type="button"
              className={"med-btn med-toggle" + (active ? " med-open" : "")}
              aria-label={active ? "关闭" + item.label : item.label}
              title={item.label}
              aria-pressed={active}
              onClick={() => onToggle(item.id)}
            >
              {active ? <X size={20} /> : <Icon size={20} />}
            </button>
          );
        })}
        <button type="button" className="med-btn" aria-label="撤销" title="撤销" disabled={!canUndo} onClick={onUndo}>
          <Undo size={19} />
        </button>
        <button type="button" className="med-btn" aria-label="重做" title="重做" disabled={!canRedo} onClick={onRedo}>
          <Redo size={19} />
        </button>
      </div>
      <button type="button" className="med-btn med-btn--kb mb-usheet-dock__kb" aria-label={kbLabel} title={kbLabel} onClick={onKeyboard}>
        {keyboardOpen && !open ? <KeyboardOff size={19} /> : <Keyboard size={19} />}
      </button>
    </div>
  );
}

export default SheetDock;
