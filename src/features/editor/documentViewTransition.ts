/**
 * 261224 · 跨文档快照过渡（Aexus StandaloneNavigationMotion 的浏览器原生版）。
 *
 * 用 Chromium 的 View Transitions：旧文档可见 DOM 由浏览器截成快照 → React 同步换活动标签 →
 * 旧/新快照默认 opacity 交叉淡出；不克隆复杂编辑器 DOM，不截屏、不阻塞输入。
 * 无 API / prefers-reduced-motion → 直接切。时长为 --lake-motion-fast（250ms），ease-out 沿用令牌。
 */
import { flushSync } from "react-dom";

export interface DocumentViewTransitionOptions {
  reducedMotion?: boolean;
}

function prefersReducedMotion(): boolean {
  return typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** 在事件处理器里调用：update 必须就是「切 active note / 改可见性」那一次 React state 更新。 */
export function beginDocumentViewTransition(update: () => void, options: DocumentViewTransitionOptions = {}): void {
  const reduced = options.reducedMotion ?? prefersReducedMotion();
  if (reduced || typeof document.startViewTransition !== "function") {
    update();
    return;
  }
  let ran = false;
  try {
    const transition = document.startViewTransition(() => {
      ran = true;
      flushSync(update);
    });
    void transition.ready.then(() => {
      const style = getComputedStyle(document.documentElement);
      const duration = Number.parseFloat(style.getPropertyValue("--lake-motion-fast")) || 250;
      const easing = style.getPropertyValue("--lake-ease-standard").trim() || "ease-out";
      for (const animation of document.getAnimations()) {
        const effect = animation.effect;
        if (!effect || !("pseudoElement" in effect)) continue;
        const pseudo = (effect as KeyframeEffect).pseudoElement;
        if (!pseudo?.includes("::view-transition")) continue;
        try { effect.updateTiming({ duration, easing }); } catch { /* 过渡被取消则 irrelevant */ }
      }
    }).catch(() => { /* transition skipped: 内容已经切过去 */ });
    void transition.finished.catch(() => {});
  } catch {
    if (!ran) update();
  }
}
