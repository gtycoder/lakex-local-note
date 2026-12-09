/**
 * 卡头 ViewBar：表格 / 看板 / 画册 三种视图类型 + 当前视图名。
 *
 * 编辑态点类型 = 切到该类型**已有的第一个视图**；没有就新建一个（core ops.addView 会同时切 active）。
 * 只读态默认只展示当前视图名；移动端只读卡会传入 onSwitchType —— 此时渲染导航按钮，
 * 但**只改组件本地 state**（由调用方保证不写卡值），不新建视图、不调 updateCardValue。
 */
import { Columns3, LayoutGrid, Table2 } from "lucide-react";
import type { BitableViewType } from "../../../core/bitable/types.js";
import type { DataTableCardValue } from "../../../core/dataTableCard/value.js";
import { activeViewOf, renderKindOf } from "./model.js";

export interface ViewBarProps {
  value: DataTableCardValue;
  mode: "edit" | "view";
  onSwitchType?: (type: BitableViewType) => void;
}

const VIEW_TABS: ReadonlyArray<{ type: BitableViewType; label: string; Icon: typeof Table2 }> = [
  { type: "grid", label: "表格", Icon: Table2 },
  { type: "kanban", label: "看板", Icon: Columns3 },
  { type: "gallery", label: "画册", Icon: LayoutGrid },
];

export function ViewBar({ value, mode, onSwitchType }: ViewBarProps) {
  const view = activeViewOf(value);
  const activeKind = renderKindOf(view);
  const viewName = view?.name || "表格";
  const readOnly = mode === "view";
  /** 只读态没有回调 = 纯静态展示（桌面阅读态）；有回调 = 移动端只读导航。 */
  const canSwitch = !readOnly || typeof onSwitchType === "function";

  return (
    <div className="lake-data-table__viewbar" data-mode={mode}>
      {canSwitch
        ? VIEW_TABS.map(({ type, label, Icon }) => (
          <button
            key={type}
            type="button"
            className={"lake-data-table__viewtab" + (activeKind === type ? " is-active" : "")}
            aria-pressed={activeKind === type}
            onClick={() => onSwitchType?.(type)}
          >
            <Icon size={14} aria-hidden="true" />
            <span>{label}</span>
          </button>
        ))
        : <span className="lake-data-table__viewtab is-active">{VIEW_TABS.find((tab) => tab.type === activeKind)?.label ?? "表格"}</span>}
      <span className="lake-data-table__viewname" title="当前视图名">{viewName}</span>
    </div>
  );
}
