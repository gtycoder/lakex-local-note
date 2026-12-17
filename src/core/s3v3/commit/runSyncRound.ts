/**
 * v4 整轮编排（E2-3 的「四相」内核）：把已有的纯/IO 模块串成**一轮同步**。
 *
 * 它的存在意义 = 引擎切换前先把「顺序与不变量」定死在一个可测单元里：
 *   plan（决策）→ apply（正文/声明 IO）→ assets（声明差集）→ buildPublishIndex（合成真相）
 *   → commit（锁 + 读回 + 指针）→ executePending（对象清理）→ settle*（意图生命周期）。
 *
 * 本函数**不做**：读 pointer/索引、写基线、选区/UI 进度、换机全量重拉（这些留在引擎/适配层）。
 * 失败语义：apply/commit 的 warning 全量透出；commit 返回 retry 时**不**执行清理（下一轮重来）。
 */
import { observedCloudVersion, type LakeIndex, type QuickNotesIndex, type S3v3Pointer } from "../protocol/index.js";
import type { PendingDelete } from "../../s3v3Gate.js";
import { planSync, type PlanState, type PlanWorld } from "../plan/plan.js";
import type { PlanWarning, SyncPlan } from "../plan/types.js";
import { applyPlan, type ApplyPorts, type ApplyResult } from "../apply/applyPlan.js";
import { applyAssets, type ApplyAssetsResult, type AssetContext, type AssetPorts } from "../apply/applyAssets.js";
import { sha256Hex } from "../../syncUtils.js";
import type { TrashRetentionProposal } from "../../trashPolicy.js";
import { prepareTextBodyMerges, syncEntryKey, useMergedTextBodies } from "./mergeTextBodies.js";
import { buildPublishIndex, type PublishWorld } from "./buildPublishIndex.js";
import { commitPlan, type CommitOptions, type CommitOutcome, type CommitPorts } from "./commitPlan.js";
import type { PendingDeletePorts } from "./executePending.js";
import { settlePublished, settleUnpublished, type IntentLogState } from "./intentLog.js";

export interface RoundPorts extends Omit<ApplyPorts, "putRemote">, Omit<CommitPorts, "putRemote">, AssetPorts, PendingDeletePorts {
  /** 三处端口共用：声明/索引要走 gzip 标记，正文不需要。 */
  putRemote(key: string, bytes: Uint8Array, opts?: { gzip?: boolean }): Promise<void>;
  loadIntentLog(): Promise<IntentLogState>;
  saveIntentLog(state: IntentLogState): Promise<void>;
  loadPending(): Promise<PendingDelete[]>;
  savePending(pending: PendingDelete[]): Promise<void>;
}

export interface RoundInput {
  local: PlanWorld;
  base: PlanWorld | null;
  remote: PlanWorld;
  /** 计划所基于的 pointer；null = **首传**（云端还没有 pointer）。 */
  basePointer: S3v3Pointer | null;
  deviceId: string;
  state?: PlanState;
  commitOptions?: CommitOptions;
  /** 首次相遇四选项（SYNC-PROTOCOL §21）：透传给 planSync 决策映射层。 */
  encounter?: import("../../firstEncounter.js").FirstEncounterMode;
  /** 首次相遇落回收站用时间戳（trashedAt）。 */
  now?: string;
  /** 长期未同步的 cloud-wins：旧 baseline 没记录的本地新建项保留 upload。 */
  staleRebase?: boolean;
  trashRetentionProposal?: TrashRetentionProposal;
  expireMirroredTrash?: boolean;
  downloadConcurrency?: number;
  uploadConcurrency?: number;
  /** 进度上报（引擎桥到 UI；纯可选，缺省不报）。 */
  progress?: (p: { phase: "archives" | "reads" | "uploads" | "deletes" | "asset-put" | "asset-get"; done: number; total: number; bytesDone: number }) => void;
  /** 261215：每批正文下完后的渐进落库钩子（引擎提供；仅移动端开启）。 */
  onBodiesApplied?: (ctx: { plan: SyncPlan; apply: ApplyResult }) => void | Promise<void>;
}

export interface RoundResult {
  plan: SyncPlan;
  apply: ApplyResult;
  assets: ApplyAssetsResult;
  publish: PublishWorld | null;
  commit: CommitOutcome;
  deleted: number;
  remainingPending: PendingDelete[];
  intents: IntentLogState;
  /** 本轮结束后的 pointer（commit 发布/不变；retry 时仍是 base）。 */
  nextPointer: S3v3Pointer;
  warnings: PlanWarning[];
  autoMerged?: number;
}

/** 跑一轮。commit 为 retry 时不做清理/意图结算（等价于引擎的 PublishRetry：整轮重来）。 */
export async function runSyncRound(input: RoundInput, ports: RoundPorts): Promise<RoundResult> {
  if (!input.basePointer) throw new Error("runSyncRound 需要 basePointer（无基线请先走首拉路径）");
  const basePointer = input.basePointer;
  const planInput = { local: input.local, base: input.base, remote: input.remote,
    observedCloudVersion: observedCloudVersion(basePointer),
    trashRetentionProposal: input.trashRetentionProposal, expireMirroredTrash: input.expireMirroredTrash,
    state: input.state ?? { restorePending: [], purgeIntents: [], folderPurgeIntents: [] }, encounter: input.encounter, now: input.now, staleRebase: input.staleRebase === true };
  let plan = planSync(planInput);
  const mergedBodies = await prepareTextBodyMerges(plan, input.encounter ? null : input.base, input.local, input.remote, ports);
  let applyPorts = ports;
  if (mergedBodies.size) {
    plan = planSync({ ...planInput, state: { ...planInput.state, forcePublish: true } });
    useMergedTextBodies(plan, mergedBodies);
    applyPorts = {
      ...ports,
      async readLocalBody(space, id) {
        const current = await ports.readLocalBody(space, id);
        const merged = mergedBodies.get(syncEntryKey(space, id));
        if (!merged) return current;
        if (!current || sha256Hex(current) !== merged.expectedLocalHash) throw new Error("自动合并期间本地正文已修改，请重试同步");
        return merged.bytes;
      },
    };
  }

  const apply = await applyPlan(plan, applyPorts, {
    // 261113（P2 #10）：user-purge 的对象删除推迟到发布成功之后（先发布后清理）。
    deferUserPurgeDeletes: true,
    downloadConcurrency: input.downloadConcurrency,
    uploadConcurrency: input.uploadConcurrency,
    ...(input.progress ? { onProgress: (p) => input.progress!({ phase: p.phase, done: p.done, total: p.total, bytesDone: p.bytes }) } : {}),
    ...(input.onBodiesApplied ? { onBodiesBatch: (partial) => input.onBodiesApplied!({ plan, apply: partial }) } : {}),
  });
  // 261214 规则 2：把「上次同步的声明 hash」按 note/小记整理给资产段，用于判「云端已删（仅本地）」。
  // 基线就是上次成功同步的索引，不需要额外存储；只有本轮要发布的条目才会去取 base 声明。
  const baseAssetsHash = { lake: {} as Record<string, string>, quickNotes: {} as Record<string, string> };
  const baseAssetVersions = { lake: {} as Record<string, string>, quickNotes: {} as Record<string, string> };
  for (const [space, entries] of [["lake", input.base?.lake.notes ?? []], ["quickNotes", input.base?.quickNotes.items ?? []]] as const) {
    for (const entry of entries) {
      if (entry.assetsHash) baseAssetsHash[space][entry.id] = entry.assetsHash;
      if (entry.objectVersion) baseAssetVersions[space][entry.id] = entry.objectVersion;
    }
  }
  const assetCtx: AssetContext = { declarations: apply.declarations, baseAssetsHash, baseAssetVersions };
  const assets = await applyAssets(plan, assetCtx, ports, {
    downloadConcurrency: input.downloadConcurrency,
    uploadConcurrency: input.uploadConcurrency,
    ...(input.progress ? { onProgress: (p) => input.progress!({ phase: p.phase, done: p.done, total: p.total, bytesDone: p.bytes }) } : {}),
  });

  if ([...apply.failedUploads, ...assets.failedUploads].some((entry) => mergedBodies.has(syncEntryKey(entry.space, entry.id)))) {
    throw new Error("自动合并结果未上传，本地版本仍保留，可重新同步");
  }
  const publish = buildPublishIndex(
    plan,
    // 失败回退的「旧版本」必须取**远端**世界（取本地 = 自己回退到自己，索引必然变化 ⇒ 引用未落盘正文）。
    { lake: input.remote.lake, quickNotes: input.remote.quickNotes },
    { failedUploads: [...apply.failedUploads, ...assets.failedUploads], assetsHashes: assets.assetsHashes },
  );
  const commit = await commitPlan({ plan, next: publish, base: basePointer, deviceId: input.deviceId }, ports, input.commitOptions ?? {});

  // plan 的警告必须一起透出（冲突留档 conflict_kept_history 只在 plan 里产生；漏掉会让 UI 冲突清单为空）。
  const warnings: PlanWarning[] = [...plan.warnings, ...apply.warnings, ...assets.warnings];
  // retry：本轮决定作废（索引已写也只是孤儿对象，由 deepCleanup 兜底），不碰清理与意图。
  if (commit.status === "retry") {
    return { plan, apply, assets, publish, commit, deleted: 0, remainingPending: [], intents: input.state ? { intents: input.state.purgeIntents.map((id) => ({ noteId: id, targetEpoch: basePointer.epoch, targetGeneration: basePointer.generation })), restorePending: input.state.restorePending } : { intents: [], restorePending: [] }, nextPointer: basePointer, warnings };
  }

  for (const merged of mergedBodies.values()) {
    await ports.writeLocalBody(merged.space, merged.id, merged.bytes);
  }

  // 清理：只有本轮真的发布了新 pointer 才清（unchanged/skipped 不产生新的孤儿）。
  const nextLake: LakeIndex = publish?.lake ?? input.remote.lake;
  const nextQuick: QuickNotesIndex = publish?.quickNotes ?? input.remote.quickNotes;
  // A logical ID and its storage keys can be reused by a concurrent restore.
  // Sync only publishes the deletion. Reclaim unreachable objects through deepCleanup,
  // which computes reachability from the current pointer and protects recent uploads.
  // Local files have already been handled by the repository's purge transaction.
  const pending = await ports.loadPending();
  const remainingPending: PendingDelete[] = [];
  if (pending.length > 0) await ports.savePending(remainingPending);

  // 意图结算：发布成功 ⇒ bump；未发布 ⇒ 按更高代 + 索引缺席清。
  const log = await ports.loadIntentLog();
  const failedRestoreIds = new Set([...apply.failedUploads, ...assets.failedUploads].map(item => item.id));
  const restoredIds: string[] = [];
  if (log.restorePending.length > 0) {
    const restoreIds = new Map([...input.local.lake.notes, ...input.local.lake.folders, ...input.local.quickNotes.items]
      .filter((entry) => entry.restoreId).map((entry) => [entry.id, entry.restoreId]));
    const publishedRestores = new Set([...nextLake.notes, ...nextLake.folders, ...nextQuick.items]
      .filter((entry) => entry.restoreId && !entry.trashedAt && restoreIds.get(entry.id) === entry.restoreId)
      .map((entry) => entry.id));
    const legacyPublished = new Set([...plan.publishes.lake, ...plan.publishes.quickNotes]);
    for (const id of log.restorePending) {
      if (!failedRestoreIds.has(id) && (restoreIds.has(id) ? publishedRestores.has(id) : legacyPublished.has(id))) {
        restoredIds.push(id);
      }
    }
  }
  const nextPointer = commit.status === "published" ? commit.pointer : basePointer;
  const intents = commit.status === "published"
    ? settlePublished(log, { epoch: nextPointer.epoch, generation: nextPointer.generation, publishedIds: plan.deletes.map((d) => d.id), restoredIds })
    : settleUnpublished(log, { epoch: nextPointer.epoch, generation: nextPointer.generation, indexIds: [...nextLake.notes.map((n) => n.id), ...nextLake.folders.map((f) => f.id), ...nextQuick.items.map((q) => q.id)], restoredIds });
  await ports.saveIntentLog(intents);

  return { plan, apply, assets, publish, commit, deleted: 0, remainingPending, intents, nextPointer, warnings, autoMerged: mergedBodies.size };
}
