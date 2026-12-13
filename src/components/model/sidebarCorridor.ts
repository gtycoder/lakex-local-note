/**
 * 目录浮层「走廊」判据（261213 从 sidebarHoverMachine 收窄搬出）。
 *
 * floating 态下，指针落在这几块里都算「还在目录附近」，不自动收起：
 *  · .activity-rail —— 左侧活动轨（261213 起整条轨就是召唤区，移回轨上要保持浮层）；
 *  · .sidebar —— 目录浮层本身。
 * （旧版还有 .edge-hotzone：左缘把手热区已随「整条轨召唤」删除。）
 */
export const SIDEBAR_CORRIDOR_SELECTORS = [".activity-rail", ".sidebar"] as const;

export function isInSidebarCorridor(hits: readonly boolean[]): boolean {
  return hits.some(Boolean);
}
