/**
 * 卡头 ViewBar：表格 / 看板 / 画册 三种视图类型 + 当前视图名 + 筛选/排序入口。
 *
 * 编辑态点类型 = 切到该类型**已有的第一个视图**；没有就新建一个（core ops.addView 会同时切 active）。
 * 只读态默认只展示当前视图名；移动端只读卡会传入 onSwitchType —— 此时渲染导航按钮，
 * 但**只改组件本地 state**（由调用方保证不写卡值），不新建视图、不调 updateCardValue。
 *
 * 筛选 / 排序入口**只在编辑态渲染**：桌面阅读态与移动端只读都不给编辑面，但视图里已保存的
 * 筛选/排序仍由 ViewBody 统一应用（纯展示）。
 */
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { ArrowUpDown, Columns3, LayoutGrid, ListFilter, Table2, TableProperties } from "lucide-react";
import type {
  BitableField,
  BitableFilterJoin,
  BitableFilterNode,
  BitableSortRule,
  BitableViewType,
} from "../../../core/bitable/types.js";
import type { DataTableCardValue } from "../../../core/dataTableCard/value.js";
import { activeViewOf, renderKindOf } from "./model.js";
import { Popover } from "../../../components/ui/Overlay";
import { usePopoverPosition } from "../../../hooks/usePopoverPosition";
// 面板按需加载：BitableFilterEditor 会带进 bitableCells（关系选择器/日历/色板），
// 静态 import 会把它们塞进移动端入口的 modulepreload 图（预算 12，实测 13）。
// 只在编辑态打开面板时加载，移动端只读永远不下载。
const FilterPanel = lazy(() => import("./ViewRulePanels.js").then((m) => ({ default: m.FilterPanel })));
const SortPanel = lazy(() => import("./ViewRulePanels.js").then((m) => ({ default: m.SortPanel })));
import { sanitizeFilterNodes, sanitizeSortRules, viewConfigCountsOf } from "./viewData.js";

export interface ViewBarProps {
  value: DataTableCardValue;
  mode: "edit" | "view";
  onSwitchType?: (type: BitableViewType) => void;
  /** 编辑态：把筛选/排序写回**当前视图**（父层一次 applyDraft）；返回 false = 卡值触顶未写。 */
  onPatchViewConfig?: (patch: { filters?: BitableFilterNode[]; filterOperator?: BitableFilterJoin; sorts?: BitableSortRule[] }) => boolean;
  /** 编辑态：「转为多维表文档」入口（父层负责确认框与执行）；只读态不传 = 不渲染。 */
  onConvertToBitable?: () => void;
}

const VIEW_TABS: ReadonlyArray<{ type: BitableViewType; label: string; Icon: typeof Table2 }> = [
  { type: "grid", label: "表格", Icon: Table2 },
  { type: "kanban", label: "看板", Icon: Columns3 },
  { type: "gallery", label: "画册", Icon: LayoutGrid },
];

type PanelKind = "filter" | "sort";

export function ViewBar({ value, mode, onSwitchType, onPatchViewConfig, onConvertToBitable }: ViewBarProps) {
  const view = activeViewOf(value);
  const activeKind = renderKindOf(view);
  const viewName = view?.name || "表格";
  const readOnly = mode === "view";
  /** 只读态没有回调 = 纯静态展示（桌面阅读态）；有回调 = 移动端只读导航。 */
  const canSwitch = !readOnly || typeof onSwitchType === "function";
  const canEditRules = !readOnly && typeof onPatchViewConfig === "function";
  const canConvert = !readOnly && typeof onConvertToBitable === "function";

  const [panel, setPanel] = useState<PanelKind | null>(null);
  const filterAnchor = useRef<HTMLButtonElement | null>(null);
  const sortAnchor = useRef<HTMLButtonElement | null>(null);
  const filterPosition = usePopoverPosition({ open: panel === "filter", anchor: filterAnchor.current, width: 620, gap: 4, margin: 8 });
  const sortPosition = usePopoverPosition({ open: panel === "sort", anchor: sortAnchor.current, width: 380, gap: 4, margin: 8 });

  const counts = viewConfigCountsOf(view);
  const fields: readonly BitableField[] = value.fields;

  // 视图被切换 / 外部改写时，草稿面板必须关掉（下次打开从新配置重新起稿）。
  const viewId = view?.id;
  useEffect(() => { setPanel(null); }, [viewId]);

  /** 保存筛选：无改动 = 成功关闭（不产生一次无意义撤销事务）；有改动 = 一次 patchView。 */
  const saveFilters = (filters: BitableFilterNode[], operator: BitableFilterJoin): boolean => {
    if (!view) return false;
    const current = sanitizeFilterNodes(view.filters);
    const currentOperator = view.filterOperator ?? "and";
    // 清空 = 连「结构性脏数据」一起清（原始数组非空但全被归一掉时也算改动），否则脏规则永远清不掉。
    const unchanged = filters.length === 0
      ? (!view.filters || view.filters.length === 0) && !view.filterOperator
      : JSON.stringify(filters) === JSON.stringify(current) && operator === currentOperator;
    if (unchanged) return true;
    return onPatchViewConfig?.(filters.length > 0
      ? { filters, filterOperator: operator }
      : { filters: undefined, filterOperator: undefined }) ?? false;
  };

  /** 保存排序：无改动 = 成功关闭；有改动 = 一次 patchView。 */
  const saveSorts = (sorts: BitableSortRule[]): boolean => {
    if (!view) return false;
    if (sorts.length === 0 && (!view.sorts || view.sorts.length === 0)) return true;
    if (JSON.stringify(sorts) === JSON.stringify(sanitizeSortRules(view.sorts))) return true;
    return onPatchViewConfig?.({ sorts: sorts.length > 0 ? sorts : undefined }) ?? false;
  };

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

      {canEditRules && (
        <>
          <button
            ref={filterAnchor}
            type="button"
            className={"ln-btn ln-btn--ghost ln-btn--compact lake-data-table__viewtool" + (panel === "filter" ? " is-selected" : "")}
            aria-haspopup="dialog"
            aria-expanded={panel === "filter"}
            aria-label={counts.filters > 0 ? "筛选（" + counts.filters + " 条）" : "筛选"}
            title="筛选当前视图"
            onClick={() => setPanel((open) => (open === "filter" ? null : "filter"))}
          >
            <ListFilter size={14} aria-hidden="true" />
            <span>筛选</span>
            {counts.filters > 0 && <span className="lake-data-table__viewtool-count" aria-hidden="true">{counts.filters}</span>}
          </button>
          <button
            ref={sortAnchor}
            type="button"
            className={"ln-btn ln-btn--ghost ln-btn--compact lake-data-table__viewtool" + (panel === "sort" ? " is-selected" : "")}
            aria-haspopup="dialog"
            aria-expanded={panel === "sort"}
            aria-label={counts.sorts > 0 ? "排序（" + counts.sorts + " 条）" : "排序"}
            title="排序当前视图"
            onClick={() => setPanel((open) => (open === "sort" ? null : "sort"))}
          >
            <ArrowUpDown size={14} aria-hidden="true" />
            <span>排序</span>
            {counts.sorts > 0 && <span className="lake-data-table__viewtool-count" aria-hidden="true">{counts.sorts}</span>}
          </button>
        </>
      )}

      {canConvert && (
        <button
          type="button"
          className="ln-btn ln-btn--ghost ln-btn--compact"
          title="转为多维表文档（独立文档，不再受卡值上限约束）"
          onClick={() => onConvertToBitable?.()}
        >
          <TableProperties size={14} aria-hidden="true" />
          <span>转为多维表</span>
        </button>
      )}

      {canEditRules && panel === "filter" && view && (
        <Popover
          open
          onDismiss={() => setPanel(null)}
          label="筛选"
          surfaceRef={filterPosition.surfaceRef}
          style={filterPosition.style ?? { visibility: "hidden" }}
          ignoreOutside={(target) => Boolean(filterAnchor.current?.contains(target))}
        >
          <Suspense fallback={null}>
            <FilterPanel
              fields={fields}
              saved={{ filters: sanitizeFilterNodes(view.filters), operator: view.filterOperator ?? "and" }}
              onSave={saveFilters}
              onClose={() => setPanel(null)}
            />
          </Suspense>
        </Popover>
      )}

      {canEditRules && panel === "sort" && view && (
        <Popover
          open
          onDismiss={() => setPanel(null)}
          label="排序"
          surfaceRef={sortPosition.surfaceRef}
          style={sortPosition.style ?? { visibility: "hidden" }}
          ignoreOutside={(target) => Boolean(sortAnchor.current?.contains(target))}
        >
          <Suspense fallback={null}>
            <SortPanel
              fields={fields}
              saved={sanitizeSortRules(view.sorts)}
              onSave={saveSorts}
              onClose={() => setPanel(null)}
            />
          </Suspense>
        </Popover>
      )}
    </div>
  );
}
