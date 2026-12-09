import { useEffect, type RefObject } from "react";
import {
  SWIPE_DOWN_CLICK_SWALLOW_MS,
  SWIPE_DOWN_DRAG_VAR,
  SWIPE_DOWN_IGNORE_SELECTOR,
  shouldDismissOnRelease,
  shouldEngageSwipeDown,
  swipeDownDragProgress,
  swipeVelocity,
} from "./swipeDownDismiss";

/**
 * 下滑关闭（底部 Sheet / 侧边抽屉共用）：跟手位移 → 松手过阈值（或快甩）关闭，否则回弹。
 *
 * - 只认**纵向**：横向手势（侧边抽屉的左/右滑）不受影响；
 * - 内部滚动容器（默认 `.mb-sheet__body`）不在顶部时**不启动** ⇒ 不抢列表滚动；
 * - 起手点在输入控件 / 可编辑区 / Sheet 内输入行里时**不启动**（见 SWIPE_DOWN_IGNORE_SELECTOR），
 *   默认排除项之外还能用 ignoreSelector 追加（resizable Sheet 的头部 = 调高度，归 useSheetResize）；
 * - 拖动中给表面加 `is-dragging`（临时关掉 transform 过渡，保证跟手），并把进度写到
 *   scrim 与 sheet 的**共同祖先**的 `--mb-sheet-drag`（scrim 的 opacity 跟着变）；松手两样都清掉；
 * - **确实 dismiss 后**才在 300ms 内吞掉紧随的合成 click：不吞掉的话，松手补发的 click 会落到
 *   刚刚露出来的下层元素上（用户体感「关了面板还顺手点开了一个文档」）；
 * - 减少动效由 CSS（prefers-reduced-motion）兜底，本 hook 不写媒体查询。
 */
export interface SwipeDownDismissOptions {
  enabled: boolean;
  /** 内部滚动容器选择器；不传 = 不做滚动位置判定（整面可拖的抽屉/创建面板）。 */
  scrollSelector?: string;
  /** 拖动期间挂到表面上的类名（用来禁用过渡），默认 is-dragging。 */
  draggingClass?: string;
  /** 追加到默认排除列表（输入控件/可编辑区）的选择器，例：resizable Sheet 的 `.mb-sheet__head`。 */
  ignoreSelector?: string;
}

/** 当前待生效的一次「吞 click」清理函数（同一时刻只留一个：后一次 dismiss 覆盖前一次）。 */
let pendingClickSwallow: (() => void) | null = null;

/** 清掉尚未命中的吞 click 监听（测试/异常路径清场用；正常路径由 300ms 定时器自己收）。 */
export function cancelPendingClickSwallow(): void {
  pendingClickSwallow?.();
  pendingClickSwallow = null;
}

/**
 * 吞掉**紧随其后的一次 click**：捕获阶段挂 window、命中即摘、300ms 没命中自动摘（不误伤后续点击）。
 * 只对「本次确实 dismiss 了」启用 —— 回弹的那次不吞，否则正常点按会被吃掉。
 */
export function swallowNextClick(durationMs: number = SWIPE_DOWN_CLICK_SWALLOW_MS): void {
  if (typeof window === "undefined") return;
  cancelPendingClickSwallow();
  let done = false;
  let timer = 0;
  const cleanup = (): void => {
    if (done) return;
    done = true;
    window.removeEventListener("click", onClick, true);
    if (timer) window.clearTimeout(timer);
    timer = 0;
    if (pendingClickSwallow === cleanup) pendingClickSwallow = null;
  };
  const onClick = (event: MouseEvent): void => {
    event.preventDefault();
    event.stopPropagation();
    cleanup();
  };
  timer = window.setTimeout(cleanup, durationMs);
  window.addEventListener("click", onClick, true);
  pendingClickSwallow = cleanup;
}

/** 事件时刻（ms）：优先用高精度 event.timeStamp；自动化/异常环境下回落到 performance.now。 */
function eventTime(event: Event): number {
  const ts = event.timeStamp;
  if (typeof ts === "number" && Number.isFinite(ts) && ts > 0) return ts;
  return typeof performance !== "undefined" ? performance.now() : Date.now();
}

export function useSwipeDownDismiss(
  ref: RefObject<HTMLElement | null>,
  onDismiss: () => void,
  { enabled, scrollSelector, draggingClass = "is-dragging", ignoreSelector }: SwipeDownDismissOptions,
): void {
  useEffect(() => {
    const el = ref.current;
    if (!enabled || !el) return;
    const ignore = SWIPE_DOWN_IGNORE_SELECTOR + (ignoreSelector ? ", " + ignoreSelector : "");
    let startY = 0;
    /** 记录最后一次 move 的 Y：部分环境（自动化/CDP）的 touchend 不带 changedTouches，靠它兜底。 */
    let lastY = 0;
    /** 最近一次采样的 (y, t) —— 松手速度由「最近两次 move」算出（思源同口径）。 */
    let sampleY = 0;
    let sampleAt = 0;
    let velocity = 0;
    let active = false;
    let dragging = false;
    /** 进度变量挂点（缓存，避免每帧读 parentElement；松手清掉）。 */
    let dragHost: HTMLElement | null = null;

    const scrollTopOf = (): number => {
      if (!scrollSelector) return 0;
      const scroller = el.querySelector<HTMLElement>(scrollSelector);
      return scroller?.scrollTop ?? 0;
    };
    const hostOf = (): HTMLElement | null => {
      if (!dragHost) dragHost = el.parentElement;
      return dragHost;
    };
    /**
     * 清进度变量：**连已经离场的挂点也清**（卸载时 effect cleanup 可能晚于 DOM 移除 ⇒
     * el.parentElement 已经是 null；只按当前父节点找会把 --mb-sheet-drag 永久留在 body/宿上，
     * 之后所有 .mb-scrim 都变半透明）。
     */
    const clearProgress = (): void => {
      const hosts = new Set<HTMLElement>();
      if (dragHost) hosts.add(dragHost);
      const parent = el.parentElement;
      if (parent) hosts.add(parent);
      for (const host of hosts) host.style.removeProperty(SWIPE_DOWN_DRAG_VAR);
      dragHost = null;
    };
    const reset = (): void => {
      el.style.transform = "";
      el.classList.remove(draggingClass);
      clearProgress();
      active = false;
      dragging = false;
      velocity = 0;
    };
    const onStart = (event: TouchEvent): void => {
      if ((event.target as Element | null)?.closest?.(ignore)) return;
      if (event.touches.length !== 1) { reset(); return; }
      active = true;
      dragging = false;
      velocity = 0;
      startY = event.touches[0]!.clientY;
      lastY = startY;
      sampleY = startY;
      sampleAt = eventTime(event);
    };
    const onMove = (event: TouchEvent): void => {
      if (!active || event.touches.length !== 1) return;
      const y = event.touches[0]!.clientY;
      const at = eventTime(event);
      const deltaY = y - startY;
      velocity = swipeVelocity(sampleY, sampleAt, y, at);
      sampleY = y;
      sampleAt = at;
      lastY = y;
      if (!shouldEngageSwipeDown(deltaY, scrollTopOf())) return;
      dragging = true;
      if (event.cancelable) event.preventDefault();
      el.classList.add(draggingClass);
      el.style.transform = "translate3d(0, " + deltaY + "px, 0)";
      const progress = swipeDownDragProgress(deltaY, el.getBoundingClientRect().height);
      hostOf()?.style.setProperty(SWIPE_DOWN_DRAG_VAR, String(Math.round(progress * 1000) / 1000));
    };
    const onEnd = (event: TouchEvent): void => {
      if (!active) return;
      const deltaY = (event.changedTouches[0]?.clientY ?? lastY) - startY;
      const dismiss = dragging && shouldDismissOnRelease(deltaY, el.getBoundingClientRect().height, velocity);
      reset();
      if (!dismiss) return;
      // 先挂吞 click 再关：面板关闭是同步渲染，合成 click 在下一个任务才到。
      swallowNextClick();
      onDismiss();
    };
    el.addEventListener("touchstart", onStart, { passive: true });
    el.addEventListener("touchmove", onMove, { passive: false });
    el.addEventListener("touchend", onEnd);
    el.addEventListener("touchcancel", reset);
    return () => {
      el.removeEventListener("touchstart", onStart);
      el.removeEventListener("touchmove", onMove);
      el.removeEventListener("touchend", onEnd);
      el.removeEventListener("touchcancel", reset);
      reset();
    };
  }, [ref, onDismiss, enabled, scrollSelector, draggingClass, ignoreSelector]);
}
