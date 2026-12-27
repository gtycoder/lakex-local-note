/**
 * 移动模态浮层的 Tab 圈闭工具（261227，与 useSheetModalFocus 同一份无障碍闭环）。
 *
 * 规则：
 *  · 只在顶层浮层里工作（嵌套/叠层由 hook 的 owner 判定，见 useSheetModalFocus）；
 *  · 显式 tabindex=-1 不参与循环（面板容器自身仍可程序化聚焦兜底）；
 *  · disabled / hidden / inert / aria-hidden 子树与计算样式不可见的节点跳过；
 *  · 输入法组合态（isComposing / keyCode 229 / compositionstart..end）完全放行，不 preventDefault；
 *  · 焦点在面板外时 Tab 进首项、Shift+Tab 进末项；首尾循环；中间位置交回浏览器原生顺序。
 */

export const SHEET_TABBABLE_SELECTOR = [
  "a[href]",
  "area[href]",
  "button:not([disabled])",
  "input:not([disabled]):not([type=\"hidden\"])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  "iframe",
  "object",
  "embed",
  "summary",
  "audio[controls]",
  "video[controls]",
  "[contenteditable]:not([contenteditable=\"false\"])",
  "[tabindex]",
].join(",");

/** 面板内可顺序聚焦的元素（DOM 顺序；跳过 tabindex=-1 与不可见/禁用节点）。 */
export function tabbableInSurface(surface: HTMLElement): HTMLElement[] {
  const view = surface.ownerDocument.defaultView;
  return Array.from(surface.querySelectorAll<HTMLElement>(SHEET_TABBABLE_SELECTOR)).filter((el) => {
    const explicitTabIndex = el.getAttribute("tabindex");
    // [tabindex="-1"] 只允许程序化聚焦（面板容器/焦点兜底），不进 Tab 循环。
    if (explicitTabIndex !== null && el.tabIndex < 0) return false;
    // 没有显式 tabindex 的 contenteditable 在部分 WebView 里 tabIndex 报 -1，但实际参与 Tab。
    if (explicitTabIndex === null && el.tabIndex < 0 && !el.hasAttribute("contenteditable")) return false;
    if (el.hasAttribute("disabled")) return false;
    if (el.closest("[inert], [hidden], [aria-hidden=\"true\"]")) return false;
    if (view) {
      const style = view.getComputedStyle(el);
      if (style.display === "none" || style.visibility === "hidden" || style.visibility === "collapse") return false;
    }
    return true;
  });
}

/** 输入法组合态判据（与 core/ime 同口径，另接受 hook 跟踪的 composition 状态）。 */
export function isImeComposingTab(event: Pick<KeyboardEvent, "isComposing" | "keyCode">, composing: boolean): boolean {
  return composing || event.isComposing === true || event.keyCode === 229;
}

/**
 * 处理一次 Tab 键：仅在实际接管焦点移动时 preventDefault 并返回 true。
 * 非 Tab / 带修饰键 / 输入法组合态 / 中间位置 ⇒ 返回 false（原生行为不变）。
 */
export function handleSheetFocusTab(event: KeyboardEvent, surface: HTMLElement, composing = false): boolean {
  if (event.key !== "Tab" || event.defaultPrevented) return false;
  if (event.ctrlKey || event.metaKey || event.altKey) return false;
  if (isImeComposingTab(event, composing)) return false;
  const doc = surface.ownerDocument;
  const active = doc.activeElement;
  const items = tabbableInSurface(surface);
  if (items.length === 0) {
    event.preventDefault();
    if (active !== surface) surface.focus({ preventScroll: true });
    return true;
  }
  const index = active instanceof HTMLElement ? items.indexOf(active) : -1;
  let target: HTMLElement | null = null;
  if (index === -1) target = event.shiftKey ? items[items.length - 1] : items[0];
  else if (event.shiftKey && index === 0) target = items[items.length - 1];
  else if (!event.shiftKey && index === items.length - 1) target = items[0];
  if (!target) return false;
  event.preventDefault();
  target.focus();
  return true;
}
