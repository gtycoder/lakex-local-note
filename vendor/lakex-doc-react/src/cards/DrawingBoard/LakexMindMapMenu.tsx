/**
 * 画板右键菜单里的「思维导图」子面板。
 *
 * 一轮只做四件核心能力（外加原生节点形状与默认单根预设）：
 *   结构（9 种 plait 原生 layout）/ 分支样式（bight、polyline）/
 *   标记（优先级 1-7、进度 1-7、旗帜 1-7）/ 概要（多选 + 可多个，plait abstract）。
 * 入口全部走父菜单的 state 切换（不使用嵌套 portal，不存在重复菜单）。
 */
import React from "react";
import type { PlaitBoard } from "@plait/core";
import type { MindElement } from "@plait/mind";
import {
  MIND_BRANCH_SHAPE_OPTIONS,
  MIND_FLAG_COLORS,
  MIND_LAYOUT_OPTIONS,
  MIND_MARKER_GROUPS,
  MIND_MARKER_VALUES,
  MIND_NODE_SHAPE_OPTIONS,
  MIND_PRIORITY_COLORS,
  MIND_PROGRESS_RATIOS,
  describeMindMarkers,
  hasMindMarkers,
  mindMarkerAriaLabel,
  type MindBranchShapeKey,
  type MindLayoutKey,
  type MindMarkerKind,
  type MindNodeShapeKey,
} from "./mindMapMenuModel";
import {
  addMindAbstract,
  applyMindBranchShape,
  applyMindLayout,
  applyMindMarker,
  applyMindShape,
  canAddMindAbstract,
  clearMindMarkers,
  getCommonMindBranchShape,
  getCommonMindLayout,
  getCommonMindMarker,
  getCommonMindShape,
  getMindLayoutChoices,
} from "./mindMapMenuActions";

export type MindMenuView = "root" | "layout" | "branch" | "shape" | "markers";

interface Props {
  board: PlaitBoard;
  elements: MindElement[];
  isZh: boolean;
  /** 悬浮条直接打开某一类（结构 / 分支 / 形状 / 标记）；默认 root 列表。 */
  initialView?: MindMenuView;
  onBack: () => void;
  onClose: () => void;
}

export function LayoutGlyph({ kind }: { kind: MindLayoutKey }) {
  const props = {
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.5,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
  };
  const rightTree = (
    <>
      <rect x={1.5} y={8} width={7} height={8} rx={2} {...props} />
      <path d="M8.5 12H12" {...props} />
      <path d="M12 12C15 12 15 4 18 4H22" {...props} />
      <path d="M12 12H22" {...props} />
      <path d="M12 12C15 12 15 20 18 20H22" {...props} />
    </>
  );
  if (kind === "standard") {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <rect x={8} y={8} width={8} height={8} rx={2} {...props} />
        <path d="M8 12H2M16 12H22M12 8V2M12 16V22" {...props} />
      </svg>
    );
  }
  if (kind === "left") {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <g transform="translate(24 0) scale(-1 1)">{rightTree}</g>
      </svg>
    );
  }
  if (kind === "right") return <svg viewBox="0 0 24 24" aria-hidden="true">{rightTree}</svg>;
  if (kind === "upward" || kind === "downward") {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <g transform={kind === "upward" ? "rotate(-90 12 12)" : "rotate(90 12 12)"}>{rightTree}</g>
      </svg>
    );
  }
  const topFirst = kind === "right-top-indented" || kind === "left-top-indented";
  const mirrored = kind === "left-top-indented" || kind === "left-bottom-indented";
  const indented = topFirst ? (
    <>
      <rect x={1.5} y={1.5} width={8} height={5} rx={1.5} {...props} />
      <path d="M5.5 6.5V21M5.5 11H16M5.5 15H21M5.5 19H13" {...props} />
    </>
  ) : (
    <>
      <rect x={1.5} y={17.5} width={8} height={5} rx={1.5} {...props} />
      <path d="M5.5 17.5V3M5.5 13H16M5.5 9H21M5.5 5H13" {...props} />
    </>
  );
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      {mirrored ? <g transform="translate(24 0) scale(-1 1)">{indented}</g> : indented}
    </svg>
  );
}

export function BranchGlyph({ kind }: { kind: MindBranchShapeKey }) {
  // 261222 B3：照语雀的 branch 图标——bight = 左顶点向右的三叉（上/中/下三条），
  // polyline = 左侧竖脊 + 三条水平线（顶部/中部/底部）。不再是一根单弧“一撇”。
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
      {kind === "bight" ? (
        <>
          <path d="M4 12C9 12 9.2 5 20 5" />
          <path d="M4 12H20" />
          <path d="M4 12C9 12 9.2 19 20 19" />
        </>
      ) : (
        <>
          <path d="M10 5V19" />
          <path d="M10 5H20" />
          <path d="M4 12H20" />
          <path d="M10 19H20" />
        </>
      )}
    </svg>
  );
}

export function ShapeGlyph({ kind }: { kind: MindNodeShapeKey }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round">
      {kind === "round-rectangle" ? (
        <rect x={3} y={7} width={18} height={10} rx={5} />
      ) : (
        <>
          <text x={12} y={13} textAnchor="middle" fontSize={11} fill="currentColor" stroke="none">A</text>
          <path d="M4 18H20" />
        </>
      )}
    </svg>
  );
}

export function MarkerGlyph({ kind, value }: { kind: MindMarkerKind; value: number }) {
  if (kind === "priority") {
    return (
      <svg viewBox="0 0 16 16" aria-hidden="true">
        <circle cx={8} cy={8} r={8} fill={MIND_PRIORITY_COLORS[value] ?? "#8a929c"} />
        <text x={8} y={8.2} textAnchor="middle" dominantBaseline="central" fontSize={10.5} fontWeight={700} fill="#fff">
          {value}
        </text>
      </svg>
    );
  }
  if (kind === "progress") {
    if (value <= 1) {
      return (
        <svg viewBox="0 0 16 16" aria-hidden="true">
          <circle cx={8} cy={8} r={8} fill="#989fa8" />
          <path d="M8 4.6V8L10.6 9.6" fill="none" stroke="#fff" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    }
    if (value >= 7) {
      return (
        <svg viewBox="0 0 16 16" aria-hidden="true">
          <circle cx={8} cy={8} r={8} fill="#1fa55e" />
          <path d="M4.6 8.3L7.1 10.7L11.5 5.8" fill="none" stroke="#fff" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    }
    const ratio = MIND_PROGRESS_RATIOS[value - 1] ?? 0.5;
    return (
      <svg viewBox="0 0 16 16" aria-hidden="true">
        <circle cx={8} cy={8} r={6.4} fill="none" stroke="#cfd5dc" strokeWidth={2.4} />
        <circle
          cx={8} cy={8} r={6.4} fill="none" stroke="#1fa55e" strokeWidth={2.4} strokeLinecap="round"
          pathLength={100} strokeDasharray={`${Math.round(ratio * 100)} 100`} transform="rotate(-90 8 8)"
        />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true">
      <circle cx={8} cy={8} r={8} fill={MIND_FLAG_COLORS[value] ?? "#8a929c"} />
      <path
        d="M5.1 4.2V11.8M5.1 4.4C6.7 3.2 8.1 5.2 10.7 4.1V8.2C8.1 9.3 6.7 7.3 5.1 8.5"
        fill="none" stroke="#fff" strokeWidth={1.35} strokeLinecap="round" strokeLinejoin="round"
      />
    </svg>
  );
}

export default function LakexMindMapMenu({ board, elements, isZh, initialView = "root", onBack, onClose }: Props) {
  const [view, setView] = React.useState<MindMenuView>(initialView);
  const labels = isZh
    ? { back: "返回", mind: "思维导图", structure: "结构", branch: "分支", shape: "形状", markers: "标记", addAbstract: "添加概要", clearMarkers: "清除标记", current: "当前" }
    : { back: "Back", mind: "Mind map", structure: "Structure", branch: "Branch", shape: "Shape", markers: "Markers", addAbstract: "Add summary", clearMarkers: "Clear markers", current: "Current" };
  const currentLayout = getCommonMindLayout(board, elements);
  const layoutChoices = getMindLayoutChoices(board, elements);
  const currentBranch = getCommonMindBranchShape(board, elements);
  const currentShape = getCommonMindShape(board, elements);
  const canAbstract = canAddMindAbstract(elements);
  const anyMarkers = elements.some((element) => hasMindMarkers(element));
  const layoutLabel = MIND_LAYOUT_OPTIONS.find((option) => option.key === currentLayout);
  const branchLabel = MIND_BRANCH_SHAPE_OPTIONS.find((option) => option.key === currentBranch);
  const shapeLabel = MIND_NODE_SHAPE_OPTIONS.find((option) => option.key === currentShape);

  const back = (
    <button type="button" role="menuitem" data-mind-nav="back" onClick={() => (view === "root" ? onBack() : setView("root"))}>
      <span>‹ {labels.back}</span>
    </button>
  );

  if (view === "layout") {
    return (
      <>
        {back}
        <div className="lakex-board-context-menu__divider" />
        <div className="lakex-mind-menu__heading">{labels.structure}</div>
        <div className="lakex-mind-layout-grid" role="group" aria-label={labels.structure}>
          {layoutChoices.map((option) => {
            const checked = currentLayout === option.key;
            return (
              <button
                key={option.key}
                type="button"
                role="menuitemradio"
                aria-checked={checked}
                aria-label={isZh ? option.zh : option.en}
                title={isZh ? option.zh : option.en}
                data-mind-layout={option.key}
                data-active={checked ? "true" : undefined}
                onClick={() => { applyMindLayout(board, elements, option.key); onClose(); }}
              >
                <LayoutGlyph kind={option.key} />
              </button>
            );
          })}
        </div>
      </>
    );
  }

  if (view === "branch") {
    return (
      <>
        {back}
        <div className="lakex-board-context-menu__divider" />
        <div className="lakex-mind-menu__heading">{labels.branch}</div>
        {MIND_BRANCH_SHAPE_OPTIONS.map((option) => {
          const checked = currentBranch === option.key;
          return (
            <button
              key={option.key}
              type="button"
              role="menuitemradio"
              aria-checked={checked}
              data-mind-branch={option.key}
              data-active={checked ? "true" : undefined}
              onClick={() => { applyMindBranchShape(board, elements, option.key); onClose(); }}
            >
              <span className="lakex-mind-menu__option">
                <span className="lakex-mind-menu__glyph"><BranchGlyph kind={option.key} /></span>
                <span>{isZh ? option.zh : option.en}</span>
              </span>
              {checked ? <kbd>✓</kbd> : null}
            </button>
          );
        })}
      </>
    );
  }

  if (view === "shape") {
    return (
      <>
        {back}
        <div className="lakex-board-context-menu__divider" />
        <div className="lakex-mind-menu__heading">{labels.shape}</div>
        {MIND_NODE_SHAPE_OPTIONS.map((option) => {
          const checked = currentShape === option.key;
          return (
            <button
              key={option.key}
              type="button"
              role="menuitemradio"
              aria-checked={checked}
              data-mind-shape={option.key}
              data-active={checked ? "true" : undefined}
              onClick={() => { applyMindShape(board, elements, option.key); onClose(); }}
            >
              <span className="lakex-mind-menu__option">
                <span className="lakex-mind-menu__glyph"><ShapeGlyph kind={option.key} /></span>
                <span>{isZh ? option.zh : option.en}</span>
              </span>
              {checked ? <kbd>✓</kbd> : null}
            </button>
          );
        })}
      </>
    );
  }

  if (view === "markers") {
    return (
      <>
        {back}
        <div className="lakex-board-context-menu__divider" />
        {MIND_MARKER_GROUPS.map((group) => {
          const groupLabel = isZh ? group.zh : group.en;
          const common = getCommonMindMarker(elements, group.kind);
          return (
            <div key={group.kind} className="lakex-mind-marker-group">
              <div className="lakex-mind-menu__heading">{groupLabel}</div>
              <div className="lakex-mind-marker-grid" role="group" aria-label={groupLabel}>
                {MIND_MARKER_VALUES.map((value) => {
                  const checked = common === value;
                  return (
                    <button
                      key={value}
                      type="button"
                      role="menuitemcheckbox"
                      aria-checked={checked}
                      aria-label={mindMarkerAriaLabel(group.kind, value, isZh)}
                      title={mindMarkerAriaLabel(group.kind, value, isZh)}
                      data-mind-marker-kind={group.kind}
                      data-mind-marker-value={value}
                      data-active={checked ? "true" : undefined}
                      onClick={() => { applyMindMarker(board, elements, group.kind, value); onClose(); }}
                    >
                      <MarkerGlyph kind={group.kind} value={value} />
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
        {anyMarkers ? (
          <button type="button" role="menuitem" data-mind-action="clear-markers" onClick={() => { clearMindMarkers(board, elements); onClose(); }}>
            <span>{labels.clearMarkers}</span>
          </button>
        ) : null}
      </>
    );
  }

  return (
    <>
      {back}
      <div className="lakex-board-context-menu__divider" />
      <button type="button" role="menuitem" data-mind-nav="layout" onClick={() => setView("layout")}>
        <span>{labels.structure}</span><kbd>{layoutLabel ? (isZh ? layoutLabel.zh : layoutLabel.en) : ""} ›</kbd>
      </button>
      <button type="button" role="menuitem" data-mind-nav="branch" onClick={() => setView("branch")}>
        <span>{labels.branch}</span><kbd>{branchLabel ? (isZh ? branchLabel.zh : branchLabel.en) : ""} ›</kbd>
      </button>
      <button type="button" role="menuitem" data-mind-nav="shape" onClick={() => setView("shape")}>
        <span>{labels.shape}</span><kbd>{shapeLabel ? (isZh ? shapeLabel.zh : shapeLabel.en) : ""} ›</kbd>
      </button>
      <button type="button" role="menuitem" data-mind-nav="markers" onClick={() => setView("markers")}>
        <span>{labels.markers}</span><kbd>{describeMindMarkers(elements[0], isZh)} ›</kbd>
      </button>
      <div className="lakex-board-context-menu__divider" />
      <button
        type="button"
        role="menuitem"
        data-mind-action="add-abstract"
        disabled={!canAbstract}
        title={canAbstract ? undefined : (isZh ? "请选中尚未概括的普通节点（不能是根 / 已有概要的节点）" : "Select nodes that do not already belong to a summary")}
        onClick={() => { addMindAbstract(board, elements); onClose(); }}
      >
        <span>{labels.addAbstract}</span>
      </button>
    </>
  );
}