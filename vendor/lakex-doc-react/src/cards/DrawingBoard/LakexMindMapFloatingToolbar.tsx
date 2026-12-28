import React from "react";
import { createPortal } from "react-dom";
import { addSelectedElement, clearSelectedElement, PlaitBoard, PlaitElement } from "@plait/core";
import { getFontSizeByMindElement } from "@plait/mind";
import type { MindElement } from "@plait/mind";
import { getTextManages } from "@plait/common";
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
  getCommonMindBranchShape,
  getCommonMindLayout,
  getCommonMindShape,
  getCommonMindTextMark,
  getMindSelection,
  toggleMindTextMark,
  type MindTextMark,
} from "./mindMapMenuActions";
import { MIND_MARKER_CLICK_EVENT } from "./mindMapDecorations";
import {
  MIND_MARKER_VALUES,
  mindMarkerAriaLabel,
  type MindMarkerKind,
} from "./mindMapMenuModel";

/**
 * 画板思维导图的「选区悬浮条」——叠加在 Drawnix 原 .popup-toolbar 内（261222 B5 起）：
 * 原条里加 结构 / 分支 | 形状 | 文字样式 / 标记 | 概要，并保留原字号、字体色、边框、填充、更多。
 * 整条按节点文本包围盒居中浮在节点上方；T 面板（B17 起）只剩 B/I/S/U 四样式，侧边弹出。
 * 所有菜单选中元素仍靠 pointerdown 时捕获的 pinned 选区（pointerup 会清选区）。
 */
interface Props {
  board: PlaitBoard | null;
  isZh: boolean;
  dark: boolean;
  rootRef: React.RefObject<HTMLDivElement | null>;
}

type PanelView = MindMenuView;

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


function AddIconGlyph() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round">
      <circle cx="10.5" cy="10.5" r="7" />
      <path d="M7.4 12.4c1 1.6 2.4 2.4 4.1 2.4 1.1 0 2.1-.3 2.9-.9" />
      <circle cx="8.3" cy="8.8" r="0.8" fill="currentColor" stroke="none" />
      <circle cx="12.5" cy="8.8" r="0.8" fill="currentColor" stroke="none" />
      <path d="M19.5 15.5v6M16.5 18.5h6" />
    </svg>
  );
}

/** 261222 B17：T 只保留 B/I/S/U；字号与原文字颜色已恢复到一级 popup-toolbar（Drawnix 原控件）。 */
function TextStylePanel({
  board,
  elements,
  isZh,
  onRefresh,
}: {
  board: PlaitBoard;
  elements: MindElement[];
  isZh: boolean;
  onRefresh: () => void;
}) {
  const marks: MindTextMark[] = ["bold", "italic", "strike", "underline"];
  const labels: Record<MindTextMark, string> = { bold: "B", italic: "I", strike: "S", underline: "U" };
  const refreshSoon = () => { window.setTimeout(onRefresh, 0); window.setTimeout(onRefresh, 60); };
  return (
    <div className="lakex-mind-textstyle" role="menu" aria-label={isZh ? "文字样式" : "Text style"}>
      <div className="lakex-mind-textstyle__marks">
        {marks.map((mark) => (
          <button
            key={mark}
            type="button"
            className="lakex-mind-textstyle__mark"
            data-mind-text-mark={mark}
            data-active={getCommonMindTextMark(elements, mark) ? "true" : undefined}
            aria-label={mark === "bold" ? (isZh ? "加粗" : "Bold") : mark === "italic" ? (isZh ? "斜体" : "Italic") : mark === "strike" ? (isZh ? "删除线" : "Strikethrough") : (isZh ? "下划线" : "Underline")}
            onClick={() => { toggleMindTextMark(board, elements, mark); refreshSoon(); }}
          >{labels[mark]}</button>
        ))}
      </div>
    </div>
  );
}

/** 261223：原条「字体颜色」A 的 ColorPicker 与 T 行融合；按最近 pointerup 的按钮区分字体色 / 边框 / 填充。 */
function findNativeTextColorPicker(root: HTMLElement | null): HTMLElement | null {
  const item = root?.querySelector<HTMLElement>(".color-select-item");
  return item?.closest<HTMLElement>(".island.plait-board-attached") ?? null;
}


/** 261222 B10：思维导图文字编辑快捷键 —— Enter 确认退出；Cmd/Ctrl+Enter 换行。 */
export function handleMindTextEditingEnter(board: PlaitBoard, event: KeyboardEvent): boolean {
  if (event.key !== "Enter" || event.isComposing || event.keyCode === 229) return false;
  if (!PlaitBoard.hasBeenTextEditing(board) || event.altKey) return false;
  const editing = (getMindSelection(board) ?? [])
    .flatMap((element) => getTextManages(element))
    .find((textManage) => textManage.isEditing);
  if (!editing) return false;
  if (event.metaKey || event.ctrlKey) {
    event.preventDefault();
    event.stopPropagation();
    editing.editor.insertBreak();
    return true;
  }
  if (event.shiftKey) return false;
  event.preventDefault();
  event.stopPropagation();
  editing.exitCallback?.();
  return true;
}

type MindAnchor = { cx: number; top: number; bottom: number; left: number; right: number };

/** 261223：选中元素对象可能已换新（Transforms 替换），先按 id 从 board.children 找最新对象。 */
function freshMindElements(board: PlaitBoard, selected: MindElement[]): { elements: MindElement[]; changed: boolean } {
  const freshById = new Map<string, MindElement>();
  const walk = (nodes: readonly unknown[]) => {
    for (const raw of nodes) {
      const node = raw as MindElement & { children?: MindElement[] };
      if (node && typeof node.id === "string") freshById.set(node.id, node);
      if (Array.isArray(node?.children)) walk(node.children);
    }
  };
  walk((board.children as unknown[]) ?? []);
  let changed = false;
  const elements = selected.map((element) => {
    const fresh = freshById.get(element.id);
    if (fresh && fresh !== element) changed = true;
    return fresh ?? element;
  });
  return { elements: changed ? elements : selected, changed };
}

function sameMindSelection(a: MindElement[] | null, b: MindElement[] | null): boolean {
  if (a === b) return true;
  if (!a || !b || a.length !== b.length) return false;
  return a.every((element, index) => element === b[index]);
}

/** 261223：部分元素（刚 apply）没挂上 ElementG 时退回 DOM 的 `plait-data-id` 查找。 */
function findElementG(element: MindElement): Element | null {
  try {
    const g = PlaitElement.getElementG(element as never) as Element | null;
    if (g) return g;
  } catch {
    // 下面按 id 兜底
  }
  const id = (element as { id?: string }).id;
  if (!id) return null;
  try {
    const escaped = typeof CSS !== "undefined" && CSS.escape ? CSS.escape(id) : id;
    return document.querySelector(`[plait-data-id="${escaped}"]`);
  } catch {
    return null;
  }
}

/** 261222 B5：用本节点 .plait-text-container 的包围盒定 anchor（getElementG 的 bbox 含整棵子树，太远）。 */
function selectionAnchor(elements: MindElement[]): MindAnchor | null {
  let left = Infinity;
  let right = -Infinity;
  let top = Infinity;
  let bottom = -Infinity;
  for (const element of elements) {
    try {
      const g = findElementG(element);
      const textEl = g?.querySelector?.(".plait-text-container") as Element | null;
      const rect = (textEl ?? g)?.getBoundingClientRect();
      if (!rect || (!rect.width && !rect.height)) continue;
      left = Math.min(left, rect.left);
      right = Math.max(right, rect.right);
      top = Math.min(top, rect.top);
      bottom = Math.max(bottom, rect.bottom);
    } catch {
      // element 还没画出 DOM（例如刚 apply）；下一次 tick 再量。
    }
  }
  if (!Number.isFinite(left) || !Number.isFinite(top)) return null;
  return { cx: (left + right) / 2, top, bottom, left, right };
}

/** 261223：原条字号默认 14 只适用于子节点；中心节点默认 18。原条拿 marks 读不到时显示 14，
 * 点「+」拿 14 当基准 → 15 反而比默认 18 小。选中后按 plait 的 `getFontSizeByMindElement`
 * 把输入框校准到当前节点真正的字号（编辑文字时不覆盖选区字号）。 */
function syncMindFontSizeDisplay(board: PlaitBoard, elements: MindElement[], root: HTMLElement | null): void {
  if (!root || PlaitBoard.hasBeenTextEditing(board)) return;
  const input = root.querySelector<HTMLInputElement>(".popup-font-size__input");
  if (!input || document.activeElement === input) return;
  let size = NaN;
  try {
    size = Number(getFontSizeByMindElement(board, elements[0]));
  } catch {
    return;
  }
  if (!Number.isFinite(size) || size <= 0) return;
  if (Number(input.value) === size) return;
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  if (!setter) return;
  setter.call(input, String(size));
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

/** 261222 B13/B16：T 与标记二级菜单优先放节点右侧，其次左侧，再到下方/上方 —— 必须整块在视口内。 */
function chooseMindSidePosition(anchor: MindAnchor, width: number, height: number): { left: number; top: number } | null {
  const gap = 12;
  const centerLeft = Math.max(8, Math.min(anchor.cx - width / 2, window.innerWidth - width - 8));
  const candidates = [
    { left: anchor.right + gap, top: anchor.top - 4 },
    { left: anchor.left - width - gap, top: anchor.top - 4 },
    { left: centerLeft, top: anchor.bottom + gap },
    { left: centerLeft, top: anchor.top - height - gap },
  ];
  return candidates.find((candidate) => candidate.left >= 8 && candidate.left + width <= window.innerWidth - 8 && candidate.top >= 8 && candidate.top + height <= window.innerHeight - 8) ?? null;
}

/** 原 Drawnix ColorPicker 是 floating-ui 自定位置的；打开后按节点侧边把同一浮层 translate 过去（不改原样式）。 */
function placeNativeColorPickerBesideMind(elements: MindElement[], root: HTMLElement | null): void {
  const item = root?.querySelector<HTMLElement>(".color-select-item");
  if (!item) return;
  const island = item.closest<HTMLElement>(".island.plait-board-attached");
  const outer = island?.parentElement;
  if (!outer || outer.dataset.lakexSidePlaced === "1") return;
  const anchor = selectionAnchor(elements);
  if (!anchor) return;
  const rect = outer.getBoundingClientRect();
  if (!rect.width || !rect.height) return;
  const side = chooseMindSidePosition(anchor, rect.width, rect.height);
  if (!side) return;
  // 261222 B16：不能用 transform/translate 叠加——浮层在 .plait-board-container 滚动容器的溢出里，
  // 一平移就会把整个画布 scrollLeft 顶走（430px，节点被带歪）。改成 position:fixed 的独立浮层，
  // 不进入滚动溢出，直接用 translate 放到节点侧边坐标。
  outer.style.position = "fixed";
  outer.style.left = "0px";
  outer.style.top = "0px";
  outer.style.zIndex = "1400";
  outer.style.setProperty("transform", "none", "important");
  outer.style.setProperty("translate", `${side.left}px ${side.top}px`, "important");
  outer.dataset.lakexSidePlaced = "1";
}

/**
 * 261222 B5：Drawnix 的 PopupToolbar 以 placement=left-start 浮在选中节点左边；加上导图按钮后
 * 宽度变大，x 变成负值，被 .drawnix overflow:hidden 裁掉（视觉/点击都没了）。我们不再自己另画条，
 * 而是仍用原 .popup-toolbar DOM，但每次 check 用选区 text 包围盒把它重新摆到「节点正上方居中」。
 */
function placeMindPopup(popup: HTMLElement, rootEl: HTMLElement | null, elements: MindElement[]): void {
  const anchor = selectionAnchor(elements);
  if (!anchor) return;
  const popupRect = popup.getBoundingClientRect();
  if (!popupRect.width) return;
  const parentRect = (popup.offsetParent as HTMLElement | null)?.getBoundingClientRect() ?? { left: 0, top: 0 };
  const bound = (rootEl ?? popup.parentElement)?.getBoundingClientRect();
  let left = anchor.cx - popupRect.width / 2;
  if (bound) left = Math.min(Math.max(left, bound.left + 8), Math.max(bound.left + 8, bound.right - popupRect.width - 8));
  let top = anchor.top - popupRect.height - 16;
  if (bound && top < bound.top + 4) top = anchor.bottom + 12;
  if (bound) top = Math.min(top, Math.max(bound.top + 4, bound.bottom - popupRect.height - 4));
  const next = `translate(${(left - parentRect.left).toFixed(2)}px, ${(top - parentRect.top).toFixed(2)}px)`;
  // 261222 B19：字号变化时 Drawnix 会把自己的 inline transform（默认左侧位）重写一遍，造成一帧闪跳。
  // 把位置放到 CSS 自定义属性里并用样式表 !important 压住 inline transform，check 没跑也不会闪。
  if (popup.style.getPropertyValue("--lakex-mind-popup-transform") !== next) {
    popup.style.setProperty("--lakex-mind-popup-transform", next);
  }
  popup.dataset.lakexPopupPlaced = "true";
}

export default function LakexMindMapFloatingToolbar({ board, isZh, dark, rootRef }: Props) {
  const [selection, setSelection] = React.useState<MindElement[] | null>(null);
  const [host, setHost] = React.useState<HTMLElement | null>(null);
  const [pinned, setPinned] = React.useState<MindElement[] | null>(null);
  const [panel, setPanel] = React.useState<{ view: PanelView; left: number; top: number } | null>(null);
  const [markerEdit, setMarkerEdit] = React.useState<{
    element: MindElement;
    kind: MindMarkerKind;
    value: number;
    left: number;
    top: number;
  } | null>(null);
  const selectionRef = React.useRef<MindElement[] | null>(null);
  selectionRef.current = selection;
  /** 261223：融合的 T 行 portal 进这个原 ColorPicker island 里（一张卡）。 */
  const [textPickerHost, setTextPickerHost] = React.useState<HTMLElement | null>(null);
  /** 最近一次 pointerup 点在哪个原条属性按钮上（字体颜色 = 融合面板，其它 = 原生 ColorPicker）。 */
  const colorPickerSourceRef = React.useRef<"font" | "other" | null>(null);

  const refreshSelection = React.useCallback(() => {
    if (!board) return;
    let live = getMindSelection(board);
    if (live) {
      // Transforms 会替换 element 新对象，但 Plait 的 selected-elements 缓存仍是旧引用（id 相同，数据已旧）。
      // 不改的话：字号/删除线改完面板不会看到新状态。按 id 从 board.children 找回新对象并重塞选区。
      const resolved = freshMindElements(board, live);
      if (resolved.changed) {
        clearSelectedElement(board);
        addSelectedElement(board, resolved.elements as never);
        live = resolved.elements;
      }
    }
    selectionRef.current = live;
    setSelection(live);
    setPinned((previous) => (previous && previous.length ? live : previous));
  }, [board]);

  React.useEffect(() => {
    if (!board) return;
    const rememberColorPickerSource = (event: PointerEvent) => {
      const target = event.target as Element | null;
      const root = rootRef.current;
      // 261228：只记录本画板内的按钮（多画板并排时不能把别的板的选择当自己的）。
      if (!root || !(target instanceof Element) || !root.contains(target)) return;
      const button = target?.closest?.(".popup-toolbar .property-button") as HTMLElement | null;
      if (!button) return;
      const label = button.getAttribute("aria-label") ?? button.getAttribute("title") ?? "";
      colorPickerSourceRef.current = /字体颜色|Font Color/i.test(label) ? "font" : "other";
    };
    document.addEventListener("pointerup", rememberColorPickerSource, true);
    return () => document.removeEventListener("pointerup", rememberColorPickerSource, true);
  }, [board]);

  React.useEffect(() => {
    if (!board) return;
    let lastSelection: MindElement[] | null = null;
    const check = () => {
      // 261222 B4：不能再因 hasBeenTextEditing 把 live 置 null —— 新建节点时正好在文字编辑，
      // 置 null 会把 data-lakex-mind-context 摘掉、原生 popup-toolbar 就复现了（「新建节点后还是原悬浮条」）。
      // 文字编辑中也返回 getMindSelection：新节点的 mind 选区仍在，继续用我们这条。
      let live = getMindSelection(board);
      if (live) {
        // 261223：Transforms 会把 element 对象换成新的，选区缓存仍指旧对象（同 id）。
        // 以前只按 id 判同 → 不重塞选区，anchor / 字号 / 样式值都读旧数据（「偶发菜单不出现」）。
        const resolved = freshMindElements(board, live);
        if (resolved.changed) {
          clearSelectedElement(board);
          addSelectedElement(board, resolved.elements as never);
          live = resolved.elements;
        }
      }
      if (!sameMindSelection(live, lastSelection)) {
        lastSelection = live;
        setSelection(live);
      }
      const root = rootRef.current;
      if (root) {
        if (live && live.length) root.setAttribute("data-lakex-mind-context", "true");
        else root.removeAttribute("data-lakex-mind-context");
      }
      const nextHost = root?.querySelector<HTMLElement>(".popup-toolbar .stack_horizontal") ?? null;
      setHost((previous) => (previous === nextHost ? previous : nextHost));
      if (live && live.length) {
        const popup = nextHost?.closest(".popup-toolbar") as HTMLElement | null;
        if (popup) placeMindPopup(popup, root, live);
        syncMindFontSizeDisplay(board, live, root);
      }
      if (live && live.length) placeNativeColorPickerBesideMind(live, root);
      // 261223：原条「字体颜色」A → 原生 ColorPicker；若刚点的是它，把原 T 的 B/I/S/U 行 portal 进
      // 同一个 ColorPicker island 的最上方（一张卡、一体）：上边原 T，下边原 A。
      const textPicker = live && live.length && colorPickerSourceRef.current === "font"
        ? findNativeTextColorPicker(root)
        : null;
      if (textPicker) {
        textPicker.dataset.lakexMindTextPicker = "true";
        setPinned(live);
      }
      setTextPickerHost((previous) => (previous === textPicker ? previous : textPicker));
    };
    const observer = new MutationObserver(check);
    if (rootRef.current) observer.observe(rootRef.current, { childList: true, subtree: true });
    const timer = window.setInterval(check, 150);
    check();
    return () => {
      observer.disconnect();
      window.clearInterval(timer);
    };
  }, [board, rootRef, isZh]);

  React.useEffect(() => {
    const root = rootRef.current;
    return () => {
      root?.removeAttribute("data-lakex-mind-context");
    };
  }, [rootRef]);

  const closePanel = React.useCallback(() => {
    setPanel(null);
    setPinned(null);
  }, []);

  /**
   * 关键：这些悬浮条/菜单按钮上，pointerdown/up 会冒泡给 Plait 的全局手势
   * → 它先把选区 clearSelectedElement（用户就“点悬浮条没反应”）。
   * 在 window 捕获阶段拦住（早于 document 上的 Plait listener）；只 stopPropagation，
   * 不阻止 click 的默认分发 ⇒ React onClick 仍在后面的 click 事件里正常触发。
   */
  React.useEffect(() => {
    if (!board) return;
    const stop = (event: Event) => {
      const target = event.target as Element | null;
      if (!target?.closest?.(".lakex-mind-toolbar, .lakex-mind-toolbar-panel, .lakex-mind-textstyle, .lakex-mind-marker-edit, .popup-toolbar-more-options-menu")) return;
      if (event.type === "pointerdown" || event.type === "mousedown") {
        const fresh = getMindSelection(board);
        if (fresh && fresh.length) setPinned(fresh);
      }
      event.stopPropagation();
    };
    const types = ["pointerdown", "pointerup", "mousedown", "mouseup"] as const;
    for (const type of types) window.addEventListener(type, stop, true);
    return () => {
      for (const type of types) window.removeEventListener(type, stop, true);
    };
  }, [board]);

  // 点 node 内联标记（mindMapMarkerEmoji 派发的 CustomEvent）→ 节点下方弹「同类型 1-7 + 删除」。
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
      let centreX = detail.rect.left + detail.rect.width / 2;
      let bottom = detail.rect.bottom;
      try {
        const g = findElementG(detail.element);
        const r = g?.getBoundingClientRect();
        if (r) {
          centreX = r.left + r.width / 2;
          bottom = r.bottom;
        }
      } catch {
        // fallback to marker rect
      }
      setMarkerEdit({
        element: detail.element,
        kind: detail.kind,
        value: detail.value ?? 0,
        left: Math.max(8, Math.min(centreX, window.innerWidth - 8)),
        top: Math.min(window.innerHeight - 64, bottom + 8),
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
        // 挡住冒泡到 Plait 的 window keydown（否则会删掉当前选中的导图节点）。
        event.stopImmediatePropagation();
        applyMindMarker(board, [markerEdit.element], markerEdit.kind, markerEdit.value);
        setMarkerEdit(null);
      }
    };
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Element | null;
      if (target?.closest?.(".lakex-mind-marker-edit, .lakex-mind-marker-emoji")) return;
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
      if (target?.closest?.(".lakex-mind-toolbar-panel, .lakex-mind-toolbar, [data-lakex-mind-text-picker]")) return;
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

  React.useEffect(() => {
    if (!board) return;
    const onKeyDown = (event: KeyboardEvent) => {
      handleMindTextEditingEnter(board, event);
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [board]);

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
    // 261223：别的面板打开前把仍开着的原生 ColorPicker（含融合 T 行）用 Esc 收掉。
    if (rootRef.current?.querySelector("[data-lakex-mind-text-picker]")) {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    }
    setPinned(chosen);
    const rect = event.currentTarget.getBoundingClientRect();
    const width = 208;
    let left = Math.max(8, Math.min(rect.left + rect.width / 2 - width / 2, window.innerWidth - width - 8));
    let top = Math.min(window.innerHeight - 320, rect.bottom + 6);
    if (view === "markers") {
      const anchor = selectionAnchor(chosen);
      const side = anchor ? chooseMindSidePosition(anchor, width, 132) : null;
      if (side) { left = side.left; top = side.top; }
    }
    setPanel({ view, left, top });
  };

  const layout = live ? getCommonMindLayout(board, live) : null;
  const branch = live ? getCommonMindBranchShape(board, live) : null;
  const shape = live ? getCommonMindShape(board, live) : null;

  const toolbar = live && host
    ? createPortal(
        <div
          className="lakex-mind-toolbar"
          data-lakex-mind-toolbar="true"
          data-theme={dark ? "dark" : "light"}
          role="toolbar"
          aria-label={isZhLabel("思维导图工具条", "Mind map toolbar")}
          onContextMenu={(event) => { event.preventDefault(); event.stopPropagation(); }}
        >
          <button
            type="button"
            className="lakex-mind-toolbar__btn"
            data-mind-toolbar-action="layout"
            data-tooltip={isZhLabel("结构", "Structure")}
            aria-label={isZhLabel("结构", "Structure")}
            onPointerDown={rememberSelection}
            onClick={(event) => openPanel("layout", event)}
          ><LayoutGlyph kind={layout ?? "standard"} /></button>
          <button
            type="button"
            className="lakex-mind-toolbar__btn"
            data-mind-toolbar-action="branch"
            data-tooltip={isZhLabel("分支", "Branch")}
            aria-label={isZhLabel("分支", "Branch")}
            onPointerDown={rememberSelection}
            onClick={(event) => openPanel("branch", event)}
          ><BranchGlyph kind={branch ?? "bight"} /></button>
          <span className="lakex-mind-toolbar__sep" aria-hidden="true" />
          <button
            type="button"
            className="lakex-mind-toolbar__btn"
            data-mind-toolbar-action="shape"
            data-tooltip={isZhLabel("节点形状", "Node shape")}
            aria-label={isZhLabel("节点形状", "Node shape")}
            onPointerDown={rememberSelection}
            onClick={(event) => openPanel("shape", event)}
          ><ShapeGlyph kind={shape ?? "round-rectangle"} /></button>
          <button
            type="button"
            className="lakex-mind-toolbar__btn"
            data-mind-toolbar-action="markers"
            data-tooltip={isZhLabel("添加标记", "Add marker")}
            aria-label={isZhLabel("添加标记", "Add marker")}
            onPointerDown={rememberSelection}
            onClick={(event) => openPanel("markers", event)}
          ><AddIconGlyph /></button>
          {canAbstract && (
            <>
              <span className="lakex-mind-toolbar__sep" aria-hidden="true" />
              <button
                type="button"
                className="lakex-mind-toolbar__btn"
                data-mind-toolbar-action="abstract"
                data-tooltip={isZhLabel("添加概要", "Add summary")}
                aria-label={isZhLabel("添加概要", "Add summary")}
                onPointerDown={rememberSelection}
                onClick={() => {
                  if (!activeElements || !canAddMindAbstract(activeElements)) return;
                  addMindAbstract(board, activeElements);
                  closePanel();
                  refreshSelection();
                }}
              ><SummaryGlyph /></button>
            </>
          )}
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
          style={{ left: markerEdit.left, top: markerEdit.top, transform: "translateX(-50%)" }}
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
          data-panel-view={panel.view}
          onContextMenu={(event) => { event.preventDefault(); event.stopPropagation(); }}
        >
          <LakexMindMapMenu
            key={panel.view}
            board={board}
            elements={activeElements}
            isZh={isZh}
            initialView={panel.view}
            onClose={closePanel}
          />
        </div>,
        document.body,
      )
    : null;

  const textStyleNode = textPickerHost && activeElements
    ? createPortal(
        <TextStylePanel board={board} elements={activeElements} isZh={isZh} onRefresh={refreshSelection} />,
        textPickerHost,
      )
    : null;

  return (
    <>
      {toolbar}
      {panelNode}
      {textStyleNode}
      {markerEditNode}
    </>
  );
}
