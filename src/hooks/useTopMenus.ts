import { useCallback, useEffect, useState, type RefObject } from "react";
import { isInsideOverlaySurface } from "../components/ui/Overlay";

export interface TopMenuRefs {
  moreTriggerRef?: RefObject<HTMLElement>;
  moreMenuRef?: RefObject<HTMLElement>;
}

function containsTarget(ref: RefObject<HTMLElement> | undefined, target: Node): boolean {
  return Boolean(ref?.current?.contains(target));
}

/**
 * Owns the shell-level「文档操作」portal menu without coupling it to App's domain state.
 *
 * 261213：工作空间（空间合一）菜单随一级空间入口搬到左侧活动轨而删除；这里只剩顶栏「更多」一个下拉。
 */
export function useTopMenus(refs: TopMenuRefs = {}) {
  const [topMenuOpen, setTopMenuOpen] = useState(false);

  const closeMenus = useCallback(() => {
    setTopMenuOpen(false);
  }, []);

  useEffect(() => {
    if (!topMenuOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      // 悬停子菜单（「导出 ▸」等）是**独立 portal 表面**，不在 trigger/menu 的 DOM 里：
      // 不豁免的话 pointerdown 会先关掉父菜单、子项在 click 之前就被卸载
      // ⇒ 用户看到「点了没反应」（261112 报「文档右上角导出不能用」）。判据与 Overlay 同源。
      if (isInsideOverlaySurface(target)) return;
      if (!containsTarget(refs.moreTriggerRef, target) && !containsTarget(refs.moreMenuRef, target)) {
        setTopMenuOpen(false);
      }
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    return () => document.removeEventListener("pointerdown", onPointerDown, true);
  }, [refs.moreMenuRef, refs.moreTriggerRef, topMenuOpen]);

  return { topMenuOpen, setTopMenuOpen, closeMenus };
}
