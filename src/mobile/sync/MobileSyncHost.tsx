/**
 * 移动端同步的全局挂载点（261215）：
 *  - 顶部常驻进度条：订阅 syncProgressStore，在首页/工作区/任意页面都可见（只要同步在跑）；
 *  - 首次同步「选择合并方式」弹窗：按需 lazy 加载 FirstEncounterSheet（把 firstEncounter/manualSync 留在按需 chunk，
 *    不抬高首屏 entry；弹窗只在第一次同步触发）。
 * 不承载同步逻辑本身（manualSync.ts / bridge.syncNow 是唯一来源）。
 */
import { lazy, Suspense, useEffect, useSyncExternalStore } from "react";
import { describeSyncProgress, readSyncProgress, subscribeSyncProgress, syncProgressPercent } from "./syncProgressStore";
import { getPendingEncounterFacts, subscribePendingEncounterFacts } from "./encounterStore";

const FirstEncounterSheet = lazy(() => import("./FirstEncounterSheet").then((m) => ({ default: m.FirstEncounterSheet })));

export function MobileSyncHost() {
  const progress = useSyncExternalStore(subscribeSyncProgress, readSyncProgress, readSyncProgress);
  const facts = useSyncExternalStore(subscribePendingEncounterFacts, getPendingEncounterFacts, getPendingEncounterFacts);
  const pct = syncProgressPercent(progress);
  // 261215：未拉取图片占位 + 同步结束后自动恢复。放在这里（已懒加载的 host）挂载，入口不增负。
  useEffect(() => {
    let uninstall: (() => void) | undefined;
    let alive = true;
    void import("../editor/assetPlaceholderApp").then((m) => {
      if (alive) uninstall = m.installAssetPlaceholderApp();
    }).catch(() => undefined);
    return () => { alive = false; uninstall?.(); };
  }, []);
  return (
    <>
      {progress && (
        <div className="mb-sync-progress" role="status" aria-live="polite" data-testid="mobile-sync-progress">
          <span className="mb-sync-progress__text">{describeSyncProgress(progress)}</span>
          <progress className="mb-sync-progress__bar" max={100} value={pct ?? undefined} aria-label="同步进度" />
        </div>
      )}
      {facts && (
        <Suspense fallback={null}>
          <FirstEncounterSheet />
        </Suspense>
      )}
    </>
  );
}
