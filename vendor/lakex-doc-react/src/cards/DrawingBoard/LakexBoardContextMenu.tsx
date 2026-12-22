import React from "react";
import { createPortal } from "react-dom";
import {
  duplicateElements,
  getSelectedElements,
  type PlaitBoard,
} from "@plait/core";
import type { MindElement } from "@plait/mind";
import LakexMindMapMenu from "./LakexMindMapMenu";
import { getMindSelection } from "./mindMapMenuActions";

type Locale = "zh-CN" | "en-US";

interface Props {
  board: PlaitBoard | null;
  locale: Locale;
  dark: boolean;
  hasContextSelection: boolean;
  position: { x: number; y: number } | null;
  onClose: () => void;
  onAddText: () => void;
  onAddShape: () => void;
  onAddLine: () => void;
  onFitToCanvas: () => void;
  onActualSize: () => void;
  onAddToMaterialLibrary: () => boolean;
}

export default function LakexBoardContextMenu({
  board,
  locale,
  dark,
  hasContextSelection,
  position,
  onClose,
  onAddText,
  onAddShape,
  onAddLine,
  onFitToCanvas,
  onActualSize,
  onAddToMaterialLibrary,
}: Props) {
  const menuRef = React.useRef<HTMLDivElement | null>(null);
  const isZh = locale === "zh-CN";
  const [mindView, setMindView] = React.useState(false);
  // 点击菜单会让 plait 在 pointerup 时清掉选区（左键预选那条路径），所以进入导图子面板时
  // 把当时的导图选区快照下来；后续 transform 都作用于这份捕获的 elements，不靠当前选区。
  const [mindSelectionPinned, setMindSelectionPinned] = React.useState<MindElement[] | null>(null);
  const selected = board ? getSelectedElements(board) : [];
  const hasSelection = selected.length > 0 || hasContextSelection;
  // 选区必须全部是思维导图节点才给导图入口——混选时不能把导图属性写到几何图形上。
  const mindSelection = board ? getMindSelection(board) : null;
  const mindMenuSelection = mindSelection ?? mindSelectionPinned;
  const labels = isZh
    ? {
        addText: "添加文字",
        addShape: "添加图形",
        addLine: "添加连线",
        duplicate: "创建副本",
        addMaterial: "添加到素材库",
        mindMap: "思维导图",
        actualSize: "实际尺寸",
        fitToCanvas: "自适应",
      }
    : {
        addText: "Add text",
        addShape: "Add shape",
        addLine: "Add connector",
        duplicate: "Duplicate",
        addMaterial: "Add to material library",
        mindMap: "Mind map",
        actualSize: "Actual size",
        fitToCanvas: "Fit to canvas",
      };

  React.useEffect(() => {
    if (!position) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) onClose();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("keydown", onKeyDown, true);
    };
  }, [onClose, position]);

  // 每次重新打开菜单都从主菜单开始（否则会保留上一轮打开的子面板）。
  React.useEffect(() => {
    setMindView(false);
    setMindSelectionPinned(null);
  }, [position]);

  if (!board || !position || typeof document === "undefined") return null;

  const menuWidth = mindView ? 232 : 208;
  const left = Math.max(8, Math.min(position.x, window.innerWidth - menuWidth));
  // 导图/子面板最多约 380px 高；贴底时改用减去面板高度，避免把底部选项裁掉。
  const top = Math.max(8, Math.min(position.y, window.innerHeight - (mindView ? 420 : 300)));
  const run = (action: () => void) => {
    action();
    onClose();
  };

  return createPortal(
    <div
      ref={menuRef}
      className={"lakex-board-context-menu" + (mindView ? " lakex-board-context-menu--mind" : "")}
      role="menu"
      aria-label={isZh ? "画板菜单" : "Board menu"}
      data-theme={dark ? "dark" : "light"}
      style={{ left, top }}
      onContextMenu={(event) => {
        event.preventDefault();
        event.stopPropagation();
      }}
    >
      {mindView && mindMenuSelection ? (
        <LakexMindMapMenu
          board={board}
          elements={mindMenuSelection}
          isZh={isZh}
          onBack={() => setMindView(false)}
          onClose={onClose}
        />
      ) : (
        <>
          <button type="button" role="menuitem" onClick={() => run(onAddText)}>
            <span>{labels.addText}</span><kbd>T</kbd>
          </button>
          <button type="button" role="menuitem" onClick={() => run(onAddShape)}>
            <span>{labels.addShape}</span><kbd>S</kbd>
          </button>
          <button type="button" role="menuitem" onClick={() => run(onAddLine)}>
            <span>{labels.addLine}</span><kbd>⌘+L</kbd>
          </button>
          <div className="lakex-board-context-menu__divider" />
          <button
            type="button"
            role="menuitem"
            disabled={!hasSelection}
            onClick={() => run(() => duplicateElements(board, selected))}
          ><span>{labels.duplicate}</span><kbd>⌘+D</kbd></button>
          <button
            type="button"
            role="menuitem"
            disabled={!hasSelection}
            onClick={() => run(() => onAddToMaterialLibrary())}
          ><span>{labels.addMaterial}</span></button>
          {mindMenuSelection ? (
            <>
              <div className="lakex-board-context-menu__divider" />
              <button
                type="button"
                role="menuitem"
                aria-haspopup="menu"
                data-mind-entry="true"
                onClick={() => {
                  setMindSelectionPinned(mindSelection ?? mindSelectionPinned);
                  setMindView(true);
                }}
              >
                <span>{labels.mindMap}</span><kbd>›</kbd>
              </button>
            </>
          ) : null}
          <div className="lakex-board-context-menu__divider" />
          <button
            type="button"
            role="menuitem"
            onClick={() => run(onActualSize)}
          ><span>{labels.actualSize}</span><kbd>⌘+0</kbd></button>
          <button
            type="button"
            role="menuitem"
            onClick={() => run(onFitToCanvas)}
          ><span>{labels.fitToCanvas}</span><kbd>⌘+Shift+=</kbd></button>
        </>
      )}
    </div>,
    document.body,
  );
}
