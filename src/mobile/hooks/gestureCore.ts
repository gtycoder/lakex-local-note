/**
 * 移动端手势公共核心（对齐思源 mobile/util/touchGesture.ts + touch.ts 的判定口径）。
 * 只放纯函数/常量，供 usePanelDrag / 弹层右滑关闭共用，避免各写一套轴锁。
 */
export type TouchAxis = "x" | "y";
/** 抽屉侧：左 = 目录（设置页也复用它），右 = 大纲。 */
export type PanelSide = "left" | "right";

/** 轴锁阈值：位移先越过它才判定横/纵（与思源 SIZE_DRAG_THRESHOLD 同量级）。 */
export const GESTURE_AXIS_THRESHOLD = 8;
/** 抽屉提交阈值：慢拖需越过视口宽的 1/3（思源 touch.ts:311）。 */
export const PANEL_COMMIT_RATIO = 1 / 3;
/** 快速滑动窗口：抬手时距 touchstart 小于该值即视为“快滑”，短距离也提交（思源 touch.ts:309）。 */
export const QUICK_FLICK_MS = 1000;

/** 系统手势边缘保留区（261027）：Android 手势导航的返回手势从左右边缘起手，
 *  抽屉横滑若从边缘起手会与系统抢；思源同样把边缘 8px 让给系统（touch.ts:378-386）。 */
export const SYSTEM_EDGE_GUARD_PX = 8;

/** 落点是否落在系统手势边缘（左右各 guard px）——落在边缘时不接管横滑，交给系统返回手势。 */
export function isSystemEdgeStart(x: number, width: number, guard = SYSTEM_EDGE_GUARD_PX): boolean {
  if (!(width > guard * 2)) return false;
  return x <= guard || x >= width - guard;
}

export const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);

/** 位移先越过阈值且横向占优才算横滑；否则返回 undefined（交给纵向滚动）。 */
export function getTouchAxis(xDiff: number, yDiff: number, threshold = GESTURE_AXIS_THRESHOLD): TouchAxis | undefined {
  if (Math.max(Math.abs(xDiff), Math.abs(yDiff)) < threshold) return undefined;
  return Math.abs(xDiff) > Math.abs(yDiff) ? "x" : "y";
}

/** 已知的横向滚动内容件（快路径）。之前把「通用祖先 overflow 遍历」整个否掉了，理由是
 *  1px 级 scrollWidth 误差；261224 起重做为「先查名单 → 再沿祖先找 overflowX 且方向还能滚」，
 *  判据始终要求 scrollWidth > clientWidth+1 且 overflowX ∈ auto|scroll|overlay（不再只靠名单）。
 *
 *  261224：CodeMirror 6 代码块的实际横向滚动容器是 **.cm-scroller**（overflow-x:auto），
 *  而 .ne-codeblock / .ne-codeblock-content 的 scrollWidth === clientWidth（它们只是外框）。
 *  此前列表只有外框选择器 ⇒ target.closest() 量到的是不会滚动的 .ne-codeblock，
 *  代码块横滑被当成抽屉手势、同时拉出大纲/目录（用户录屏）。旧 CodeMirror 5 的滚动层
 *  .CodeMirror-scroll 一并列入；SiYuan 也是先找 code block 的真正滚动层再判方向（touch.ts）。
 *  注意：必须比 .ne-codeblock 更靠近 target 的 .cm-scroller 被 closest 先命中。 */
const HSCROLL_CONTENT = ".ne-table-wrap, .ne-table-hole, .ne-codeblock, .ne-codeblock-content, .cm-scroller, .CodeMirror-scroll, .av__scroll, .av__kanban, .viewer-container";

/** 这个层朝 dx 方向是否还能继续横滚（scrollWidth 恰多 1px 的测量误差不算）。 */
function canScrollHorizontally(element: HTMLElement, dx: number): boolean {
  if (element.scrollWidth <= element.clientWidth + 1) return false;
  if (dx < 0 && Math.ceil(element.clientWidth + element.scrollLeft) < element.scrollWidth) return true;
  if (dx > 0 && element.scrollLeft > 1) return true;
  return false;
}

/**
 * 手势落点是否处于“可横向滚动”的内容里（对齐思源 isHorizontalScrollable）：
 * 命中且该内容在滑动方向仍可继续滚动 → 交给原生横向滚动，不触发抽屉。dx = currentX - startX。
 */
export function isHorizontalScrollable(target: Element | null, dx: number): boolean {
  if (!target || typeof target.closest !== "function") return false;
  const known = target.closest<HTMLElement>(HSCROLL_CONTENT);
  if (known && canScrollHorizontally(known, dx)) return true;
  // 261224 排查其他插入块：数据表卡（.lake-data-table__tablewrap / __viewbar / __kanban-columns）、
  // 文本绘图、行内公式、原生 table 的 ne-table-inner-wrap 等，真正可横滚的层各不相同且不在名单里。
  // 按思源 touch.ts isHorizontalScrollable 的口径沿祖先找：**必须**是 computed overflowX 为
  // auto/scroll/overlay 且该方向还有滚动量——只有 scrollWidth 大一点（overflow visible）不算，
  // 所以不会因为 1px 误差把普通正文滑动误判成“可滚”而拉不出抽屉。
  let node: Element | null = target;
  while (node && node !== document.body && node !== document.documentElement) {
    if (node !== known) {
      const overflowX = getComputedStyle(node).overflowX;
      if (
        (overflowX === "auto" || overflowX === "scroll" || overflowX === "overlay") &&
        canScrollHorizontally(node as HTMLElement, dx)
      ) return true;
    }
    node = node.parentElement;
  }
  return false;
}

/** 抽屉跟手进度：raw>0 表示往“拉开该侧”的方向；已展开时从 1 递减到 0（反向滑动自然回退）。 */
export function panelProgress(openAtStart: boolean, raw: number, width: number): number {
  return openAtStart ? clamp01(1 + raw / width) : clamp01(raw / width);
}

/**
 * 新手势要拉开哪一侧：右滑开左栏、左滑开右栏（思源口径）。
 * 该侧没有可开的面板时返回 null ⇒ 手势作废、不拉任何抽屉（例：表格/多维表/画板没有大纲，
 * 左滑就不该拉出一个空面板）。只用于“打开”，已展开的面板仍按原逻辑滑动关闭。
 */
export function swipeTargetSide(dx: number, canOpen?: (side: PanelSide) => boolean): PanelSide | null {
  const side: PanelSide = dx > 0 ? "left" : "right";
  return !canOpen || canOpen(side) ? side : null;
}

/**
 * 释放时是否提交到“目标态”（openAtStart 时目标态是继续开；否则是打开）：
 * 慢拖越过视口宽 1/3，或快速短滑（<quickMs 且位移过阈值）。反向滑动 moved 归 0 → 不提交。
 */
export function panelCommit(openAtStart: boolean, raw: number, elapsedMs: number, width: number, quickMs = QUICK_FLICK_MS): boolean {
  const moved = openAtStart ? Math.max(0, -raw) : Math.max(0, raw);
  const quickFlick = elapsedMs < quickMs && moved > GESTURE_AXIS_THRESHOLD;
  const passed = moved > width * PANEL_COMMIT_RATIO || quickFlick;
  return openAtStart ? !passed : passed;
}
