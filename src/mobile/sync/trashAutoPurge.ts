/** Local disk cleanup scheduled after startup, foreground and synchronization. */
import type { MobileTrashTreeItem } from "../data/trashRepository.js";

import { selectExpiredTrashRoots } from "../../core/trashPolicy.js";

import { TRASH_AUTO_PURGE_DAYS } from "../../core/settingsDefaults";
export { TRASH_AUTO_PURGE_DAYS };

/** 每批处理的条数：一批 ≈ 一次事件循环让出，避免长任务卡住 UI。 */
export const TRASH_PURGE_BATCH_SIZE = 20;

/** 候选行（= bridge.listTrashTree 的返回行；只取判据需要的字段）。 */
export interface TrashRootCandidate {
  id: string;
  kind: "folder" | "note";
  parentId: string | null;
  deletedAt: string | null;
  cloudDeleted?: boolean;
}

export { trashRootsOf } from "../../core/trashPolicy.js";
export { selectExpiredTrashRoots };

/** 默认让出：给渲染/输入事件一个执行机会（不用 requestIdleCallback —— 它可能长时间不回调）。 */
function yieldToUi(): Promise<void> {
  return new Promise<void>((resolve) => { setTimeout(resolve, 0); });
}

export interface ScheduledTrashPurgeDeps<T extends TrashRootCandidate = MobileTrashTreeItem> {
  /** 读回收站全量（bridge.listTrashTree）。 */
  listTrash: () => Promise<readonly T[]>;
  /** 带过期守卫的彻底删除；返回是否真的删了（false = 已恢复/未到期，跳过）。 */
  purge: (root: T, expiredBefore: string) => Promise<boolean>;
  /** 阈值（默认 TRASH_AUTO_PURGE_DAYS；<=0 = 关闭）。 */
  days?: number;
  cloudDeletedOnly?: boolean;
  /** 测试注入时钟。 */
  now?: () => number;
  /** 每批条数（默认 TRASH_PURGE_BATCH_SIZE）。 */
  batchSize?: number;
  /** 批间让出（测试注入空实现，免得依赖真实定时器）。 */
  yieldToUi?: () => Promise<void>;
}

export interface ScheduledTrashPurgeResult {
  /** 真的删掉的条数（不含被守卫跳过的）。 */
  purged: number;
  /** 单条失败数（失败不中断其余，下次时机再试）。 */
  failed: number;
  /** 上一轮还没跑完 ⇒ 本轮整体跳过。 */
  skipped: boolean;
}

/** 单飞标记：就绪与回前台可能同时触发，别叠两轮（列表/删除都会重复做）。 */
let purging = false;

/** 就绪/回前台调用一次：到期项分批彻底删除。失败不抛给 UI（调用方只写日志）。 */
export async function runScheduledTrashPurge<T extends TrashRootCandidate>(
  deps: ScheduledTrashPurgeDeps<T>,
): Promise<ScheduledTrashPurgeResult> {
  if (purging) return { purged: 0, failed: 0, skipped: true };
  purging = true;
  try {
    const days = deps.days ?? TRASH_AUTO_PURGE_DAYS;
    // 关闭时连回收站都不读（一次桥往返都不花）。
    if (!Number.isFinite(days) || days <= 0) return { purged: 0, failed: 0, skipped: false };
    const now = deps.now ? deps.now() : Date.now();
    const expired = selectExpiredTrashRoots(await deps.listTrash(), { now, days })
      .filter(({ root }) => !deps.cloudDeletedOnly || root.cloudDeleted);
    if (expired.length === 0) return { purged: 0, failed: 0, skipped: false };

    const batchSize = Math.max(1, deps.batchSize ?? TRASH_PURGE_BATCH_SIZE);
    const yieldBetweenBatches = deps.yieldToUi ?? yieldToUi;
    let purged = 0;
    let failed = 0;
    for (let offset = 0; offset < expired.length; offset += batchSize) {
      const batch = expired.slice(offset, offset + batchSize);
      for (const { root, expiredBefore } of batch) {
        try {
          if (await deps.purge(root, expiredBefore)) purged += 1;
        } catch {
          // 单条失败（行被并发改掉/文件删不掉等）：不中断整轮，下次时机再来。
          failed += 1;
        }
      }
      // 批间让出主线程；最后一批不需要。
      if (offset + batchSize < expired.length) await yieldBetweenBatches();
    }
    return { purged, failed, skipped: false };
  } finally {
    purging = false;
  }
}
