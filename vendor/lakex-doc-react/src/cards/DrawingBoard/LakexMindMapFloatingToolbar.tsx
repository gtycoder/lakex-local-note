import React from "react";
import { createPortal } from "react-dom";
import type { PlaitBoard } from "@plait/core";
import type { MindElement } from "@plait/mind";
import LakexMindMapMenu, {
  BranchGlyph,
  LayoutGlyph,
  MarkerGlyph,
  ShapeGlyph,
  type MindMenuView,
} from "./LakexMindMapMenu";
import {
  addMindAbstract,
  applyMindMarker,
  canAddMindAbstract,
  getMindSelection,
} from "./mindMapMenuActions";
import { MIND_MARKER_CLICK_EVENT } from "./mindMapDecorations";
import {
  MIND_MARKER_VALUES,
  mindMarkerAriaLabel,
  type MindMarkerKind,
} from "./mindMapMenuModel";

/**
 * 画板思维导图的「悬浮条」：挂在 Drawnix 选区情景工具条（.popup-toolbar）上。
 *
 * 只有选区全是思维导图节点时才出现：结构 / 分支 / 形状 / 标记 / 添加概要。
 * 点某项 → 在按钮下方开同一个 LakexMindMapMenu（直接进对应子面板）；右键菜单不再承载导图专属功能。
 * 选区会因菜单 pointerdown/up 被清空 ⇒ pointerdown 时捕获并 pin 选区。
 */
interface Props {
  board: PlaitBoard | null;
  isZh: boolean;
  dark: boolean;
  rootRef: React.RefObject<HTMLDivElement | null>;
}

function TrashGlyph() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6" />
    </svg>
  );
}

function SummaryGlyph() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round">
      <path d="M10 4c-2.5 0-2 3-2 5 0 1.4-1 3-3 3 2 0 3 1.6 3 3 0 2-0.5 5 2 5" />
      <path d="M14 12h6" />
    </svg>
  );
}

export default function LakexMindMapFloatingToolbar({ board, isZh, dark, rootRef }: Props) {
  const [selection, setSelection] = React.useState<MindElement[] | null>(null);
  const [host, setHost] = React.useState<HTMLElement | null>(null);
  const [pinned, setPinned] = React.useState<MindElement[] | null>(null);
  const [panel, setPanel] = React.useState<{ view: MindMenuView; left: number; top: number } | null>(null);
  const [markerEdit, setMarkerEdit] = React.useState<{
    element: MindElement;
    kind: MindMarkerKind;
    value: number;
    left: number;
    top: number;
  } | null>(null);
  const selectionRef = React.useRef<MindElement[] | null>(null);
  selectionRef.current = selection;

  React.useEffect(() => {
    if (!board) return;
    let lastSig = "";
    const check = () => {
      const live = getMindSelection(board);
      const sig = live ? live.map((element) => element.id).join("|") : "";
      if (sig !== lastSig) {
        lastSig = sig;
        setSelection(live);
      }
      const nextHost = rootRef.current?.querySelector<HTMLElement>(".popup-toolbar .stack_horizontal") ?? null;
      setHost((previous) => (previous === nextHost ? previous : nextHost));
    };
    const observer = new MutationObserver(check);
    if (rootRef.current) observer.observe(rootRef.current, { childList: true, subtree: true });
    const timer = window.setInterval(check, 150);
    check();
    return () => {
      observer.disconnect();
      window.clearInterval(timer);
    };
  }, [board, rootRef]);

  const closePanel = React.useCallback(() => {
    setPanel(null);
    setPinned(null);
  }, []);

  // 点 node 内联标记（mindMapDecorations 派发的 CustomEvent）→ 在标记旁边弹「同类型 1-7 + 删除」。
  React.useEffect(() => {
    if (!board) return;
    const onMarkerClick = (event: Event) => {
      const detail = (event as CustomEvent).detail as {
        board?: PlaitBoard;
        element?: MindElement;
        kind?: MindMarkerKind;
        value?: number;
        rect?: DOMRect;
      } | undefined;
      if (!detail || detail.board !== board || !detail.element || !detail.kind || !detail.rect) return;
      const rect = detail.rect;
      setMarkerEdit({
        element: detail.element,
        kind: detail.kind,
        value: detail.value ?? 0,
        left: Math.max(8, Math.min(rect.left, window.innerWidth - 260)),
        top: Math.min(window.innerHeight - 64, rect.bottom + 6),
      });
    };
    window.addEventListener(MIND_MARKER_CLICK_EVENT, onMarkerClick);
    return () => window.removeEventListener(MIND_MARKER_CLICK_EVENT, onMarkerClick);
  }, [board]);

  React.useEffect(() => {
    if (!markerEdit || !board) return;
    const closeOrDelete = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMarkerEdit(null);
        return;
      }
      if (event.key === "Delete" || event.key === "Backspace") {
        event.preventDefault();
        applyMindMarker(board, [markerEdit.element], markerEdit.kind, markerEdit.value);
        setMarkerEdit(null);
      }
    };
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Element | null;
      if (target?.closest?.(".lakex-mind-marker-edit, [data-mind-marker]")) return;
      setMarkerEdit(null);
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("keydown", closeOrDelete, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("keydown", closeOrDelete, true);
    };
  }, [markerEdit, board]);

  React.useEffect(() => {
    if (!panel) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Element | null;
      if (target?.closest?.(".lakex-mind-toolbar-panel, .lakex-mind-toolbar")) return;
      closePanel();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") closePanel();
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("keydown", onKeyDown, true);
    };
  }, [panel, closePanel]);

  if (!board) return null;
  const live = selection && selection.length ? selection : null;
  const activeElements = pinned ?? live;
  const isZhLabel = (zh: string, en: string) => (isZh ? zh : en);
  const canAbstract = canAddMindAbstract(live ?? []);

  const rememberSelection = () => {
    const fresh = getMindSelection(board);
    if (fresh && fresh.length) setPinned(fresh);
  };

  const openPanel = (view: MindMenuView, event: React.MouseEvent<HTMLButtonElement>) => {
    const chosen = getMindSelection(board) ?? selectionRef.current ?? pinned;
    if (!chosen || !chosen.length) return;
    setPinned(chosen);
    const rect = event.currentTarget.getBoundingClientRect();
    setPanel({
      view,
      left: Math.max(8, Math.min(rect.left, window.innerWidth - 236)),
      top: Math.min(window.innerHeight - 320, rect.bottom + 6),
    });
  };

  const toolbar = live && host
    ? createPortal(
        <div className="lakex-mind-toolbar" data-lakex-mind-toolbar="true">
          <button
            type="button"
            className="lakex-mind-toolbar__btn"
            data-mind-toolbar-action="layout"
            aria-label={isZhLabel("结构", "Structure")}
            title={isZhLabel("结构", "Structure")}
            onPointerDown={rememberSelection}
            onClick={(event) => openPanel("layout", event)}
          ><LayoutGlyph kind="standard" /></button>
          <button
            type="button"
            className="lakex-mind-toolbar__btn"
            data-mind-toolbar-action="branch"
            aria-label={isZhLabel("分支", "Branch")}
            title={isZhLabel("分支", "Branch")}
            onPointerDown={rememberSelection}
            onClick={(event) => openPanel("branch", event)}
          ><BranchGlyph kind="bight" /></button>
          <button
            type="button"
            className="lakex-mind-toolbar__btn"
            data-mind-toolbar-action="shape"
            aria-label={isZhLabel("形状", "Shape")}
            title={isZhLabel("形状", "Shape")}
            onPointerDown={rememberSelection}
            onClick={(event) => openPanel("shape", event)}
          ><ShapeGlyph kind="round-rectangle" /></button>
          <button
            type="button"
            className="lakex-mind-toolbar__btn"
            data-mind-toolbar-action="markers"
            aria-label={isZhLabel("标记", "Markers")}
            title={isZhLabel("标记", "Markers")}
            onPointerDown={rememberSelection}
            onClick={(event) => openPanel("markers", event)}
          ><MarkerGlyph kind="priority" value={3} /></button>
          <button
            type="button"
            className="lakex-mind-toolbar__btn"
            data-mind-toolbar-action="abstract"
            aria-label={isZhLabel("添加概要", "Add summary")}
            title={isZhLabel("添加概要", "Add summary")}
            disabled={!canAbstract}
            onPointerDown={rememberSelection}
            onClick={() => {
              if (!activeElements || !canAddMindAbstract(activeElements)) return;
              addMindAbstract(board, activeElements);
              closePanel();
            }}
          ><SummaryGlyph /></button>
        </div>,
        host,
      )
    : null;

  const markerEditNode = markerEdit && board
    ? createPortal(
        <div
          className="lakex-mind-marker-edit"
          data-mind-marker-edit="true"
          data-theme={dark ? "dark" : "light"}
          role="menu"
          aria-label={isZhLabel("更换标记", "Change marker")}
          style={{ left: markerEdit.left, top: markerEdit.top }}
          onContextMenu={(event) => { event.preventDefault(); event.stopPropagation(); }}
        >
          {MIND_MARKER_VALUES.map((value) => {
            const checked = value === markerEdit.value;
            return (
              <button
                key={value}
                type="button"
                className="lakex-mind-marker-edit__choice"
                role="menuitemradio"
                aria-checked={checked}
                aria-label={mindMarkerAriaLabel(markerEdit.kind, value, isZh)}
                title={mindMarkerAriaLabel(markerEdit.kind, value, isZh)}
                data-mind-marker-edit-value={value}
                data-active={checked ? "true" : undefined}
                onClick={() => {
                  if (value !== markerEdit.value) {
                    applyMindMarker(board, [markerEdit.element], markerEdit.kind, value);
                  }
                  setMarkerEdit(null);
                }}
              >
                <MarkerGlyph kind={markerEdit.kind} value={value} />
              </button>
            );
          })}
          <span className="lakex-mind-marker-edit__divider" aria-hidden="true" />
          <button
            type="button"
            className="lakex-mind-marker-edit__delete"
            data-mind-marker-edit-delete="true"
            aria-label={isZhLabel("删除标记", "Delete marker")}
            title={isZhLabel("删除标记", "Delete marker")}
            onClick={() => {
              applyMindMarker(board, [markerEdit.element], markerEdit.kind, markerEdit.value);
              setMarkerEdit(null);
            }}
          ><TrashGlyph /></button>
        </div>,
        document.body,
      )
    : null;

  const panelNode = panel && activeElements
    ? createPortal(
        <div
          className="lakex-board-context-menu lakex-board-context-menu--mind lakex-mind-toolbar-panel"
          role="menu"
          aria-label={isZhLabel("思维导图", "Mind map")}
          data-theme={dark ? "dark" : "light"}
          style={{ left: panel.left, top: panel.top }}
          onContextMenu={(event) => { event.preventDefault(); event.stopPropagation(); }}
        >
          <LakexMindMapMenu
            key={panel.view}
            board={board}
            elements={activeElements}
            isZh={isZh}
            initialView={panel.view}
            onBack={closePanel}
            onClose={closePanel}
          />
        </div>,
        document.body,
      )
    : null;

  return (
    <>
      {toolbar}
      {panelNode}
      {markerEditNode}
    </>
  );
}

