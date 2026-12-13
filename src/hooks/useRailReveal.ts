/**
 * 「整条左侧活动轨 = 目录栏召唤区」（261213 用户定稿，替换旧左缘跟手把手）。
 *
 * 契约：**文档空间（知识库）**里，指针进入活动轨 → 驻留 RAIL_REVEAL_DWELL_MS 后浮出目录浮层；
 * 离开活动轨（且不是进入目录浮层本身）→ 收起（复用 shell 的延迟收起）；目录已固定（docked）⇒ 不召唤。
 * 其它空间不接指针（App 只在 library 传 handlers）⇒ 轨只切换空间，不弹目录。
 * 拖动排序时由宿主调用 cancelRailReveal（防止拖一半弹出目录）。
 * 只用 ref + 定时器，不引入 state（指针高频事件不能触发整棵 App 重渲染）。
 */
import { useCallback, useEffect, useRef } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";
import { RAIL_REVEAL_DWELL_MS } from "../desktop/desktopTypes";

export interface UseRailRevealOptions {
  /** 只有文档空间（知识库）才允许轨道召唤目录。 */
  enabled: boolean;
  showSidebarPreview: () => void;
  hideSidebarPreview: () => void;
  /** 目录栏渲染形态：docked = 已可见，不召唤（窄窗按 floating 渲染时会召唤）。 */
  sidebarRenderMode: string;
}

export function useRailReveal({ enabled, showSidebarPreview, hideSidebarPreview, sidebarRenderMode }: UseRailRevealOptions) {
  const timer = useRef<number | null>(null);
  const cancelRailReveal = useCallback(() => {
    if (timer.current !== null) {
      window.clearTimeout(timer.current);
      timer.current = null;
    }
  }, []);

  const onRailPointerEnter = useCallback((event: ReactPointerEvent<HTMLElement>) => {
    if (!enabled || sidebarRenderMode === "docked") return;
    // 每次进入轨都重新武装驻留计时（浮层已开时 showSidebarPreview 幂等；按下触发 pointerdown 会取消计时）。
    if (event.buttons !== 0) return;
    cancelRailReveal();
    timer.current = window.setTimeout(() => {
      timer.current = null;
      showSidebarPreview();
    }, RAIL_REVEAL_DWELL_MS);
  }, [cancelRailReveal, enabled, showSidebarPreview, sidebarRenderMode]);

  const onRailPointerLeave = useCallback((event: ReactPointerEvent<HTMLElement>) => {
    cancelRailReveal();
    const to = event.relatedTarget;
    // 指针进入目录浮层本身 ⇒ 保持打开（浮层自带 onPreviewEnter/Leave）。
    if (to instanceof Element && to.closest(".sidebar")) return;
    hideSidebarPreview();
  }, [cancelRailReveal, hideSidebarPreview]);

  const onRailPointerCancel = useCallback(() => { cancelRailReveal(); }, [cancelRailReveal]);

  useEffect(() => {
    if (!enabled || sidebarRenderMode === "docked") cancelRailReveal();
  }, [cancelRailReveal, enabled, sidebarRenderMode]);

  // 窗口失焦 / 页面隐藏收不到 pointerleave ⇒ 取消驻留，避免回来时莫名弹出。
  useEffect(() => {
    const clear = () => cancelRailReveal();
    const onVisibilityChange = () => { if (document.visibilityState === "hidden") clear(); };
    window.addEventListener("blur", clear);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      window.removeEventListener("blur", clear);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [cancelRailReveal]);

  useEffect(() => () => cancelRailReveal(), [cancelRailReveal]);

  return { onRailPointerEnter, onRailPointerLeave, onRailPointerCancel, cancelRailReveal };
}
