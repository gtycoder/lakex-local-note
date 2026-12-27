/**
 * 模态浮层打开时让背景不可聚焦（261115 A09；261227 M-06 抽成共享工具）。
 *
 * `role="dialog" + aria-modal` 只是声明，不会像 `showModal()` 那样让背景失活；
 * 这里用 `inert` 补齐半个语义（Desktop Dialog / NativeDialog 的 modal 语义与 ImageLightbox 共用）。
 * 三条边界：
 *  ① 只处理真正的模态表面；
 *  ② 跳过我们自己的浮层表面（.ln-scrim / .ln-overlay-surface / [data-context-menu]）：
 *     对话框里打开的菜单/气泡是独立 body 层 portal，inert 掉它们等于菜单点不动；
 *  ③ 引用计数：嵌套模态同时挂着时，内层关闭不能把外层仍需要的 inert 撤掉。
 */
const INERT_OWNERS = new Map<HTMLElement, number>();
const OVERLAY_SURFACE_SELECTOR = ".ln-scrim, .ln-overlay-surface, [data-context-menu]";

export function applyBackgroundInert(surface: HTMLElement | null): () => void {
  if (!surface || typeof document === "undefined") return () => {};
  const scrim = surface.closest(OVERLAY_SURFACE_SELECTOR) ?? surface;
  const applied: HTMLElement[] = [];
  for (const child of Array.from(document.body.children)) {
    if (!(child instanceof HTMLElement)) continue;
    if (child === scrim || child.contains(scrim) || scrim.contains(child)) continue;
    if (child.matches(OVERLAY_SURFACE_SELECTOR) || child.querySelector(OVERLAY_SURFACE_SELECTOR)) continue;
    if (["SCRIPT", "STYLE", "LINK", "TEMPLATE"].includes(child.tagName)) continue;
    const owners = INERT_OWNERS.get(child) ?? 0;
    // 别人（例如移动端分页的 inert）已经加了、且不是我们加的 ⇒ 不接管，关闭时也不要摘。
    // ⚠️ 必须按 owners 判断而不是 hasAttribute：嵌套对话框时**子层 effect 先跑**
    //    （React 子先于父），父层此刻还看不到 inert，但它仍要参与引用计数。
    if (owners === 0 && child.hasAttribute("inert")) continue;
    INERT_OWNERS.set(child, owners + 1);
    if (owners === 0) child.setAttribute("inert", "");
    applied.push(child);
  }
  return () => {
    for (const el of applied) {
      const owners = (INERT_OWNERS.get(el) ?? 1) - 1;
      if (owners <= 0) {
        INERT_OWNERS.delete(el);
        el.removeAttribute("inert");
      } else {
        INERT_OWNERS.set(el, owners);
      }
    }
  };
}
