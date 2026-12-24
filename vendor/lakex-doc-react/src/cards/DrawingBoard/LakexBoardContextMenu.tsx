import React from "react";
import { createPortal } from "react-dom";
import {
  addSelectedElement,
  clearSelectedElement,
  deleteFragment,
  duplicateElements,
  getSelectedElements,
  type PlaitBoard,
  type PlaitElement,
} from "@plait/core";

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
  onAddToMaterialLibrary,
}: Props) {
  const menuRef = React.useRef<HTMLDivElement | null>(null);
  const isZh = locale === "zh-CN";
  const selected = board ? getSelectedElements(board) : [];
  /**
   * 左键预选 → 右键开菜单 → 点菜单项这一路，pointerup 会先 clearSelectedElement，
   * 所以渲染时 `selected` 可能已经变空（菜单还在）。打开菜单那一刻把选区快照下来，
   * 菜单动作（创建副本 / 删除）用这份捕获的选区，不依赖当前选区。
   */
  const [selectionSnapshot, setSelectionSnapshot] = React.useState<PlaitElement[]>([]);
  React.useEffect(() => {
    if (!position) return;
    setSelectionSnapshot(board ? getSelectedElements(board) : []);
  }, [position, board]);
  const actionSelection = selected.length ? selected : selectionSnapshot;
  const hasSelection = actionSelection.length > 0 || hasContextSelection;
  const labels = isZh
    ? {
        addText: "添加文字",
        addShape: "添加图形",
        addLine: "添加连线",
        duplicate: "创建副本",
        addMaterial: "添加到素材库",
        delete: "删除",
      }
    : {
        addText: "Add text",
        addShape: "Add shape",
        addLine: "Add connector",
        duplicate: "Duplicate",
        addMaterial: "Add to material library",
        delete: "Delete",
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

  if (!board || !position || typeof document === "undefined") return null;

  const left = Math.max(8, Math.min(position.x, window.innerWidth - 208));
  const top = Math.max(8, Math.min(position.y, window.innerHeight - 300));
  const run = (action: () => void) => {
    action();
    onClose();
  };

  return createPortal(
    <div
      ref={menuRef}
      className="lakex-board-context-menu"
      role="menu"
      aria-label={isZh ? "画板菜单" : "Board menu"}
      data-theme={dark ? "dark" : "light"}
      style={{ left, top }}
      onContextMenu={(event) => {
        event.preventDefault();
        event.stopPropagation();
      }}
    >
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
        onClick={() => run(() => duplicateElements(board, actionSelection))}
      ><span>{labels.duplicate}</span><kbd>⌘+D</kbd></button>
      <button
        type="button"
        role="menuitem"
        disabled={!hasSelection}
        onClick={() => run(() => onAddToMaterialLibrary())}
      ><span>{labels.addMaterial}</span></button>
      <button
        type="button"
        role="menuitem"
        data-context-action="delete"
        disabled={!hasSelection}
        onClick={() => run(() => {
          // 用选区恢复后走 @plait/core 的 deleteFragment：它会先 getDeletedFragment() 展开
          // 绑定箭头 / minimal 的 sibling count / abstract range 等依赖，raw board.deleteFragment 不会。
          clearSelectedElement(board);
          addSelectedElement(board, actionSelection);
          deleteFragment(board);
        })}
      ><span>{labels.delete}</span><kbd>⌫</kbd></button>
    </div>,
    document.body,
  );
}
