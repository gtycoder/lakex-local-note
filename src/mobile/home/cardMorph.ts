/**
 * 移动端共享元素转场（M-01，261227）：卡片克隆 → 目标矩形。
 *
 * 规则：
 *  - 克隆只保持**原始** left/top/width/height；运动只用 transform（translate3d + scale）与 opacity，
 *    由 mobile.css 的 `.mb-morph-card` 读 `--mobile-duration-panel` / `--mobile-ease-out`，
 *    不再过渡 left/top/width/height/border-radius，也不常驻 will-change。
 *  - 同一时刻只有一个克隆：再次触发或卸载时取消旧句柄（取消会移除旧克隆并清掉监听/计时器）。
 *  - 扩张结束等 transform 的 transitionend，淡出结束等 opacity 的 transitionend；缺失事件时走
 *    MORPH_FALLBACK_MS（= --mobile-duration-panel 250ms + 50ms 余量）兜底，两段共用可中断收尾。
 *  - prefers-reduced-motion 下不创建克隆（瞬时到位）。
 */
import { useCallback, useEffect, useRef } from "react";

/** CSS `--mobile-duration-panel`（250ms）+ 50ms 余量；transitionend 不触发时的兜底。 */
export const MORPH_FALLBACK_MS = 300;

export interface CardMorphHandle {
  cancel(): void;
}

function prefersReducedMotion(): boolean {
  return typeof window !== "undefined"
    && typeof window.matchMedia === "function"
    && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** 启动一次克隆转场；调用方负责在下次触发/卸载时 cancel()。 */
export function startCardMorph(
  card: HTMLElement | null,
  target: HTMLElement | null,
  onDone?: () => void,
): CardMorphHandle | null {
  if (!card || !target) return null;
  if (prefersReducedMotion()) return null;
  const from = card.getBoundingClientRect();
  const to = target.getBoundingClientRect();
  if (!from.width || !from.height || !to.width || !to.height) return null;

  const clone = card.cloneNode(true) as HTMLElement;
  clone.classList.add("mb-morph-card");
  clone.setAttribute("aria-hidden", "true");
  // 静态起点（不参与过渡）；位移/缩放全部交给 transform（合成层）。
  clone.style.left = `${from.left}px`;
  clone.style.top = `${from.top}px`;
  clone.style.width = `${from.width}px`;
  clone.style.height = `${from.height}px`;
  clone.style.transform = "translate3d(0, 0, 0) scale(1, 1)";
  document.body.appendChild(clone);
  // 先强制结算起点样式，再写目标 transform ⇒ CSS transition 在同一帧起播（不用 rAF 门控）。
  clone.getBoundingClientRect();

  const dx = to.left - from.left;
  const dy = to.top - from.top;
  const sx = to.width / from.width;
  const sy = to.height / from.height;
  let phase: "expand" | "fade" | "done" = "expand";
  let timer = 0;
  let removed = false;

  const cleanup = (): void => {
    if (timer) window.clearTimeout(timer);
    timer = 0;
    clone.removeEventListener("transitionend", onTransitionEnd);
  };
  const remove = (): void => {
    if (removed) return;
    removed = true;
    phase = "done";
    cleanup();
    clone.remove();
    onDone?.();
  };
  const beginFade = (): void => {
    if (phase !== "expand") return;
    phase = "fade";
    if (timer) window.clearTimeout(timer);
    clone.classList.add("is-out");
    timer = window.setTimeout(remove, MORPH_FALLBACK_MS);
  };
  function onTransitionEnd(event: TransitionEvent): void {
    if (event.target !== clone) return;
    if (phase === "expand" && event.propertyName === "transform") beginFade();
    else if (phase === "fade" && event.propertyName === "opacity") remove();
  }
  clone.addEventListener("transitionend", onTransitionEnd);
  clone.style.transform = `translate3d(${dx}px, ${dy}px, 0) scale(${sx}, ${sy})`;
  timer = window.setTimeout(beginFade, MORPH_FALLBACK_MS);

  return {
    cancel(): void {
      if (removed) return;
      removed = true;
      phase = "done";
      cleanup();
      clone.remove();
    },
  };
}

/** HomePage 用：任何时刻只保留一个活动克隆；再次触发或卸载时取消并移除旧克隆。 */
export function useCardMorph(): (card: HTMLElement | null, target: HTMLElement | null) => void {
  const activeRef = useRef<CardMorphHandle | null>(null);
  const cancel = useCallback(() => {
    activeRef.current?.cancel();
    activeRef.current = null;
  }, []);
  useEffect(() => cancel, [cancel]);
  return useCallback((card: HTMLElement | null, target: HTMLElement | null) => {
    cancel();
    let handle: CardMorphHandle | null = null;
    handle = startCardMorph(card, target, () => {
      if (activeRef.current === handle) activeRef.current = null;
    });
    activeRef.current = handle;
  }, [cancel]);
}
