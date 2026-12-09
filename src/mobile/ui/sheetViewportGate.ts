/**
 * 移动端 Sheet「打开前等视口稳定」门控（261209；思源 waitForSheetViewport 同口径）。
 *
 * 问题：键盘收起是一段**视口动画**（Android adjustResize 的 innerHeight / edge-to-edge 的
 * visualViewport.height 会连发多帧 resize）。若在下滑途中就把 Sheet 挂出来，Sheet 贴着当时的
 * 半高视口画一帧，再被继续变高的视口顶走 —— 用户看到「先弹半屏再跳一下」。
 *
 * 判据（纯函数，便于逐态测）：
 *  · 可见高 ≥ 满高 - 2 且**持续 ≥ 32ms** ⇒ open（视口已停、键盘已收）；
 *  · 还没满高 / 刚满高不足 32ms ⇒ wait（继续采样）；
 *  · 从开始等起超过 **1s** ⇒ open（宁可弹一下也不让面板打不开）；
 *  · 高度信息缺失（无 visualViewport / 视口为 0）⇒ open（无信息时不能把人挡在外面）。
 *
 * 接线（MobileSheet.tsx 的 useSheetViewportGate）有一个**必要的快捷出口**：打开那一刻视口
 * 已经是满高（viewportIsFull）= 没有正在收的键盘，**立即开**，不走 32ms 稳定窗 —— 否则每次
 * 打开都白等两帧，调用方在「open 同一次更新里聚焦/全选输入框」的副作用会早于内容挂载而落空。
 * 稳定窗只在「打开时视口还没满高」（= 键盘正在收）时生效。
 *
 * DOM 接线在 MobileSheet.tsx：每 16ms 采一次样喂给这里。
 */

/** 满高需要连续稳定的时长。 */
export const SHEET_VIEWPORT_STABLE_MS = 32;
/** 最多等多久（超时放行）。 */
export const SHEET_VIEWPORT_TIMEOUT_MS = 1000;
/** 「满高」容差（滚动条/取整噪声）。 */
export const SHEET_VIEWPORT_FULL_MARGIN_PX = 2;
/** 采样间隔。 */
export const SHEET_VIEWPORT_POLL_MS = 16;

export interface SheetViewportSample {
  /** 当前可见视口高（visualViewport.height）；0/NaN = 未知。 */
  height: number;
  /** 满高基准（当前 innerHeight）。 */
  fullHeight: number;
  /** 本次采样时刻（ms）。 */
  now: number;
  /** 门控开始时刻（ms，超时放行）。 */
  startedAt: number;
  /** 视口「已满高」的起始时刻；null = 当前未满高（键盘还在 / 刚回弹）。 */
  stableSince: number | null;
}

export interface SheetViewportGateResult {
  decision: "open" | "wait";
  /** 下一次采样要继续带的「已满高起始时刻」。 */
  stableSince: number | null;
}

/** 视口此刻是否已是满高（±容差）：满高 = 没有正在收的键盘，打开路径可以直接开。 */
export function viewportIsFull(height: number, fullHeight: number): boolean {
  if (!(height > 0) || !(fullHeight > 0)) return false;
  return height >= fullHeight - SHEET_VIEWPORT_FULL_MARGIN_PX;
}

/** 一次采样 → 是否现在打开 Sheet（并把 stableSince 传回给下一次）。 */
export function gateSheetViewport(sample: SheetViewportSample): SheetViewportGateResult {
  const { height, fullHeight, now, startedAt, stableSince } = sample;
  if (!(fullHeight > 0) || !(height > 0)) return { decision: "open", stableSince };
  if (now - startedAt >= SHEET_VIEWPORT_TIMEOUT_MS) return { decision: "open", stableSince };
  const full = viewportIsFull(height, fullHeight);
  const since = full ? (stableSince ?? now) : null;
  if (since !== null && now - since >= SHEET_VIEWPORT_STABLE_MS) return { decision: "open", stableSince: since };
  return { decision: "wait", stableSince: since };
}
