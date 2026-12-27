/**
 * 模态移动浮层共用焦点收放、Tab 圈闭、滚动锁与嵌套 inert 引用计数（261116 A09；261227 M-06 抽出）。
 * 不规定头部/正文结构；MobileSheet / MobileSheetMenu / ConfirmDialog / PickerSheet 共用。
 * 焦点圈闭判据在 sheetFocusTrap.ts：首尾循环、面板外进入、tabindex=-1 跳过、IME 组合态放行。
 */
import { useEffect, useRef, type RefObject } from "react";
import { lockPageScroll } from "../../lib/pageScrollLock";
import { restoreFocus } from "../../lib/focusRestore";
import { handleSheetFocusTab } from "./sheetFocusTrap";

/** 嵌套浮层共享的 inert 所有者；owner=0 且已有 inert（分页 inert 等外部设置）不接管。 */
const SHEET_INERT_OWNERS = new Map<HTMLElement, number>();
/** 当前打开的模态表面（后打开者在栈顶）；用于嵌套浮层只让实际拥有焦点的那一层处理 Tab。 */
const OPEN_SURFACES: HTMLElement[] = [];

function focusOwner(doc: Document): HTMLElement | null {
  const active = doc.activeElement;
  if (active instanceof Node) {
    for (let i = OPEN_SURFACES.length - 1; i >= 0; i -= 1) {
      const surface = OPEN_SURFACES[i];
      if (surface.isConnected && surface.contains(active)) return surface;
    }
  }
  for (let i = OPEN_SURFACES.length - 1; i >= 0; i -= 1) {
    if (OPEN_SURFACES[i].isConnected) return OPEN_SURFACES[i];
  }
  return null;
}

export function useSheetModalFocus(open: boolean, surfaceRef: RefObject<HTMLElement | null>): void {
  const restoreFocusRef = useRef<HTMLElement | null>(null);
  // 滚动锁：面板开着时页面不跟着滚。
  useEffect(() => { if (!open) return; return lockPageScroll(); }, [open]);

  // 焦点收放 + 背景 inert 放在同一条生命周期里：先记旧焦点，再 inert 兄弟节点，最后收焦点；
  // 清理时先撤 inert 再还焦点（否则嵌套浮层关闭时旧焦点仍处在 inert 祖先下，真实 WebView 不会接受 focus）。
  useEffect(() => {
    if (!open) return;
    const sheet = surfaceRef.current;
    if (!sheet) return;
    const active = document.activeElement;
    restoreFocusRef.current = active instanceof HTMLElement ? active : null;

    // 261116：模态 Sheet 打开期间让背景不可聚焦（aria-modal 只是声明）。
    // 做法 = 沿 Sheet 的祖先链，把每一级的兄弟节点惰性化（Sheet 自身与祖先保持可用）；
    // 遮罩 .mb-scrim 必须跳过 —— 它是关闭入口，inert 掉就点不动了。
    // 引用计数：嵌套移动浮层同时挂着时，先关下层也不撤掉上层仍需要的 inert；
    // 完全外部加的 inert（owners=0 且已有属性，如分页 inert）不接管、关闭时也不摘。
    const applied: HTMLElement[] = [];
    let node: HTMLElement | null = sheet;
    while (node && node !== document.body) {
      const parent: HTMLElement | null = node.parentElement;
      if (!parent) break;
      for (const sibling of Array.from(parent.children)) {
        if (!(sibling instanceof HTMLElement) || sibling === node) continue;
        if (sibling.matches(".mb-scrim")) continue;
        if (["SCRIPT", "STYLE", "LINK", "TEMPLATE"].includes(sibling.tagName)) continue;
        const owners = SHEET_INERT_OWNERS.get(sibling) ?? 0;
        if (owners === 0 && sibling.hasAttribute("inert")) continue;
        SHEET_INERT_OWNERS.set(sibling, owners + 1);
        if (owners === 0) sibling.setAttribute("inert", "");
        applied.push(sibling);
      }
      node = parent;
    }

    // 子内容自带 autoFocus（搜索框 / 知识库名称输入）时不要抢焦点：React 的 autoFocus
    // 在本次 effect 之前已聚焦，再 focus 面板会把光标抢走、软键盘也跟着消失。
    if (!(active instanceof Node && sheet.contains(active))) sheet.focus({ preventScroll: true });
    return () => {
      for (const el of applied) {
        const owners = (SHEET_INERT_OWNERS.get(el) ?? 1) - 1;
        if (owners <= 0) {
          SHEET_INERT_OWNERS.delete(el);
          el.removeAttribute("inert");
        } else {
          SHEET_INERT_OWNERS.set(el, owners);
        }
      }
      const previous = restoreFocusRef.current;
      restoreFocusRef.current = null;
      // 261116：触发器（卡片「更多」）常在打开 Sheet 的同一次更新里卸载 ⇒ 退到主区域，不落 body。
      restoreFocus(previous);
    };
  }, [open, surfaceRef]);

  // Tab / Shift+Tab 圈闭（只由当前拥有焦点的顶层表面处理；IME 组合态放行）。
  useEffect(() => {
    if (!open) return;
    const sheet = surfaceRef.current;
    if (!sheet) return;
    const doc = sheet.ownerDocument;
    OPEN_SURFACES.push(sheet);
    let composing = false;
    const onCompositionStart = () => { composing = true; };
    const onCompositionEnd = () => { composing = false; };
    const onFocusOut = () => { composing = false; };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Tab") return;
      if (focusOwner(doc) !== sheet) return;
      handleSheetFocusTab(event, sheet, composing);
    };
    sheet.addEventListener("compositionstart", onCompositionStart, true);
    sheet.addEventListener("compositionend", onCompositionEnd, true);
    sheet.addEventListener("focusout", onFocusOut, true);
    doc.addEventListener("keydown", onKeyDown);
    return () => {
      sheet.removeEventListener("compositionstart", onCompositionStart, true);
      sheet.removeEventListener("compositionend", onCompositionEnd, true);
      sheet.removeEventListener("focusout", onFocusOut, true);
      doc.removeEventListener("keydown", onKeyDown);
      const index = OPEN_SURFACES.lastIndexOf(sheet);
      if (index >= 0) OPEN_SURFACES.splice(index, 1);
    };
  }, [open, surfaceRef]);
}
