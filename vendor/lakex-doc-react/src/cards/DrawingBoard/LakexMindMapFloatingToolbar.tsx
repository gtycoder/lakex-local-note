import React from "react";
import { createPortal } from "react-dom";
import { addSelectedElement, clearSelectedElement, PlaitBoard, PlaitElement } from "@plait/core";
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
  applyMindFontSize,
  applyMindMarker,
  applyMindTextAlign,
  canAddMindAbstract,
  getCommonMindBranchShape,
  getCommonMindFontSize,
  getCommonMindLayout,
  getCommonMindShape,
  getCommonMindTextAlign,
  getCommonMindTextColor,
  getCommonMindTextMark,
  getMindSelection,
  toggleMindTextMark,
  type MindTextAlign,
  type MindTextMark,
} from "./mindMapMenuActions";
import { MIND_MARKER_CLICK_EVENT } from "./mindMapDecorations";
import {
  MIND_MARKER_VALUES,
  mindMarkerAriaLabel,
  type MindMarkerKind,
} from "./mindMapMenuModel";

/**
 * 画板思维导图的「选区悬浮条」——照云端语雀的 mindmap contextual toolbar 复刻（261222 B2）：
 * 40px 高的独立白色圆角条，结构 / 分支 | 形状 | 文字样式 / 添加标记 | 添加概要。
 * 不挂在 Drawnix 的 .popup-toolbar 里（那条 bar 太长、会被左侧工具条盖住），
 * 自己按节点 DOM 的包围盒居中浮在节点上方。选择导图时隐藏 Drawnix 的通用条。
 * 所有菜单选中元素仍靠 pointerdown 时捕获的 pinned 选区（pointerup 会清选区）。
 */
interface Props {
  board: PlaitBoard | null;
  isZh: boolean;
  dark: boolean;
  rootRef: React.RefObject<HTMLDivElement | null>;
}

type PanelView = MindMenuView | "text-style";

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

function TextGlyph() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
      <path d="M5 6h14M12 6v13M9 19h6" />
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

function TextAlignGlyph({ align }: { align: MindTextAlign }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round">
      {align === "center"
        ? <path d="M4 6h16M7 12h10M5.5 18h13" />
        : align === "right"
          ? <path d="M4 6h16M8 12h12M6 18h14" />
          : <path d="M4 6h16M4 12h12M4 18h14" />}
    </svg>
  );
}

/** 261222 B12：照语雀云端思维导图 T 面板 —— 上排 B/I/S/U，下排 字号步进 + A 文字色 + 对齐。 */
function TextStylePanel({
  board,
  elements,
  isZh,
  onClose,
  onRefresh,
}: {
  board: PlaitBoard;
  elements: MindElement[];
  isZh: boolean;
  onClose: () => void;
  onRefresh: () => void;
}) {
  const size = getCommonMindFontSize(elements) ?? 14;
  const [sizeDraft, setSizeDraft] = React.useState(String(size));
  React.useEffect(() => { setSizeDraft(String(size)); }, [size]);
  const refreshSoon = () => { window.setTimeout(onRefresh, 0); window.setTimeout(onRefresh, 60); };
  const color = getCommonMindTextColor(elements);
  const align = getCommonMindTextAlign(elements);
  const marks: MindTextMark[] = ["bold", "italic", "strike", "underline"];
  const labels: Record<MindTextMark, string> = { bold: "B", italic: "I", strike: "S", underline: "U" };
  const applySize = (raw: number) => {
    const next = Math.max(8, Math.min(78, Math.round(raw)));
    setSizeDraft(String(next));
    applyMindFontSize(board, elements, next);
    refreshSoon();
  };
  const commitDraftSize = () => {
    const next = Number(sizeDraft);
    if (Number.isFinite(next) && next >= 8 && next <= 78) applySize(next);
    else setSizeDraft(String(size));
  };
  const cycleAlign = () => {
    const next: MindTextAlign = align === "left" ? "center" : align === "center" ? "right" : "left";
    applyMindTextAlign(board, elements, next);
    refreshSoon();
  };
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
      <div className="lakex-mind-textstyle__divider" aria-hidden="true" />
      <div className="lakex-mind-textstyle__controls">
        <div className="lakex-mind-textstyle__size">
          <input
            className="lakex-mind-textstyle__size-input"
            type="number"
            min={8}
            max={78}
            step={1}
            value={sizeDraft}
            aria-label={isZh ? "字号" : "Font size"}
            data-mind-text-size-input="true"
            onChange={(event) => {
              const raw = event.target.value;
              setSizeDraft(raw);
              const next = Number(raw);
              if (raw !== "" && Number.isFinite(next) && next >= 8 && next <= 78) {
                applyMindFontSize(board, elements, next);
                refreshSoon();
              }
            }}
            onBlur={commitDraftSize}
            onKeyDown={(event) => {
              if (event.key === "Enter") { event.preventDefault(); event.stopPropagation(); commitDraftSize(); event.currentTarget.blur(); }
            }}
          />
          <span className="lakex-mind-textstyle__size-unit">px</span>
          <div className="lakex-mind-textstyle__stepper">
            <button type="button" className="lakex-mind-textstyle__stepper-button" aria-label="字号 +" data-mind-text-size-step="up" onClick={() => applySize(size + 1)}>
              <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 10L8 6L12 10" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
            </button>
            <button type="button" className="lakex-mind-textstyle__stepper-button" aria-label="字号 -" data-mind-text-size-step="down" onClick={() => applySize(size - 1)}>
              <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 6L8 10L12 6" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
            </button>
          </div>
        </div>
        <button
          type="button"
          className="lakex-mind-textstyle__text-color"
          data-mind-text-color-trigger="true"
          aria-label={isZh ? "文字颜色" : "Text color"}
          title={isZh ? "文字颜色" : "Text color"}
          onClick={() => { revealNativeColorPicker("font", isZh); onClose(); }}
        >
          <span className="lakex-mind-textstyle__text-color-glyph" style={{ color: color ?? undefined }}>A</span>
        </button>
        <button
          type="button"
          className="lakex-mind-textstyle__align"
          data-mind-text-align-cycle="true"
          data-mind-text-align={align}
          aria-label={isZh ? `对齐：${align === "left" ? "左对齐" : align === "center" ? "居中" : "右对齐"}` : `Align: ${align}`}
          title={isZh ? "切换对齐" : "Toggle alignment"}
          onClick={cycleAlign}
        >
          <TextAlignGlyph align={align} />
        </button>
      </div>
    </div>
  );
}

type NativeColorKind = "font" | "stroke" | "fill";
let lastNativeColorTriggerAt = 0;
const NATIVE_COLOR_LABELS: Record<NativeColorKind, [string, string]> = {
  font: ["字体颜色", "Font Color"],
  stroke: ["边框", "Stroke"],
  fill: ["填充颜色", "Fill Color"],
};

function findPopupPropertyButton(labels: string[]): HTMLButtonElement | null {
  const all = document.querySelectorAll<HTMLButtonElement>(".popup-toolbar .property-button");
  for (const button of all) {
    if (labels.includes(button.getAttribute("aria-label") ?? "")) return button;
  }
  return null;
}

/**
 * 261222 B7：复用 Drawnix 原 ColorPicker（含 色号盘 + 不透明度拖动条）——
 * 把被 CSS 隐藏的原字体色/边框/填充按钮临时 display:inline-flex 做 popover 锚点，
 * 再 dispatch pointerup 走它自己的 onPointerUp。打开后由 check 在 picker 关闭时重新隐藏。
 */
function revealNativeColorPicker(kind: NativeColorKind, isZh: boolean): void {
  const labels = NATIVE_COLOR_LABELS[kind];
  const button = findPopupPropertyButton([isZh ? labels[0] : labels[1]]) ?? findPopupPropertyButton(labels);
  if (!button) return;
  lastNativeColorTriggerAt = Date.now();
  button.dataset.lakexColorTrigger = "1";
  button.style.display = "inline-flex";
  button.dispatchEvent(new PointerEvent("pointerup", { bubbles: true }));
}

/** 把「链接」加进 Drawnix 原生更多菜单（不是新的按钮）：菜单出现后 append 一个同 class 的 item。 */
function injectMoreMenuLink(isZh: boolean): void {
  const menu = document.querySelector(".popup-toolbar-more-options-menu");
  if (!menu || menu.querySelector("[data-lakex-mind-more-link]")) return;
  const container = menu.querySelector(".menu-container") ?? menu;
  const button = document.createElement("button");
  button.type = "button";
  button.className = "menu-item menu-item-base";
  button.setAttribute("aria-label", isZh ? "链接" : "Link");
  button.title = isZh ? "链接" : "Link";
  button.dataset.lakexMindMoreLink = "true";
  const text = document.createElement("div");
  text.className = "menu-item__text";
  text.textContent = isZh ? "链接" : "Link";
  button.append(text);
  button.addEventListener("click", () => {
    const more = findPopupPropertyButton(["更多选项", "More Options"]);
    more?.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    window.setTimeout(() => {
      const link = findPopupPropertyButton(["链接", "Insert Link"]);
      link?.dispatchEvent(new PointerEvent("pointerup", { bubbles: true }));
      window.setTimeout(() => link?.dispatchEvent(new PointerEvent("pointerup", { bubbles: true })), 80);
    }, 60);
  });
  container.appendChild(button);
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

/** 261222 B5：用本节点 .plait-text-container 的包围盒定 anchor（getElementG 的 bbox 含整棵子树，太远）。 */
function selectionAnchor(elements: MindElement[]): MindAnchor | null {
  let left = Infinity;
  let right = -Infinity;
  let top = Infinity;
  let bottom = -Infinity;
  for (const element of elements) {
    try {
      const g = PlaitElement.getElementG(element as never) as Element | null;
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

/** 261222 B13：二级菜单都优先放节点右侧，其次左侧，再到下方/上方 —— 必须整块在视口内。 */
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
function placeNativeColorPickerBesideMind(elements: MindElement[]): void {
  const item = document.querySelector<HTMLElement>(".color-select-item");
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
  // 不要改 transform：floating-ui 会重置它。用 CSS 独立的 translate 属性叠加，它不会碰这个值。
  outer.style.setProperty("translate", `${side.left - rect.left}px ${side.top - rect.top}px`);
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
  let top = anchor.top - 52;
  if (bound && top < bound.top + 4) top = anchor.bottom + 12;
  if (bound) top = Math.min(top, Math.max(bound.top + 4, bound.bottom - popupRect.height - 4));
  const next = `translate(${(left - parentRect.left).toFixed(2)}px, ${(top - parentRect.top).toFixed(2)}px)`;
  if (popup.style.transform !== next) popup.style.transform = next;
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

  const refreshSelection = React.useCallback(() => {
    if (!board) return;
    let live = getMindSelection(board);
    if (live) {
      // Transforms 会替换 element 新对象，但 Plait 的 selected-elements 缓存仍是旧引用（id 相同，数据已旧）。
      // 不改的话：字号/对齐/删除线改完面板不会看到新状态。按 id 从 board.children 找回新对象并重塞选区。
      const freshById = new Map<string, MindElement>();
      const walk = (nodes: readonly unknown[]) => {
        for (const raw of nodes) {
          const node = raw as MindElement & { children?: MindElement[] };
          if (node && typeof node.id === "string") freshById.set(node.id, node);
          if (Array.isArray(node?.children)) walk(node.children);
        }
      };
      walk((board.children as unknown[]) ?? []);
      const current = live;
      const fresh = current.map((element) => freshById.get(element.id) ?? element);
      if (fresh.some((element, index) => element !== current[index])) {
        clearSelectedElement(board);
        addSelectedElement(board, fresh as never);
        live = fresh;
      }
    }
    selectionRef.current = live;
    setSelection(live);
    setPinned((previous) => (previous && previous.length ? live : previous));
  }, [board]);

  React.useEffect(() => {
    if (!board) return;
    let lastSig = "";
    const check = () => {
      // 261222 B4：不能再因 hasBeenTextEditing 把 live 置 null —— 新建节点时正好在文字编辑，
      // 置 null 会把 data-lakex-mind-context 摘掉、原生 popup-toolbar 就复现了（「新建节点后还是原悬浮条」）。
      // 文字编辑中也返回 getMindSelection：新节点的 mind 选区仍在，继续用我们这条。
      const live = getMindSelection(board);
      const sig = live ? live.map((element) => element.id).join("|") : "";
      if (sig !== lastSig) {
        lastSig = sig;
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
      }
      // B7：更多菜单里加「链接」；原 ColorPicker 关闭后再把临时露出的原色按钮隐藏。
      injectMoreMenuLink(isZh);
      if (live && live.length) placeNativeColorPickerBesideMind(live);
      if (!document.querySelector(".color-select-item") && Date.now() - lastNativeColorTriggerAt > 500) {
        document.querySelectorAll<HTMLElement>('[data-lakex-color-trigger="1"]').forEach((node) => {
          node.style.removeProperty("display");
          delete node.dataset.lakexColorTrigger;
        });
      }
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
   * 关键：这条浮动条在 document.body 里，pointerdown/up 会冒泡给 Plait 的全局手势
   * → 它先把选区 clearSelectedElement（用户就“点悬浮条没反应”）。
   * 在 window 捕获阶段拦住（早于 document 上的 Plait listener）；只 stopPropagation，
   * 不阻止 click 的默认分发 ⇒ React onClick 仍在后面的 click 事件里正常触发。
   */
  React.useEffect(() => {
    if (!board) return;
    const stop = (event: Event) => {
      const target = event.target as Element | null;
      if (!target?.closest?.(".lakex-mind-toolbar, .lakex-mind-toolbar-panel, .lakex-mind-marker-edit, .popup-toolbar-more-options-menu")) return;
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
        const g = PlaitElement.getElementG(detail.element as never) as Element | null;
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

  const openPanel = (view: PanelView, event: React.MouseEvent<HTMLButtonElement>) => {
    const chosen = getMindSelection(board) ?? selectionRef.current ?? pinned;
    if (!chosen || !chosen.length) return;
    setPinned(chosen);
    const rect = event.currentTarget.getBoundingClientRect();
    const width = view === "text-style" ? 252 : 208;
    let left = Math.max(8, Math.min(rect.left + rect.width / 2 - width / 2, window.innerWidth - width - 8));
    let top = Math.min(window.innerHeight - 320, rect.bottom + 6);
    const anchor = selectionAnchor(chosen);
    const side = anchor ? chooseMindSidePosition(anchor, width, view === "text-style" ? 92 : 132) : null;
    if (side) { left = side.left; top = side.top; }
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
            data-mind-toolbar-action="text-style"
            data-tooltip={isZhLabel("文字样式", "Text style")}
            aria-label={isZhLabel("文字样式", "Text style")}
            onPointerDown={rememberSelection}
            onClick={(event) => openPanel("text-style", event)}
          ><TextGlyph /></button>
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
          {panel.view === "text-style" ? (
            <TextStylePanel board={board} elements={activeElements} isZh={isZh} onClose={closePanel} onRefresh={refreshSelection} />
          ) : (
            <LakexMindMapMenu
              key={panel.view}
              board={board}
              elements={activeElements}
              isZh={isZh}
              initialView={panel.view}
              onClose={closePanel}
            />
          )}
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