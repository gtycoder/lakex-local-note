/**
 * 底部 Sheet / 抽屉「下滑关闭」的**判据单一来源**（261110 用户点单，取代底部 Sheet 上语义错位的右滑关闭；
 * 261209 按思源 bindBottomSheetDrag 补齐速度判据 / 进度换算 / 起手区排除）。
 *
 * 手势口径（与语雀/飞书/思源一致）：
 *  · 内部滚动容器**不在顶部**时不启动（否则会抢列表滚动）；
 *  · 向下拖动超过 4px 才接住手势（避免误触）；
 *  · 松手判定 = **距离**（≥ min(120, 面板高 × 25%)）**或速度**（位移 > 20px 且 > 0.6px/ms 的快甩）；
 *  · 起手点在输入控件/可编辑区内时不接手势（软键盘、双击选词、光标拖动留给原生）；
 *  · 拖动进度（0..1）= 位移 / 面板高，写成 CSS 变量让遮罩跟手淡出。
 * 只有判据与常量在这里；DOM 接线在 useSwipeDownDismiss.ts。
 */

/** 接住手势的最小位移（防误触）。 */
export const SWIPE_DOWN_ENGAGE_PX = 4;

/** 松手距离阈值上限：高面板也**不要求**拖过这个值（思源 min(120, h×25%) 的 120）。 */
export const SWIPE_DOWN_MAX_DISTANCE_PX = 120;
/** 面板高占比（思源同口径 25%）。 */
export const SWIPE_DOWN_DISTANCE_RATIO = 0.25;

/** 快甩判定：位移必须超过这个值（思源 offset > 20）。 */
export const SWIPE_DOWN_FLICK_PX = 20;
/** 快甩速度阈值（px/ms，思源 v > 0.6）。 */
export const SWIPE_DOWN_FLICK_VELOCITY = 0.6;

/** 关闭后吞掉紧随 touchend 的合成 click 的时间窗（思源 300ms 同口径）。 */
export const SWIPE_DOWN_CLICK_SWALLOW_MS = 300;

/** 拖动进度挂到 scrim 与 sheet **共同祖先**上的 CSS 变量（scrim 用它算透明度）。 */
export const SWIPE_DOWN_DRAG_VAR = "--mb-sheet-drag";

/**
 * 起手点落在这些控件内部时不启动下滑关闭（默认 ∩ 可扩展）：
 * 软键盘输入、双击选词、拖光标都要留给原生手势；`.mb-sheet__body .mb-input` 覆盖自绘输入行。
 */
export const SWIPE_DOWN_IGNORE_SELECTOR = [
  "input",
  "textarea",
  "select",
  "[contenteditable='']",
  "[contenteditable='true']",
  ".mb-sheet__body .mb-input",
].join(", ");

/** 松手距离阈值：min(120, 面板高 × 25%)；高度未知时沿用 96（老口径的兜底值）。 */
export function swipeDownThreshold(heightPx: number): number {
  if (!(heightPx > 0)) return 96;
  return Math.round(Math.min(SWIPE_DOWN_MAX_DISTANCE_PX, heightPx * SWIPE_DOWN_DISTANCE_RATIO));
}

/** 是否接住手势：向下且滚动容器在顶部。 */
export function shouldEngageSwipeDown(deltaY: number, scrollTop: number): boolean {
  return deltaY > SWIPE_DOWN_ENGAGE_PX && scrollTop <= 0;
}

/** 最近两次采样的速度（px/ms，向下为正）；时间没有前进时记 0（自动化环境的同一毫秒事件）。 */
export function swipeVelocity(prevY: number, prevAt: number, y: number, at: number): number {
  const dt = at - prevAt;
  if (!(dt > 0)) return 0;
  return (y - prevY) / dt;
}

/**
 * 松手时是否关闭：**距离够了**（≥ 阈值）凭位移关；**不够但甩得快**（位移 > 20 且 > 0.6px/ms）也关。
 * `velocity` 缺省 = 0（慢拖，只认距离）。
 */
export function shouldDismissOnRelease(deltaY: number, heightPx: number, velocity = 0): boolean {
  if (deltaY >= swipeDownThreshold(heightPx)) return true;
  return deltaY > SWIPE_DOWN_FLICK_PX && velocity > SWIPE_DOWN_FLICK_VELOCITY;
}

/** 拖动进度（0..1）= 已拖距离 / 面板高；向上拖 / 高度未知 = 0，超过面板高夹到 1。 */
export function swipeDownDragProgress(deltaY: number, heightPx: number): number {
  if (!(heightPx > 0) || !(deltaY > 0)) return 0;
  return Math.min(1, deltaY / heightPx);
}
