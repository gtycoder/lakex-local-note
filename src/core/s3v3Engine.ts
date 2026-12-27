/**
 * S3v3 同步引擎编排层（v4 四相内核是唯一实现，旧 v3 路径已删）：职责 = 读 pointer/索引、选入口路径、
 * 写 state/基线、上报；「决策 + 整轮 IO」委托 `s3v3/commit/runSyncRound`（docs/SYNC-PROTOCOL.md §8）。
 *
 * 四相编排职责图（顺序与不变量的单一来源 = runSyncRound.ts 头注释）：
 *   plan（三方合并 s3v3Decision/s3v3Merge/plan/*）→ apply（正文/声明 IO）→ assets（声明差集传输）
 *   → buildPublishIndex（合成真相）→ commit（锁 + 读回 + 写 pointer）→ executePending（清理）→ settle（意图）。
 * 入口四分支（syncOnceInner）：常规轮 syncOnceRound / 全量重拉 syncPullAllRound / 首轮上传 syncFirstRound /
 * 首次相遇合并轮（SYNC-PROTOCOL §21）；「保存并同步」pushQuickNote = quickPush/pipeline 薄委托（§12.3），整轮不感知。
 *
 * 边界（不做什么）：不做合并判定（纯逻辑在 s3v3Decision/s3v3Merge/plan/positionMerge，SYNC-PROTOCOL §9）；
 * 不碰协议结构/密钥/序列化（s3v3/protocol/*）；不做 UI 选区与弹窗。
 *
 * 红线引注：本地是真相（AGENTS §3#1）；发布 = 锁 + 读回 + pointer、无 CAS（SYNC-PROTOCOL §2/§12.1）；
 * 删除 = 缺席（§10）、恢复唯一显式例外（AGENTS §3#4）；传输并发 12 上限（AGENTS §3#13）；深清窗口（§14）。
 */

import { hasExplicitRestoreSince, type TrashRetentionProposal } from "./trashPolicy.js";
import { SYNC_SAFETY_WINDOW_DAYS } from "./settingsDefaults.js";
import { sha256Hex } from "./syncUtils.js";
import {
  S3V3_POINTER_KEY,
  bodyKey,
  declarationKey,
  entryAssetKey,
  indexKey,
  isValidSafeSegment,
  lakeBodyKey,
  SYNC_OBJECT_PREFIXES } from "./s3v3/protocol/s3v3Keys.js";
import {
  declarationHashOf,
  indexHashOf,
  parseLakeIndexBytes,
  parseQuickNotesIndexBytes,
  pruneQuickPurgedIds,
  serializeLakeIndex,
  serializeQuickNotesIndex,
  validateAssetDeclaration,
  type AssetDeclaration,
  type LakeIndex,
  type LakeNoteEntry,
  type QuickNotesIndex } from "./s3v3/protocol/s3v3Index.js";
import type { S3v3Pointer } from "./s3v3/protocol/s3v3Types.js";
import { validatePointer } from "./s3v3/protocol/s3v3Types.js";
import { runSyncRound, type RoundResult } from "./s3v3/commit/runSyncRound.js";
import type { ApplyResult } from "./s3v3/apply/applyPlan.js";
import type { ApplyAssetsResult } from "./s3v3/apply/applyAssets.js";
import type { ReadOp, SyncPlan } from "./s3v3/plan/types.js";
import type { AssetChange, AssetSpace } from "./assetDirty.js";
import { initialRound, type InitialRoundResult } from "./s3v3/commit/initialRound.js";
import { pullRound, readRemoteIndexes } from "./s3v3/commit/pullRound.js";
import { fieldChangedIdsOf, finalizeRemotePurged, mergeRoundIntoState, noteTagChangeDirections, planStateOf, planWorldOf, tagChangeDirections } from "./s3v3/commit/engineBridge.js";
import { createRoundPorts } from "./s3v3/commit/roundPorts.js";
import { isSuspiciousBodyChange, isUnexplainedBodyChange } from "./s3v3/state/bodyChangeGuard.js";
import type { DeviceBaseline, DeviceState, S3v3DeviceStore } from "./s3v3DeviceStore.js";
import { buildBootstrapBaseline, isBootstrapBaseline, rebaseBootstrapBaseline } from "./portable/bootstrapBaseline.js";
import type { SyncWarning } from "./sharedTypes.js";
import type { S3v3Remote } from "./s3v3Ports.js";
import { selectConflictEvents, type SyncConflictEvent } from "./syncConflictLog.js";
import { sameSyncTargetKey } from "./firstEncounter.js";
import { WELCOME_NOTE_ID, WELCOME_QUICK_NOTE_ID } from "./lakeDocForm.js";
import { runQuickPush } from "./s3v3/quickPush/pipeline.js";
import type { QuickPushResult } from "./s3v3/quickPush/types.js";
import { clampTransferConcurrency, DEFAULT_DOWNLOAD_CONCURRENCY, DEFAULT_UPLOAD_CONCURRENCY, runTransferPipeline } from "./s3v3Transfer.js";
import { countRemoteOps, resetRemoteOpStats, roundRequestCounts, type RemoteOpStats } from "./s3v3/remoteStats.js";
import type { S3v3RoundRequests, S3v3RoundRetries } from "./s3v3Report.js";
import { throwIfTaskAborted } from "./taskControl.js";

const MAX_PUBLISH_RETRIES = 6;
/** 「首轮并发首传」竞态重试上限（261027）：两端同时空桶首传时，后到者可能先读到 pointer=null、
 *  再 list 到对端已上传的对象 ⇒ pointer-corrupt。等对端发布完 pointer 再同步一次即可（若真是损坏，
 *  重试仍失败、错误码不变，不会掩盖问题）。 */
const MAX_CLOUD_RACE_RETRIES = 2;
/** 四相内核的发布锁等待（ms）：**只在锁被别人持有时才产生等待**，正常轮零成本。
 *  3s（commitPlan 默认）在 6~7 端同时发布时会把「锁忙」当失败（并发压测 42 次里 7 次），故提到 10s。 */
const PUBLISH_LOCK_WAIT_MS = 10_000;
/** 锁忙的外层总预算（含上面单次等待 + 退避）：超了才把 lock-busy 抛给 UI，避免无界空转。 */
const PUBLISH_LOCK_BUSY_BUDGET_MS = 20_000;
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * 全量拉取失败时写回的「待重试」基线。
 * · 已有基线：原样保留并打标 pendingPullAll（旧内容/旧代际仍有效，只是不能作为完整同步结果）。
 * · 没有基线：用**空世界**占位（空索引的真实 hash + 低于云端 pointer 的 generation）。
 *   不用本地世界占位，是因为适配器 saveBaseline 会顺带把基线条目标 synced / 结算恢复标记，
 *   占位基线不能触发这类「发布已成功」的副作用；下一轮只会被 pendingPullAll 分支消费。
 */
function pendingPullBaselineOf(pointer: S3v3Pointer, previous: DeviceBaseline | null): DeviceBaseline {
  if (previous) return { ...previous, pendingPullAll: true };
  const lake: LakeIndex = { v: 3, space: "lake", notes: [], folders: [] };
  const quickNotes: QuickNotesIndex = { v: 3, space: "quickNotes", items: [], tags: [] };
  return {
    epoch: pointer.epoch,
    generation: Math.max(0, pointer.generation - 1),
    lakeCommit: indexHashOf(serializeLakeIndex(lake)),
    quickNotesCommit: indexHashOf(serializeQuickNotesIndex(quickNotes)),
    lake,
    quickNotes,
    pendingPullAll: true,
  };
}

/**
 * 资产声明是**不可变内容寻址对象**（key = declHash）⇒ 进程内可安全跨轮/跨引擎复用。
 * 桌面每轮都会 new 一个引擎：没有这层缓存时，元数据漂移导致大量 applyRemote 的轮次会
 * 逐篇重复 GET 声明对象（崩溃追赶实测 4,070 次 meta GET 的一部分）。上限 4096 条 + **LRU**
 * （命中刷新队尾，避免热点声明被新条目挤掉；跨引擎共享是刻意的）。
 */
const DECL_CACHE_LIMIT = 4096;
const DECL_CACHE = new Map<string, AssetDeclaration>();

/** 错误类型与分类上收到 `s3v3/protocol/syncErrors`（整轮引擎与独立单条推送管线共用同一份）。 */
export { S3v3SyncError, classifyS3v3Error, type S3v3ErrorClass } from "./s3v3/protocol/syncErrors.js";
import { S3v3SyncError } from "./s3v3/protocol/syncErrors.js";
import { LOCK_DEADLINE_MS, LOCK_KEY, LOCK_TTL_MS } from "./s3v3/protocol/publishLock.js";
class PublishRetry extends Error {}

export interface S3v3SyncOptions {
  trashRetentionProposal?: TrashRetentionProposal;
  expireMirroredTrash?: boolean;
  /** 同步安全窗口（天）：墓碑保留与「长期未同步按新端 cloud-wins」共用；缺省 180。 */
  syncSafetyWindowDays?: number;
  /** 上次成功同步时间（ISO）；调用方从本地状态读入。缺省 = 不做长期未同步判定。 */
  lastSuccessfulSyncAt?: string;
  /** 内部：本轮按旧 baseline 分类的 cloud-wins（staleRebase / bootstrap 底稿）。 */
  staleRebase?: boolean;
  /** 云端为空且本地有数据时的选择；未给则抛 empty-cloud，交给 UI 询问。 */
  onEmptyCloud?: "upload" | "stay";
  /** 按需资产（P0-4，261026）：首拉只拉 pointer/索引/正文，媒体字节延后到打开/预览时补拉。
   *  默认 false（保持全量语义）；移动端可由「按需下载附件」开关打开。 */
  /** 「云端首次相遇」（SYNC-PROTOCOL §21）：弹窗选定的合并方式；判定需要询问且缺省时抛 first-encounter-decision-required。 */
  firstEncounter?: { mode: import("./firstEncounter.js").FirstEncounterMode };
  /** 当前云端目标身份（targetKeyOf）：随基线盖章，换目标 = 重新判定首次相遇。 */
  targetKey?: string;
  /** 261215：正文分块渐进落库（移动端开启；桌面默认 false 保持既有落库节奏）。 */
  progressiveApply?: boolean;
}
export interface S3v3SyncReport {
  downloadedNotes: number;
  uploadedNotes: number;
  /** 细分（261028）：文档/小记/目录/字节；旧字段保留给兼容调用方。 */
  uploadedDocuments?: number;
  downloadedDocuments?: number;
  uploadedQuickNotes?: number;
  downloadedQuickNotes?: number;
  uploadedFolders?: number;
  downloadedFolders?: number;
  uploadedBytes?: number;
  downloadedBytes?: number;
  /** 261204：本轮随索引发布的标签变更（新增/改名/删除；标签随 quick 索引同步，无正文段）。 */
  uploadedTags?: number;
  /** 261204：本轮从远端应用的标签变更。 */
  downloadedTags?: number;
  /** 261217：本轮上传的文档/小记标签关联变更（tagIds 排序集合 / tagsUpdatedAt），与标签目录计数分开。 */
  uploadedTagLinks?: number;
  /** 261217：本轮从远端应用的文档/小记标签关联变更。 */
  downloadedTagLinks?: number;
  deletedObjects: number;
  published: boolean;
  generation: number | null;
  /** 兼容旧调用方/日志的一行式消息（与 warningDetails 一一对应子集）。 */
  warnings: string[];
  /** 结构化警告（UI 展示/点击定位；SyncWarningKind 见 src/core/sharedTypes.ts）。 */
  warningDetails: SyncWarning[];
  /** 本轮被远端覆盖、已强制写本地历史的文档（UI 冲突清单/角标；对齐旧协议 supersededNotes）。 */
  supersededNotes: Array<{ id: string; title: string; space?: "lake" | "quickNotes"; localUpdatedAt?: string; remoteUpdatedAt?: string }>;
  autoMerged?: number;
  /** 本轮远端请求分类计数（只含次数，不含 key/凭据/正文）。 */
  requests?: S3v3RoundRequests;
  /** 本轮内部重试次数（发布冲突 / 锁忙 / 云端竞态）。 */
  retries?: S3v3RoundRetries;
}
/** 引擎级进度（P0-6）：阶段 + 已下/总数 + 字节；UI 据此显示进度条与预计剩余。 */
export interface S3v3Progress {
  phase: "connect" | "metadata" | "bodies" | "declarations" | "assets" | "apply" | "uploads" | "finalize" | "done";
  done?: number;
  total?: number;
  bytesDone?: number;
  bytesTotal?: number;
}

/** 深度清理选项（手动/周期；不进入日常同步）。 */
export interface S3v3DeepCleanupOptions {
  dryRun?: boolean;
  /** 额外保留的相对键（本机历史快照引用的 `assets/<noteId>/<filename>` 等）。 */
  extraKeep?: Iterable<string>;
  /** 保留窗口（天）：窗口内对象一律不删（默认 7；<=0 = 立即到期，只保留显式 keep）。 */
  retentionDays?: number;
  /** 时钟注入（测试用）。 */
  now?: () => Date;
  /** 取消：只在安全点检查（网络/批量边界）；已删除对象幂等可重试。 */
  signal?: AbortSignal;
  /** 进度：scan（读 pointer/索引）→ declarations（读资源声明）→ list（列举前缀）→ delete（分批删除）→ done。 */
  onProgress?: (progress: S3v3DeepCleanupProgress) => void;
}

export type S3v3DeepCleanupPhase = "scan" | "declarations" | "list" | "delete" | "done";

export interface S3v3DeepCleanupProgress {
  phase: S3v3DeepCleanupPhase;
  done: number;
  total: number;
}

export interface S3v3DeepCleanupResult {
  /** 实际删除（dryRun 时为「将删除」）的相对键。 */
  deleted: string[];
  /** 显式 keep 集大小。 */
  kept: number;
  dryRun: boolean;
  /** 已不可达但仍在保留窗口内、本轮跳过删除的对象数。 */
  skippedRecent: number;
  /** provider 未返回 lastModified（无法判龄）而保守保留的对象数。 */
  ageUnknown: number;
  /** 被额外保护的上一版索引 key（每空间至多 1 个）。 */
  previousIndexes: string[];
}

/** 单条小记推送结果（「保存并同步」）；实现已迁到 `s3v3/quickPush`，此处保留导出路径。 */
export type { QuickPushResult, QuickPushResult as QuickNotePushResult } from "./s3v3/quickPush/types.js";

export interface S3v3EngineOptions {
  remote: S3v3Remote;
  device: S3v3DeviceStore;
  deviceId: string;
  now?: () => Date;
  /** 发布锁最长等待（ms）；测试可调小。默认 LOCK_DEADLINE_MS。 */
  lockWaitMs?: number;
  /** 四相内核（本轮发布）的锁等待（ms）：只在锁被别的端持有时才等；默认 PUBLISH_LOCK_WAIT_MS。 */
  publishLockWaitMs?: number;
  /** 阶段耗时回调（诊断慢同步/卡顿）：phase + 距上一阶段毫秒数。 */
  onPhase?: (phase: string, ms: number) => void;
  /** 结构化进度回调（阶段 + 计数 + 字节；桥接层负责节流，引擎不节流）。 */
  onProgress?: (progress: S3v3Progress) => void;
  /** 上传并发（261025 用户批准从 8 提到 12；实测首同步约 1.5x）。 */
  transferConcurrency?: number;
  /** 下载流水线并发（正文/声明/资产共用；默认 20，clamp 1..32）。 */
  downloadConcurrency?: number;
  /** 大对象分片大小（字节；默认 8MB，<=0 关闭分片）。仅当 remote.getRange 存在且没有原生整对象流式时生效。 */
  largeAssetChunkBytes?: number;
}

const emptyState = (): DeviceState => ({
  lake: { v: 3, space: "lake", notes: [], folders: [] },
  quickNotes: { v: 3, space: "quickNotes", items: [], tags: [] },
  folders: [],
  pendingAssets: [],
  intents: [],
  pending: [],
  remotePurged: [],
  restorePending: [] });

export class S3v3SyncEngine {
  /** 当前云端目标身份（targetKeyOf）：syncOnce 开头从 opts 捕获，供 stampTargetKey 盖章。 */
  private targetKey?: string;
  private readonly remote: S3v3Remote;
  private readonly device: S3v3DeviceStore;
  private readonly deviceId: string;
  private readonly now: () => Date;
  private readonly lockWaitMs: number;
  private readonly publishLockWaitMs: number;
  private readonly onPhase?: (phase: string, ms: number) => void;
  private readonly onProgress?: (progress: S3v3Progress) => void;
  private readonly transferConcurrency: number;
  private readonly downloadConcurrency: number;
  /** 最近一轮使用的同步安全窗口（供单条小记推送 prune 沿用）。 */
  private syncSafetyWindowDays = SYNC_SAFETY_WINDOW_DAYS;
  /** 大对象分片阈值（261027）：超过则按 Range 并发下载；0 = 关闭。 */
  private readonly largeAssetChunkBytes: number;
  private progressiveApply = false;
  private phaseStart = 0;
  /** 远端请求分类计数（随引擎生命周期累积；每轮 sync 开头清零）。 */
  private readonly remoteOps: RemoteOpStats;
  /** 最近一轮 sync 的重试计数（成功/失败都保留；诊断摘要用）。 */
  private roundRetries: S3v3RoundRetries = { publish: 0, lockBusy: 0, cloudRace: 0 };

  /**
   * 云端正文缓存（仅 lake）：同一轮里「预取 → 应用」复用同一份字节，避免同一篇再 GET 一次。
   *
   * 生命周期（SD-02）——**只服务当前批/当前轮，绝不跨轮常驻**：
   *  · pullAll（首拉/全量重拉）：每下完 BODY_CHUNK 篇并落库后立即 clearBodyCache()，峰值 = 一批；
   *  · incrementalSync：预取的正文在 apply 写盘后逐篇 dropBody()（缓存随消费下降），应用环结束再整体清空；
   *  · restoreMissingBody：拉回并落盘后立即释放，不留「每条缺正文一份」；
   *  · sync() 每轮结束（含异常/发布重试）finally 兜底清空，引擎实例不会带着正文进下一轮；
   *  · 硬上限 = BODY_CACHE_MAX_ENTRIES / BODY_CACHE_MAX_BYTES（FIFO 淘汰）：任何漏清的调用点也只多占一批。
   */
  private readonly bodyCache = new Map<string, Uint8Array>();
  /** bodyCache 当前字节数（插入/删除同步记账，避免每次求和）。 */
  private bodyCacheBytes = 0;
  /** 诊断/护栏（SD-02）：引擎生命周期内的峰值条目/字节（测试断言「不随库大小线性增长」）。 */
  private bodyCachePeakEntries = 0;
  private bodyCachePeakBytes = 0;
  /** 本轮/本引擎实例里「发布锁被别人占着」的次数（诊断与并发回归用；正常轮恒 0）。 */
  publishLockBusyRetries = 0;
  private warnings: string[] = [];
  private warningDetails: SyncWarning[] = [];
  private supersededNotes: Array<{ id: string; title: string; space?: "lake" | "quickNotes"; localUpdatedAt?: string; remoteUpdatedAt?: string }> = [];

  constructor(opts: S3v3EngineOptions) {
    const counted = countRemoteOps(opts.remote);
    this.remote = counted.remote;
    this.remoteOps = counted.stats;
    this.device = opts.device;
    this.deviceId = opts.deviceId;
    this.now = opts.now ?? (() => new Date());
    this.lockWaitMs = opts.lockWaitMs ?? LOCK_DEADLINE_MS;
    this.publishLockWaitMs = Math.max(0, Math.floor(opts.publishLockWaitMs ?? PUBLISH_LOCK_WAIT_MS));
    this.onPhase = opts.onPhase;
    this.onProgress = opts.onProgress;
    this.transferConcurrency = clampTransferConcurrency(opts.transferConcurrency, DEFAULT_UPLOAD_CONCURRENCY);
    this.downloadConcurrency = clampTransferConcurrency(opts.downloadConcurrency, DEFAULT_DOWNLOAD_CONCURRENCY);
    this.largeAssetChunkBytes = Math.max(0, Math.floor(opts.largeAssetChunkBytes ?? 8 * 1024 * 1024));
  }

  /** 记录阶段耗时；回调异常不影响同步。 */
  private phase(name: string): void {
    const now = Date.now();
    const ms = now - this.phaseStart;
    this.phaseStart = now;
    try { this.onPhase?.(name, ms); } catch { /* 日志回调自行负责 */ }
  }

  private iso(): string { return this.now().toISOString(); }

  /** 进度上报（UI 回调异常绝不影响同步）。 */
  private emitProgress(progress: S3v3Progress): void {
    try { this.onProgress?.(progress); } catch { /* UI 回调自行负责 */ }
  }

  /** applyPlan/applyAssets 的粗粒度阶段 → 引擎进度阶段（正文/附件分开，UI 才能如实显示进度）。 */
  private emitApplyProgress(p: { phase: string; done: number; total: number; bytesDone: number }): void {
    const phase: S3v3Progress["phase"] =
      p.phase === "reads" ? "bodies" :
      p.phase === "asset-get" ? "assets" :
      p.phase === "uploads" || p.phase === "asset-put" ? "uploads" : "apply";
    this.emitProgress({ phase, done: p.done, total: p.total, bytesDone: p.bytesDone });
  }

  /**
   * 261215 渐进落库：每批正文下完就把「已有正文的远端条目」合并进当前状态并 saveState，
   * 让 UI 先看到框架/文档/小记正文；附件与后续批次继续跑。**不写 baseline、不发布**，
   * 中途被杀时 resume 标记仍在，下一轮从头合并（已落正文复用本地，不丢数据）。
   * 只接受「已成功落盘正文」的条目（bodyFailed 标出未完成者）；saveState 对无 staging 的新行本就会跳过，
   * 这里显式挡掉已有行被提前改写成远端 contentHash 的风险。
   */
  private async persistProgressiveApply(state: DeviceState, plan: SyncPlan, apply: ApplyResult, pointer: S3v3Pointer): Promise<boolean> {
    if (!this.progressiveApply) return false;
    try {
      const appliedKeys = new Set(apply.entries.filter((e) => e.status === "applied").map((e) => e.space + ":" + e.id));
      const bodyFailed = new Set<string>();
      let total = 0;
      for (const r of plan.reads) {
        if (r.kind !== "body") continue;
        total += 1;
        const key = r.space + ":" + r.id;
        if (!appliedKeys.has(key)) bodyFailed.add(key);
      }
      // 没有正文下载的轮次（纯增量/纯上传）不做额外落库：渐进展示只服务「拉」。
      if (total === 0) return false;
      // Quick-note import is atomic with its images (importRemoteQuickNote verifies every image).
      // A progressive body-only pass cannot materialize such a note before applyAssets has fetched
      // the new-version declaration and files; let the normal post-assets save handle this round.
      const quickNeedsAssets = new Set(plan.reads
        .filter((r): r is Extract<ReadOp, { kind: "declaration" }> => r.kind === "declaration" && r.space === "quickNotes")
        .map((r) => r.id));
      if (plan.reads.some((r) => r.kind === "body" && r.space === "quickNotes" && quickNeedsAssets.has(r.id))) return false;
      // 重要（261215）：正文批已落库、附件尚未下载 —— partial 状态绝不能把远端 assetsHash 写进索引，
      // 否则本机会被当成「声明已持有」，续拉时连声明都不读，缺失附件永远补不回来。
      const assets: ApplyAssetsResult = {
        uploaded: { files: 0, bytes: 0 }, downloaded: { files: 0, bytes: 0 },
        assetsHashes: [], warnings: [], errors: [], failedDownloads: [], failedUploads: [],
      };
      const stub: RoundResult = {
        plan, apply, assets,
        publish: null,
        commit: { status: "skipped", reason: "no-publish-plan" },
        deleted: 0,
        remainingPending: state.pending,
        intents: { intents: state.intents, restorePending: state.restorePending ?? [] },
        nextPointer: pointer,
        warnings: [],
      };
      const merged = mergeRoundIntoState(state, stub, { bodyFailed });
      // 对「本轮 apply-remote 的条目」移除 assetsHash（含 prev 遗留的旧 hash，防止 fallback 把旧声明留下）：
      // 续拉时本地索引缺声明 ⇒ plan 触发 apply-remote ⇒ 读声明并补下缺失附件。
      const touched = new Set(plan.writes.filter((w) => w.kind === "apply-remote").map((w) => w.space + ":" + w.id));
      const stripAssets = <T extends { id: string; assetsHash?: string }>(list: T[], space: string): T[] =>
        list.map((entry) => {
          if (!touched.has(space + ":" + entry.id)) return entry;
          const copy = { ...entry };
          delete copy.assetsHash;
          return copy;
        });
      const partial: DeviceState = {
        ...merged,
        lake: { ...merged.lake, notes: stripAssets(merged.lake.notes, "lake") },
        quickNotes: { ...merged.quickNotes, items: stripAssets(merged.quickNotes.items, "quickNotes") },
      };
      await this.device.saveState(partial, state);
      this.emitProgress({ phase: "apply", done: appliedKeys.size, total });
      return true;
    } catch (error) {
      // 渐进落库只是展示优化；失败不得把整轮同步打红（最终 saveState 仍会整轮落库）。
      console.warn("[sync][progressive] 渐进落库失败（不阻断同步）", error);
      return false;
    }
  }

  /** 记录一条结构化警告（同时保留一行式消息给日志/旧调用方）。 */
  private warn(message: string, extra: Omit<SyncWarning, "message"> = { kind: "remote_incomplete" }): void {
    this.warnings.push(message);
    this.warningDetails.push({ ...extra, message });
  }

  /** 正常同步（先拉后推 + 发布锁 + 待删门禁）。 */
  async sync(opts: S3v3SyncOptions = {}): Promise<S3v3SyncReport> {
    this.phaseStart = Date.now();
    this.progressiveApply = opts.progressiveApply === true;
    resetRemoteOpStats(this.remoteOps);
    const lockBusyAtStart = this.publishLockBusyRetries;
    this.roundRetries = { publish: 0, lockBusy: 0, cloudRace: 0 };
    let lastErr: unknown = null;
    let raceRetries = 0;
    try {
      for (let attempt = 0; attempt < MAX_PUBLISH_RETRIES; attempt++) {
        this.warnings = [];
        this.warningDetails = [];
        this.supersededNotes.length = 0;
        try {
          const result = await this.syncOnce(opts);
          // 成功收口：渐进落库的 partial-pull 标记不再需要（下次按正常基线合并）。
          if (this.device.clearPartialPull) await this.device.clearPartialPull().catch(() => undefined);
          this.phase("total");
          // 结构化摘要：请求/重试含本轮外层重试累计（本轮内成功前的所有尝试都算这一轮的实际网络成本）。
          result.requests = roundRequestCounts(this.remoteOps);
          result.retries = { ...this.roundRetries, lockBusy: this.publishLockBusyRetries - lockBusyAtStart };
          return result;
        } catch (e) {
          if (e instanceof PublishRetry) {
            lastErr = e;
            this.roundRetries.publish += 1;
            // 并发发布冲突：指数退避 + 抖动，避免 6 端同步碰撞后一起重试
            await sleep(120 + Math.floor(Math.random() * (attempt + 1) * 220));
            continue;
          }
          // 首轮并发现身（pointer 还没写、对象已在 Cloud）⇒ 等一拍重试；有基线时的 pointer 缺失是真损坏，照抛。
          if (e instanceof S3v3SyncError && e.code === "pointer-corrupt" && raceRetries < MAX_CLOUD_RACE_RETRIES) {
            const baseline = await this.device.loadBaseline(opts.targetKey).catch(() => null);
            if (!baseline) {
              raceRetries++;
              this.roundRetries.cloudRace += 1;
              await sleep(150 + Math.floor(Math.random() * 250));
              continue;
            }
          }
          throw e;
        } finally {
          // SD-02：本轮结束（成功/异常/发布重试都算）立刻释放正文缓存，绝不带到下一轮。
          this.clearBodyCache();
        }
      }
      throw new S3v3SyncError("publish-conflict", "发布冲突重试超限: " + String(lastErr));
    } finally {
      this.roundRetries.lockBusy = this.publishLockBusyRetries - lockBusyAtStart;
    }
  }

  /** 最近一轮的请求与重试统计（失败轮也可用；只含分类计数，不含 key/内容/凭据）。 */
  lastRoundStats(): { requests: S3v3RoundRequests; retries: S3v3RoundRetries } {
    return { requests: roundRequestCounts(this.remoteOps), retries: { ...this.roundRetries } };
  }

  /**
   * 单条小记推送（「保存并同步」）——**薄委托**：实现在 `src/core/s3v3/quickPush/pipeline.ts`。
   *
   * 只有一份实现：引擎、桌面适配层、移动适配层都走 `runQuickPush`；
   * 整轮方法（sync/pull/apply/publish/GC）不感知这条快路径。语义与返回形状见 docs/SYNC-PROTOCOL.md §12.3。
   */
  async pushQuickNote(id: string): Promise<QuickPushResult> {
    this.warnings = [];
    this.warningDetails = [];
    this.supersededNotes.length = 0;
    return await runQuickPush({
      remote: this.remote,
      device: this.device,
      deviceId: this.deviceId,
      now: this.now,
      lockWaitMs: this.lockWaitMs,
      transferConcurrency: this.transferConcurrency,
      tombstoneRetentionDays: this.syncSafetyWindowDays,
      onPhase: (phase, ms) => { try { this.onPhase?.(phase, ms); } catch { /* 日志回调自行负责 */ } },
    }, id);
  }

  private async readPointer(): Promise<S3v3Pointer | null> {
    const bytes = await this.remote.get(S3V3_POINTER_KEY);
    if (!bytes) return null;
    let raw: unknown;
    try { raw = JSON.parse(new TextDecoder().decode(bytes)); } catch { throw new S3v3SyncError("pointer-corrupt", "pointer 不是合法 JSON"); }
    const parsed = validatePointer(raw);
    if (!parsed.ok) throw new S3v3SyncError("pointer-corrupt", parsed.reason);
    return parsed.pointer;
  }

  private async readIndex(space: "lake" | "quickNotes", commit: string): Promise<LakeIndex | QuickNotesIndex> {
    const bytes = await this.remote.get(indexKey(space, commit));
    if (!bytes) throw new S3v3SyncError("index-missing", "索引对象缺失: " + commit);
    const parsed = space === "lake" ? parseLakeIndexBytes(bytes) : parseQuickNotesIndexBytes(bytes);
    if (parsed.commit !== commit) throw new S3v3SyncError("index-hash-mismatch", "索引 hash 与 pointer 不符: " + commit);
    return parsed.index;
  }

  private async getDeclaration(space: "lake" | "quickNotes", id: string, declHash: string, objectVersion?: string): Promise<AssetDeclaration | null> {
    const cacheKey = declarationKey(space, id, declHash, objectVersion);
    const cached = DECL_CACHE.get(cacheKey);
    if (cached) {
      // LRU：命中刷新到队尾，避免热点声明被新条目挤掉。
      DECL_CACHE.delete(cacheKey);
      DECL_CACHE.set(cacheKey, cached);
      return cached;
    }
    const bytes = await this.remote.get(cacheKey);
    if (!bytes) return null;
    const decl = validateAssetDeclaration(JSON.parse(new TextDecoder().decode(bytes)));
    if (declarationHashOf(decl) !== declHash) throw new S3v3SyncError("declaration-hash-mismatch", "声明 hash 不符: " + id);
    if (DECL_CACHE.size >= DECL_CACHE_LIMIT) DECL_CACHE.delete(DECL_CACHE.keys().next().value as string);
    DECL_CACHE.set(cacheKey, decl);
    return decl;
  }

  /** SD-02：正文缓存的诊断口径（条目/字节 + 引擎生命周期内峰值），供测试与日志使用。 */
  bodyCacheStats(): { entries: number; bytes: number; peakEntries: number; peakBytes: number } {
    return { entries: this.bodyCache.size, bytes: this.bodyCacheBytes, peakEntries: this.bodyCachePeakEntries, peakBytes: this.bodyCachePeakBytes };
  }

  /** 整批/整轮释放：pullAll 每批落库后、sync 每轮 finally 都走这里。 */
  private clearBodyCache(): void {
    this.bodyCache.clear();
    this.bodyCacheBytes = 0;
  }

  private async syncOnce(opts: S3v3SyncOptions): Promise<S3v3SyncReport> {
    const target = opts.targetKey;
    this.targetKey = target;
    const proposal = opts.trashRetentionProposal ?? (target ? await this.device.loadTrashRetentionProposal?.(target) : undefined);
    const out = await this.syncOnceInner({
      ...opts,
      trashRetentionProposal: proposal,
      expireMirroredTrash: opts.expireMirroredTrash ?? !!(target && this.device.observeTrashRetention),
    });
    if (out.generation !== null) {
      const baseline = await this.stampTargetKey();
      // 待重试的占位基线不是已对齐的云端结果：不把它喂给回收站保留策略观察。
      if (target && baseline && baseline.pendingPullAll !== true && out.generation === baseline.generation) {
        await this.device.observeTrashRetention?.(target, baseline.lake.trashRetention, proposal);
      }
    }
    return out;
  }

  /** Bind the baseline to the cloud target without rewriting it on an unchanged round. */
  private async stampTargetKey(): Promise<DeviceBaseline | null> {
    if (!this.targetKey) return null;
    const baseline = await this.device.loadBaseline(this.targetKey);
    if (!baseline || baseline.targetKey === this.targetKey) return baseline;
    const stamped = { ...baseline, targetKey: this.targetKey };
    await this.device.saveBaseline(stamped);
    return stamped;
  }

  private async syncOnceInner(opts: S3v3SyncOptions): Promise<S3v3SyncReport> {
    this.syncSafetyWindowDays = opts.syncSafetyWindowDays ?? SYNC_SAFETY_WINDOW_DAYS;
    const report: S3v3SyncReport = { downloadedNotes: 0, uploadedNotes: 0, deletedObjects: 0, published: false, generation: null, warnings: this.warnings, warningDetails: this.warningDetails, supersededNotes: this.supersededNotes };
    const state = (await this.device.loadState()) ?? emptyState();
    // 待补资产账本（261027）：与 state 同一引用；适配器持久化，失败记账、成功销账。
    state.pendingAssets ??= [];
    // 同步安全窗口：统一淘汰同步墓碑（Lake deleted_notes / 小记 quick_note_deleted）。
    // 只在已有成功同步时间时判龄（从未成功过时不能把未上传的本地删除墓碑裁掉）。
    const safetyWindowDays = opts.syncSafetyWindowDays ?? SYNC_SAFETY_WINDOW_DAYS;
    const lastSuccessMs = opts.lastSuccessfulSyncAt ? Date.parse(opts.lastSuccessfulSyncAt) : Number.NaN;
    const tombstoneCutoffIso = Number.isFinite(lastSuccessMs)
      ? new Date(Date.now() - safetyWindowDays * 86_400_000).toISOString() : undefined;
    if (tombstoneCutoffIso) {
      try { await this.device.pruneExpiredTombstones?.(tombstoneCutoffIso); } catch { /* 淘汰失败不影响本轮 */ }
      state.intents = state.intents.filter((intent) => !(intent.purgedAt && intent.purgedAt < tombstoneCutoffIso));
    }
    const rawBaseline = await this.device.loadBaseline(opts.targetKey);
    const pointer = await this.readPointer();
    // 上一次全量拉取有正文读取失败（pendingPullAll 占位基线）：先重跑「只拉不打」的全量拉取，
    // 不进入普通三方合并/首次相遇闸门，也不消费这份不完整的基线。
    if (pointer && rawBaseline?.pendingPullAll === true) {
      return await this.syncPullAllRound(pointer, state, report, opts);
    }
    // 261123（便携包零基线迁移，docs/PORTABLE-TRANSFER.md §3.1）：bootstrap 基线 = 导出时刻内容快照当
    // 三方合并底稿、谱系未定。有 pointer ⇒ **血缘对齐**后走正常合并轮（谱系检查免做：从未同步过的设备
    // 没有谱系可校验，与新设备首连既有口径一致）；无 pointer ⇒ 与「无基线」同路径（空桶首传/竞态）。
    // 绝不落进 syncPullAllRound（拉全会把迁移数据当「云端已删」收敛：小记物删/文档假删除）。
    const bootstrap = isBootstrapBaseline(rawBaseline);
    const lineageOf = (p: S3v3Pointer) => ({ epoch: p.epoch, generation: p.generation, lakeCommit: p.lake.commit, quickNotesCommit: p.quickNotes.commit });
    // =====「云端首次相遇」闸门（SYNC-PROTOCOL §21，261123 用户裁决）=====
    // 没有共同历史（无基线 / 仅 bootstrap 底稿 / 基线属于别的云端目标）且云端与本地都非空时，
    // 「云端缺席」分不清「被删了」还是「没传上去」⇒ 不猜：要求用户先选合并方式（弹窗五选一）。
    // 选定任一选项该轮即建立共同基线（此后永不再问）；换桶/换前缀（targetKey 变）= 新的首次相遇。
    // 261124：目标身份比较**忽略 region**（sameSyncTargetKey）——region 只是签名作用域，不改变数据身份；
  // 两端 region 填得不一致（移动表单默认 cn-north-1 vs 桌面历史 cn-east-1）不得再误触发首次相遇。
  const staleTarget = !!(rawBaseline && rawBaseline.targetKey && opts.targetKey && !sameSyncTargetKey(rawBaseline.targetKey, opts.targetKey));
    const noRelationship = !rawBaseline || bootstrap || staleTarget;
    const localNonEmpty = state.lake.notes.length > 0 || state.quickNotes.items.length > 0 || state.folders.length > 0;
    // 261217 安全窗口：超过 N 天没有成功同步 ⇒ 旧基线不再可信，按新端 cloud-wins 处理；
    // 旧 baseline 仍只读用于区分「旧 baseline 认识的已删副本」和「旧 baseline 没记录的新建未上传」
    // （staleRebase=true）；这不是普通三方合并。
    const staleRebaseThisRound = !noRelationship && !!pointer && !!rawBaseline && !bootstrap
      && Number.isFinite(lastSuccessMs) && Date.now() - lastSuccessMs > safetyWindowDays * 86_400_000;
    const encounter = noRelationship ? opts.firstEncounter?.mode : staleRebaseThisRound ? "cloud-wins" : undefined;
    // 门控（261123）：mode 只对首次相遇轮生效——非首相遇轮把 firstEncounter 从下传 opts 剥掉，
    // 否则用户后续每次编辑都会被覆盖映射吃掉（idlePublish 实测：A 的 v2 编辑被 cloud-wins 映射成远端胜）。
    const roundOpts: S3v3SyncOptions = noRelationship ? opts : { ...opts, firstEncounter: undefined };
    if (staleRebaseThisRound) {
      roundOpts.firstEncounter = { mode: "cloud-wins" };
      roundOpts.staleRebase = true;
    } else if (noRelationship && encounter === "cloud-wins" && rawBaseline && bootstrap && !staleTarget) {
      // bootstrap 底稿是导出时刻的快照：与 staleRebase 同一分类口径，别把导入后新建的项当仅本地。
      roundOpts.staleRebase = true;
    }
    if (staleRebaseThisRound) {
      // 以云端为准：旧端的删除/恢复意图与待删队列本轮全部让位，不能先带旧意图覆盖云端。
      // 只读旧 baseline 做分类；旧墓碑（即便不足 180 天）也一并清掉，避免 loadState 下一轮又把旧 intent 带回来。
      try { await this.device.pruneExpiredTombstones?.("9999-12-31T23:59:59.999Z"); } catch { /* 清理失败不影响本轮 cloud-wins */ }
      state.intents = [];
      state.restorePending = [];
      state.quickPurges = [];
      state.quickPurgeTimes = {};
      state.quickDeletes = [];
      state.pendingTagDeletes = [];
      state.pending = [];
    }
    if (encounter === "cloud-wins") {
      // 首次相遇 cloud-wins 与 staleRebase 同口径：本地删除簿记不能留到下一轮变成 local-purge。
      state.quickPurges = [];
      state.quickPurgeTimes = {};
      state.quickDeletes = [];
      state.pendingTagDeletes = [];
    }
    if (noRelationship && pointer && localNonEmpty && !encounter) {
      // 261215：中断的渐进首拉已落下部分远端文档（无基线）⇒ 继续 pullAll，别把续拉误判成新的首次相遇。
      const partialPull = (await this.device.readPartialPull?.(opts.targetKey)) ?? false;
      if (!partialPull) {
        const [remoteLake, remoteQuick] = await Promise.all([
          this.readIndex("lake", pointer.lake.commit) as Promise<LakeIndex>,
          this.readIndex("quickNotes", pointer.quickNotes.commit) as Promise<QuickNotesIndex>,
        ]);
        // 自动创建的欢迎文档/小记都不算「有内容」（261215 用户口径：本地空不含自动创建的小记）。
        const localActive = new Set(state.lake.notes.filter((n) => !n.trashedAt && n.id !== WELCOME_NOTE_ID).map((n) => n.id));
        const cloudActive = remoteLake.notes.filter((n) => !n.trashedAt && n.id !== WELCOME_NOTE_ID);
        const localDeletedQuick = new Set([...(state.quickDeletes ?? []), ...(state.quickPurges ?? [])]);
        const localQuickNotes = state.quickNotes.items.filter((q) => q.id !== WELCOME_QUICK_NOTE_ID && !localDeletedQuick.has(q.id)).length;
        const cloudQuickNotes = remoteQuick.items.filter((q) => q.id !== WELCOME_QUICK_NOTE_ID && !q.trashedAt).length;
        // 261224：本地独有空笔记本也是用户数据（否则落入 pullAll 会把它们当「云端已删」弄丢）；种子笔记本同欢迎文档不算。
        const localFolders = state.folders.filter((f) => !f.trashedAt && f.id !== "notebook-personal").length;
        const cloudFolders = remoteLake.folders.filter((f) => !f.trashedAt && f.id !== "notebook-personal").length;
        const facts = {
          localNotes: localActive.size,
          cloudNotes: cloudActive.length,
          overlapNotes: cloudActive.filter((n) => localActive.has(n.id)).length,
          ...(opts.targetKey ? { targetKey: opts.targetKey } : {}),
          ...(localQuickNotes > 0 ? { localQuickNotes } : {}),
          ...(cloudQuickNotes > 0 ? { cloudQuickNotes } : {}),
          ...(localFolders > 0 ? { localFolders } : {}),
          ...(cloudFolders > 0 ? { cloudFolders } : {}),
        };
        // 261215 用户确认：两边都没有用户内容（只剩自动创建的欢迎文档/小记等种子）⇒ 不弹合并方式。
        const localHasContent = facts.localNotes > 0 || localQuickNotes > 0 || localFolders > 0;
        const cloudHasContent = facts.cloudNotes > 0 || cloudQuickNotes > 0 || cloudFolders > 0;
        if (localHasContent || cloudHasContent) throw new S3v3SyncError("first-encounter-decision-required", JSON.stringify(facts));
      }
    }
    // v4 四相内核是唯一实现（旧 v3 增量/首拉/重拉路径已删除）。四条分支覆盖全部入口。
    if (pointer && rawBaseline && !noRelationship) {
      const baseline = bootstrap ? rebaseBootstrapBaseline(rawBaseline, lineageOf(pointer)) : rawBaseline;
      if (!bootstrap) {
        // 云端状态分类（原判据不变）：epoch 不一致 / 代际回滚 / 同代不同 commit（分叉）都必须显式失败，
        // 不能带着错基线继续跑（会把两端都"修"成同一份错误数据）。
        if (pointer.epoch !== baseline.epoch) throw new S3v3SyncError("epoch-mismatch", "云端是另一套数据（epoch 不一致）");
        if (pointer.generation < baseline.generation) throw new S3v3SyncError("generation-rollback", "云端回滚到旧备份");
        if (pointer.generation === baseline.generation && (pointer.lake.commit !== baseline.lakeCommit || pointer.quickNotes.commit !== baseline.quickNotesCommit)) {
          throw new S3v3SyncError("fork", "同 generation 不同 commit：分叉/迟到覆盖");
        }
      }
      return await this.syncOnceRound(state, baseline, pointer, report, roundOpts);
    }
    if (!rawBaseline || bootstrap || staleTarget) {
      if (pointer) {
        // 本地为空 ⇒ 保留既有「全量重拉」路径（含资产 getToFile 原生下载，PORTABLE-TRANSFER §3.1）；
        // encounter 合并轮只对「本地非空」的首次相遇生效（261123 nativeUpload 实测被误路由）。
        if (encounter && localNonEmpty) {
          // 首次相遇选定合并方式：以「合并底稿」走四相合并轮（旧目标基线换目标后作废，用空底稿；
          // bootstrap 底稿（便携包）保留——它就是为「首次相遇判真删」准备的三方 base）。
          const draft = rawBaseline && bootstrap && !staleTarget ? rawBaseline : buildBootstrapBaseline({ notes: [], folders: [], quickItems: [] });
          return await this.syncOnceRound(state, rebaseBootstrapBaseline(draft, lineageOf(pointer)), pointer, report, roundOpts);
        }
        return await this.syncPullAllRound(pointer, state, report, roundOpts);
      }
      // 首轮并发现身竞态（两个新设备同时首传）：pointer 还没写、对象已在云上 ⇒ 短暂重试再判。
      // 只做**一次**前缀列举判空（旧实现 objects/ + meta/index/ 各列一次 = 空桶也 2~4 次 RTT）。
      for (let i = 0; i < 3; i++) {
        if ((await this.remote.list("")).length === 0) break;
        await sleep(150 + Math.floor(Math.random() * 250));
        const again = await this.readPointer();
        if (again) {
          // bootstrap 竞态同样不落 pullAll：血缘对齐走合并轮。
          if (rawBaseline && bootstrap && !staleTarget) return await this.syncOnceRound(state, rebaseBootstrapBaseline(rawBaseline, lineageOf(again)), again, report, roundOpts);
          if (encounter && localNonEmpty) return await this.syncOnceRound(state, rebaseBootstrapBaseline(buildBootstrapBaseline({ notes: [], folders: [], quickItems: [] }), lineageOf(again)), again, report, roundOpts);
          return await this.syncPullAllRound(again, state, report, roundOpts);
        }
      }
      if ((await this.remote.list("")).length > 0) throw new S3v3SyncError("pointer-corrupt", "pointer 缺失但云端已有对象");
      return await this.syncFirstRound(state, report, roundOpts);
    }
    // 有基线却没有 pointer：被清空或换桶 ⇒ 必须显式失败（走「从云端恢复」）。
    throw new S3v3SyncError("pointer-corrupt", "本机有基线但云端 pointer 缺失（被清空或换桶），请走「从云端恢复」");
  }

  /** 新设备/全量重拉：只拉不推，建立基线。 */
  /**
   * v4 四相内核的一轮（E2-3）：外层只负责读 pointer/索引、写 state/基线、上报；
   * 「决策 + IO」整段交给 runSyncRound（plan → apply → assets → publishIndex → commit → 清理 → 意图）。
   * 首拉/无基线/无 pointer 不在本路径（会抛错，由调用方回退既有路径）。
   * 契约引注：docs/SYNC-PROTOCOL.md §8（主流程）/ §9（合并决策）/ §17（失败语义）。
   */
  private async syncOnceRound(state: DeviceState, baseline: DeviceBaseline | null, pointer: S3v3Pointer | null, report: S3v3SyncReport, opts: S3v3SyncOptions): Promise<S3v3SyncReport> {
    if (!pointer) throw new S3v3SyncError("pointer-corrupt", "四相内核需要云端 pointer（首拉/空桶请走既有路径）");
    const safetyWindowDays = opts.syncSafetyWindowDays ?? SYNC_SAFETY_WINDOW_DAYS;
    let forcePublish = false;
    // 本轮因超窗被裁掉的墓碑 id：远端索引里还留着它们（还没来得及发布）——回填时必须跳过，否则永远裁不掉。
    const prunedThisRound = new Set<string>();
    // 小记墓碑保留窗口（事件驱动：只有存在墓碑时才裁剪）：判不出年龄的保守保留。
    if ((state.quickPurges ?? []).length > 0) {
      const pruned = pruneQuickPurgedIds(state.quickPurges ?? [], state.quickPurgeTimes, this.now(), safetyWindowDays);
      if (pruned.length !== (state.quickPurges ?? []).length) {
        const keep = new Set(pruned);
        for (const id of state.quickPurges ?? []) if (!pruned.includes(id)) prunedThisRound.add(id);
        state.quickPurges = pruned;
        forcePublish = true;
        if (state.quickPurgeTimes) for (const id of Object.keys(state.quickPurgeTimes)) if (!keep.has(id)) delete state.quickPurgeTimes[id];
      }
    }
    if (!baseline) throw new S3v3SyncError("no-baseline", "四相内核需要设备基线（首拉/换机请走既有路径）");
    // Retry only the declaration and object version still reachable in the current index.
    const pendingAssets = state.pendingAssets ?? [];
    if (pendingAssets.length > 0) {
      const keep: typeof pendingAssets = [];
      const indexBySpace = new Map<AssetSpace, Map<string, { objectVersion?: string; assetsHash?: string }>>();
      for (const space of new Set(pendingAssets.map((item) => item.space))) {
        const commit = pointer[space].commit;
        const current = space === "lake"
          ? (commit === baseline.lakeCommit && !baseline.bootstrap ? baseline.lake : await this.readIndex("lake", commit) as LakeIndex).notes
          : (commit === baseline.quickNotesCommit && !baseline.bootstrap ? baseline.quickNotes : await this.readIndex("quickNotes", commit) as QuickNotesIndex).items;
        indexBySpace.set(space, new Map(current.map((entry) => [entry.id, entry])));
      }
      for (const entry of pendingAssets) {
        const current = indexBySpace.get(entry.space)?.get(entry.id);
        if (!current?.assetsHash || current.objectVersion !== entry.objectVersion || (entry.declHash && entry.declHash !== current.assetsHash)) continue;
        try {
          const bytes = await this.remote.get(entryAssetKey(entry.space, entry.id, entry.filename, entry.objectVersion));
          if (bytes && sha256Hex(bytes) === entry.hash) {
            if (entry.space === "lake") await this.device.writeAsset(entry.id, entry.filename, bytes);
            else await this.device.writeQuickAsset(entry.id, entry.filename, bytes);
            continue;
          }
        } catch { /* Retried on the next round. */ }
        if (entry.attempts + 1 < 3) keep.push({ ...entry, attempts: entry.attempts + 1 });
      }
      state.pendingAssets = keep;
    }

    // 缺正文自愈（先于决策）：**事件驱动**。队列只在真的观察到缺失时才有内容（打开文档/资源页体检/读失败），
    // 正常增量同步这里是空数组 ⇒ 零扫描、零额外 IO。命中项按云端同 contentHash 拉回并 sha256 校验。
    const missingIds = [...(state.bodyRecoveryPending ?? [])];
    if (missingIds.length > 0) state.bodyRecoveryPending = [];
    if (missingIds.length > 0) {
      const remoteLakeNow = (await this.readIndex("lake", pointer.lake.commit)) as LakeIndex;
      const keepPending: string[] = [];
      for (const id of missingIds) {
        const entry = remoteLakeNow.notes.find((n) => n.id === id);
        if (!entry) { keepPending.push(id); this.warn("缺正文且云端索引已无该条目: " + id, { kind: "local_body_missing", noteId: id }); continue; }
        let healed = false;
        try {
          const bytes = await this.remote.get(lakeBodyKey(id, entry.contentHash, entry.objectVersion));
          if (!bytes || sha256Hex(bytes) !== entry.contentHash) { healed = false; }
          else { await this.device.writeBody(id, bytes); healed = true; this.warn("本地缺正文，已从云端拉回: " + id, { kind: "local_body_restored", noteId: id, title: entry.title }); }
        } catch { /* 自愈失败：保持现状，下一轮再试 */ }
        // 云端也没有 / 校验不过 ⇒ 明确报缺正文（UI 可见），并留在队列里下轮再试（不上传空正文）。
        if (!healed) {
          this.warn("缺正文且云端无可用副本: " + id, { kind: "local_body_missing", noteId: id, ...(entry.title ? { title: entry.title } : {}) });
          keepPending.push(id);
        }
      }
      if (keepPending.length > 0) state.bodyRecoveryPending = keepPending;
    }
    this.phase("round-plan");
    // 并发发布重试（与既有路径 PublishRetry 等价）：内核自己返回 retry，这里做退避重试，
    // 否则 12 端同时发布会把「pointer 被抢先」当成失败。
    let lastRound: Awaited<ReturnType<typeof runSyncRound>> | null = null;
    let lastRemoteLake: LakeIndex | null = null;
    let lastRemoteQuick: QuickNotesIndex | null = null;
    // 锁忙预算：只在真的遇到锁忙/发布冲突时消耗；零变更/正常增量轮一分钱不花。
    const pendingLakeIntents = state.intents;
    const knownRestores = new Map<string, LakeIndex["notes"][number] | LakeIndex["folders"][number]>();
    if (pendingLakeIntents.length > 0) {
      for (const entry of [...baseline.lake.notes, ...baseline.lake.folders]) knownRestores.set(entry.id, entry);
    }
    // 本地已活跃的 id 不再需要一个旧的 purge 意图：远端显式恢复（或上一次同步已应用恢复）后
    // deleted_notes 行还在 ⇒ loadState 每轮都把它重新当 purge 意图；它既让 hasPendingUploads
    // 永久误报「待上传」，也被 plan 的 purgeIntents 带着空转。退役它（与恢复同一判据，幂等）。
    const liveLocalIds = new Set(
      [...state.lake.notes, ...state.lake.folders].filter((entry) => !entry.trashedAt).map((entry) => entry.id),
    );
    const lockBusyDeadline = Date.now() + PUBLISH_LOCK_BUSY_BUDGET_MS;
    for (let attempt = 0; attempt < 3; attempt++) {
      const currentPointer = attempt === 0 ? pointer : await this.readPointer();
      if (!currentPointer) break;
      // 零变更快路径（与旧路径同等下行预算）：pointer 与基线完全一致 ⇒ 远端没变，直接用基线世界，**不读索引**。
      // bootstrap 底稿例外（261123）：底稿 commit 是对齐来的借用谱系，**不代表内容等于远端**——必须真读索引。
      const sameAsBaseline = baseline.bootstrap !== true && currentPointer.lake.commit === baseline.lakeCommit && currentPointer.quickNotes.commit === baseline.quickNotesCommit;
      const remoteLake = (sameAsBaseline ? baseline.lake : await this.readIndex("lake", currentPointer.lake.commit)) as LakeIndex;
      const remoteQuick = (sameAsBaseline ? baseline.quickNotes : await this.readIndex("quickNotes", currentPointer.quickNotes.commit)) as QuickNotesIndex;
      // Recheck the current index on every retry. An ordinary edit never supersedes a purge.
      if (pendingLakeIntents.length > 0) {
        const remoteRestores = new Set([...remoteLake.notes, ...remoteLake.folders]
          .filter((entry) => hasExplicitRestoreSince(entry, knownRestores.get(entry.id)))
          .map((entry) => entry.id));
        const supersededPurges = pendingLakeIntents
          .filter((intent) => remoteRestores.has(intent.noteId) || liveLocalIds.has(intent.noteId))
          .map((intent) => intent.noteId);
        state.intents = pendingLakeIntents.filter((intent) => !remoteRestores.has(intent.noteId) && !liveLocalIds.has(intent.noteId));
        if (supersededPurges.length > 0) {
          try { await this.device.retireRestoredTombstones?.(supersededPurges); }
          catch (error) { this.warn("退役已恢复的 purge 墓碑失败: " + (error instanceof Error ? error.message : String(error)), { kind: "remote_incomplete" }); }
        }
      }
      // 他端墓碑（不可恢复删除）：本端不留副本（小记不备份语义），只记 purged 墓碑继续传播。
      if ((remoteQuick.purged ?? []).length > 0) {
        const have = new Set(state.quickPurges ?? []);
        const times = { ...(state.quickPurgeTimes ?? {}) };
        let changed = false;
        for (const id of remoteQuick.purged ?? []) {
          if (prunedThisRound.has(id)) continue; // 本轮刚裁掉：不要从远端旧索引回填
          if (!have.has(id)) { have.add(id); changed = true; }
          if (!times[id]) { times[id] = this.iso(); changed = true; }
        }
        if (changed) { state.quickPurges = [...have]; state.quickPurgeTimes = times; forcePublish = true; }
      }
      if ((state.quickPurges ?? []).length > 0) {
        const known = new Map(baseline.quickNotes.items.map((item) => [item.id, item]));
        const restored = new Set(remoteQuick.items
          .filter((item) => hasExplicitRestoreSince(item, known.get(item.id)))
          .map((item) => item.id));
        const previous = state.quickPurges ?? [];
        state.quickPurges = previous.filter((id) => !restored.has(id));
        if (state.quickPurges.length !== previous.length) {
          if (state.quickPurgeTimes) for (const id of restored) delete state.quickPurgeTimes[id];
          state.quickDeletes = (state.quickDeletes ?? []).filter((id) => !restored.has(id));
        }
      }
      lastRemoteLake = remoteLake;
      lastRemoteQuick = remoteQuick;
      lastRound = await this.runRoundOnce(state, baseline, currentPointer, remoteLake, remoteQuick, opts, forcePublish);
      if (lastRound.commit.status === "retry" && lastRound.commit.reason === "lock-busy") this.publishLockBusyRetries += 1;
      if (lastRound.commit.status !== "retry") break;
      // 并发发布：commitPlan 已在 publishLockWaitMs 内退避等锁（只有锁被别人持有时才等）。
      // 外层再给一次有界退避（合计不超过 lockBusyDeadline），真等不到才把 lock-busy 抛给 UI。
      const budgetLeft = lockBusyDeadline - Date.now();
      if (lastRound.commit.reason === "lock-busy" && budgetLeft < 600) break;
      await sleep(lastRound.commit.reason === "lock-busy"
        ? 300 + Math.floor(Math.random() * 500)
        : 120 + Math.floor(Math.random() * (attempt + 1) * 220));
    }
    if (!lastRound) throw new S3v3SyncError("pointer-corrupt", "四相内核重试期间 pointer 丢失");
    // 三次退避仍拿不到锁 ⇒ 明确报 lock-busy（与旧路径同文案；并发同步不应变成静默无结果）。
    if (lastRound.commit.status === "retry") {
      if (lastRound.commit.reason === "lock-busy") throw new S3v3SyncError("lock-busy", "另一台设备正在发布同步，请稍后重试");
      // 其它并发冲突（pointer 被抢先/读回被覆盖）走外层 PublishRetry 重试环（与旧路径同语义）。
      throw new PublishRetry();
    }
    const round = lastRound;
    // 上传失败（PUT 抛错）⇒ 结构化警告 + 保持 local 下轮重试（已由 applyPlan 记入 failedUploads 并回退索引）。
    // 注意：绝不在这里「从云端拉回正文」——那是「本地缺正文」的语义，用错会把用户的本地编辑覆盖掉。
    for (const e of round.apply.errors) {
      if (e.op !== "upload") continue;
      const id = e.detail?.split(":")[1];
      this.warn("上传失败，保持 local 下轮重试: " + (id ?? "") + " " + (e.error instanceof Error ? e.error.message : String(e.error)), { kind: "remote_incomplete", ...(id ? { noteId: id } : {}) });
    }
    // 资产下载失败落账（下一轮开头事件驱动重试；正常轮不产生任何账本）。
    if (round.assets.failedDownloads.length > 0) {
      const ledger = state.pendingAssets ?? (state.pendingAssets = []);
      for (const f of round.assets.failedDownloads) {
        const found = ledger.find((e) => e.space === f.space && e.id === f.id && e.filename === f.filename && e.objectVersion === f.objectVersion && e.declHash === f.declHash);
        if (found) found.attempts += 1;
        else ledger.push({ ...f, attempts: 1 });
      }
    }
    this.phase("round-apply");
    // 与既有路径一致：即使本轮没发布，也要把「当前云端代际」报给上层（否则日志/状态栏显示 gen=null）。
    report.generation = round.nextPointer.generation;
    const failedBodyReads = round.apply.entries.filter((e) => e.status !== "applied");
    const bodyFailed = new Set(failedBodyReads.map((e) => e.space + ":" + e.id));
    // 正文下载失败（含 GET 抛错/写入失败，applyPlan 记 status="failed"）不得推进基线：
    // 基线仍是上一份已落地索引 ⇒ 下一轮继续按「远端改了、本地没改」重新下载并收敛；
    // 若本轮硬推进基线，本地旧 hash 会被误判为本轮新编辑，反向覆盖云端（数据回滚）。
    // 这里也不再把它塞进 bodyRecoveryPending：heal 会无条件用远端字节覆盖本地，用户若在失败后
    // 编辑过正文会被覆盖；保留旧基线重试是更安全、且两端（按文件算 hash / 按行存 hash）一致的路径。
    const holdBaseline = failedBodyReads.length > 0;
    const merged = mergeRoundIntoState(state, round, { bodyFailed });
    // 标记结算要用**本轮发布后的**远端视图：恢复轮自己的发布内容也必须计入（否则恢复成功的副本仍挂着"云端已删除"标）。
    const effectiveLake = round.publish?.lake ?? lastRemoteLake;
    const effectiveQuick = round.publish?.quickNotes ?? lastRemoteQuick;
    let nextState = effectiveLake && effectiveQuick
      ? finalizeRemotePurged(merged, { remoteIds: [...effectiveLake.notes.map((n) => n.id), ...effectiveQuick.items.map((q) => q.id), ...effectiveLake.folders.map((f) => f.id)], restorePending: state.restorePending ?? [] })
      : merged;
    if (effectiveQuick && nextState.quickPurges?.length) {
      const stillPurged = new Set(effectiveQuick.purged);
      const restored = new Set(effectiveQuick.items
        .filter((item) => item.restoreId && !stillPurged.has(item.id))
        .map((item) => item.id));
      if (restored.size) {
        const quickPurgeTimes = { ...nextState.quickPurgeTimes };
        for (const id of restored) delete quickPurgeTimes[id];
        nextState = {
          ...nextState,
          quickPurges: nextState.quickPurges.filter((id) => !restored.has(id)),
          quickDeletes: nextState.quickDeletes?.filter((id) => !restored.has(id)),
          quickPurgeTimes,
        };
      }
    }
    // 本地把「仅本地」副本也彻底删掉（有删除意图、副本已不在索引里）⇒ 标记没有对象可指，一并作废。
    const intentIds = new Set(state.intents.map((i) => i.noteId));
    if ((nextState.remotePurged ?? []).some((id) => intentIds.has(id))) {
      const localIds = new Set([...nextState.lake.notes.map((n) => n.id), ...nextState.quickNotes.items.map((q) => q.id)]);
      nextState = { ...nextState, remotePurged: (nextState.remotePurged ?? []).filter((id) => localIds.has(id)) };
    }
    await this.device.saveState(nextState, state);
    // 261105 P1 第 4 项：同步记录账本（远端覆盖/他端删除）。落库在 saveState 之后（archive-local 历史已就绪），
    // 失败只记 warning，不阻断同步。
    await this.recordSyncConflicts(round, state);
    if (round.commit.status === "published" && round.publish) {
      if (!holdBaseline) {
        await this.device.saveBaseline({
          epoch: round.nextPointer.epoch,
          generation: round.nextPointer.generation,
          lakeCommit: round.commit.lakeCommit,
          quickNotesCommit: round.commit.quickNotesCommit,
          lake: round.publish.lake,
          quickNotes: round.publish.quickNotes });
      }
      report.published = true;
      report.generation = round.commit.generation;

    }
    // 纯拉取轮也要把基线推进到云端 pointer（否则下一轮拿旧基线判三方冲突/重复发布）。
    // bootstrap 底稿（261123）：无论 pointer 是否动过，本轮结束都必须推进成真基线——否则下一轮仍拿
    // 「导出时刻快照」当 base，把已应用的远端内容反复判成「两边都改」重复下载/留假历史。
    if (!holdBaseline && round.commit.status !== "published" && lastRemoteLake && lastRemoteQuick
      && (baseline.bootstrap === true || round.nextPointer.lake.commit !== baseline.lakeCommit
        || round.nextPointer.quickNotes.commit !== baseline.quickNotesCommit || round.nextPointer.generation !== baseline.generation)) {
      await this.device.saveBaseline({
        epoch: round.nextPointer.epoch,
        generation: round.nextPointer.generation,
        lakeCommit: round.nextPointer.lake.commit,
        quickNotesCommit: round.nextPointer.quickNotes.commit,
        lake: lastRemoteLake,
        quickNotes: lastRemoteQuick });
    }

    // 计数：正文段来自 apply，资产段只影响文件级计数（不混入文档数）。
    report.downloadedDocuments = round.apply.downloaded.documents;
    report.downloadedQuickNotes = round.apply.downloaded.quickNotes;
    report.uploadedDocuments = round.apply.uploaded.documents;
    report.uploadedQuickNotes = round.apply.uploaded.quickNotes;
    // 261204：标签变更方向计数（标签随 quick 索引同步、无正文段；展示口径见 tagChangeDirections）。
    {
      const tagDirs = tagChangeDirections(
        baseline.quickNotes.tags,
        state.quickNotes.tags,
        (round.publish?.quickNotes ?? nextState.quickNotes).tags,
      );
      report.uploadedTags = tagDirs.up;
      report.downloadedTags = tagDirs.down;
    }
    // 261217：标签**关联**（文档/小记的 tagIds+tagsUpdatedAt）变更也分别计数——只打标不改目录时，
    // 旧口径 uploadedTags=0 / uploadedDocuments=0 ⇒ 同步结果气泡说「无变更」。合并后世界用本轮发布的索引。
    {
      const mergedLake = round.publish?.lake ?? nextState.lake;
      const mergedQuick = round.publish?.quickNotes ?? nextState.quickNotes;
      const lakeLinks = noteTagChangeDirections(
        baseline.lake.notes.map((n) => ({ id: n.id, tagIds: n.tagIds, tagsUpdatedAt: n.tagsUpdatedAt })),
        state.lake.notes.map((n) => ({ id: n.id, tagIds: n.tagIds, tagsUpdatedAt: n.tagsUpdatedAt })),
        mergedLake.notes.map((n) => ({ id: n.id, tagIds: n.tagIds, tagsUpdatedAt: n.tagsUpdatedAt })),
      );
      const quickLinks = noteTagChangeDirections(
        baseline.quickNotes.items.map((n) => ({ id: n.id, tagIds: n.tagIds, tagsUpdatedAt: n.tagsUpdatedAt })),
        state.quickNotes.items.map((n) => ({ id: n.id, tagIds: n.tagIds, tagsUpdatedAt: n.tagsUpdatedAt })),
        mergedQuick.items.map((n) => ({ id: n.id, tagIds: n.tagIds, tagsUpdatedAt: n.tagsUpdatedAt })),
      );
      report.uploadedTagLinks = lakeLinks.up + quickLinks.up;
      report.downloadedTagLinks = lakeLinks.down + quickLinks.down;
    }
    report.downloadedBytes = round.apply.downloaded.bytes + round.assets.downloaded.bytes;
    report.uploadedBytes = round.apply.uploaded.bytes + round.assets.uploaded.bytes;
    report.downloadedNotes = round.apply.downloaded.documents + round.apply.downloaded.quickNotes;
    report.uploadedNotes = round.apply.uploaded.documents + round.apply.uploaded.quickNotes;
    report.deletedObjects = round.deleted;
    if (round.autoMerged) report.autoMerged = round.autoMerged;
    report.warnings = this.warnings;
    for (const w of round.warnings) {
      const assetKept = w.code === "asset_missing" && (w.detail ?? "").includes("保留云端声明");
      // 261113（C4 复验）：conflict_kept_history 必须**原样保留** kind —— 它会写进 warningDetails，
      // 再经 mergeSyncWarnings 交给 UI 按 kind 取文案。降级成 remote_incomplete 会让 UI 说
      // 「远端内容不完整、本地未改动、下次重试」，与事实（本地被覆盖、历史已留）完全相反。
      const kind = assetKept ? "asset_kept_remote" : w.code === "hash_mismatch" || w.code === "cleanup_failed" ? "remote_incomplete" : w.code;
      this.warn(w.code + (w.detail ? " " + w.detail : "") + (w.id ? " [" + w.id + "]" : ""), { kind, ...(w.id ? { noteId: w.id } : {}), ...(w.filename ? { filename: w.filename } : {}) });
    }
    // 冲突留档清单：既有路径在 pull 循环里 push，内核用 plan 的 conflict_kept_history 回填（UI 冲突清单/角标依赖）。
    for (const w of round.warnings) {
      if (w.code === "conflict_kept_history" && w.id && !this.supersededNotes.some((n) => n.id === w.id)) {
        const local = w.space === "quickNotes"
          ? state.quickNotes.items.find((n) => n.id === w.id)
          : state.lake.notes.find((n) => n.id === w.id);
        const remoteWrite = round.plan.writes.find((wr) => wr.kind === "apply-remote" && wr.id === w.id && wr.space === w.space);
        const remoteUpdatedAt = remoteWrite && remoteWrite.kind === "apply-remote" ? remoteWrite.meta?.updatedAt : undefined;
        this.supersededNotes.push({
          id: w.id,
          title: w.title ?? (w.space === "quickNotes" ? "小记" : w.id),
          ...(w.space ? { space: w.space } : {}),
          ...(local?.updatedAt ? { localUpdatedAt: local.updatedAt } : {}),
          ...(remoteUpdatedAt ? { remoteUpdatedAt } : {}),
        });
      }
    }
    this.phase("round-finalize");
    return report;
  }

  /** v4 全量重拉（换机/坏库）：云端是真相，本地收敛 + 本地独有进回收站（不发布 pointer）。 */
  private async syncPullAllRound(pointer: S3v3Pointer, state: DeviceState, report: S3v3SyncReport, _opts: S3v3SyncOptions): Promise<S3v3SyncReport> {
    this.phase("round-pull");
    const ports = createRoundPorts({
      remote: this.remote,
      device: this.device,
      largeAssetChunkBytes: this.largeAssetChunkBytes,
      loadIntentLog: async () => ({ intents: state.intents, restorePending: state.restorePending ?? [] }),
      saveIntentLog: async (log) => { state.intents = log.intents; state.restorePending = log.restorePending; },
      loadPending: async () => state.pending,
      savePending: async (pending) => { state.pending = pending; } });
    const remote = await readRemoteIndexes(pointer, ports);
    const out = await pullRound({
      state: { lake: state.lake, quickNotes: state.quickNotes, folders: state.folders, remotePurged: state.remotePurged ?? [], quickDeletes: state.quickDeletes ?? [] },
      remote,
      now: () => this.iso(),
      archiveLocal: true,
      downloadConcurrency: this.downloadConcurrency,
      uploadConcurrency: this.transferConcurrency,
      progress: (p: { phase: string; done: number; total: number; bytesDone: number }) => this.emitApplyProgress(p),
      ...(this.progressiveApply ? {
        onBodiesApplied: async ({ plan, apply }: { plan: SyncPlan; apply: ApplyResult }) => {
          const saved = await this.persistProgressiveApply(state, plan, apply, pointer);
          if (saved) await this.device.markPartialPull?.(this.targetKey);
        },
      } : {}),
    }, ports);
    const nextState: DeviceState = {
      ...emptyState(),
      lake: out.state.lake,
      quickNotes: out.state.quickNotes,
      folders: out.state.folders,
      quickDeletes: out.state.quickDeletes,
      intents: state.intents,
      pending: state.pending,
      remotePurged: out.state.remotePurged,
      restorePending: [],
      pendingAssets: state.pendingAssets ?? [] };
    // 拉取轮失败的资产同样落账（下一轮开头事件驱动重试）。
    if (out.assets.failedDownloads.length > 0) {
      const ledger = nextState.pendingAssets ?? (nextState.pendingAssets = []);
      for (const f of out.assets.failedDownloads) {
        const found = ledger.find((e) => e.space === f.space && e.id === f.id && e.filename === f.filename && e.objectVersion === f.objectVersion && e.declHash === f.declHash);
        if (found) found.attempts += 1; else ledger.push({ ...f, attempts: 1 });
      }
    }
    // 全量重拉的「仅本地」标记结算：远端仍有该 id ⇒ 副本跟随（标记失效）；显式恢复 ⇒ 标记失效。
    nextState.remotePurged = finalizeRemotePurged(nextState, {
      remoteIds: [...remote.lake.notes.map((n) => n.id), ...remote.quickNotes.items.map((q) => q.id), ...remote.lake.folders.map((f) => f.id)],
      restorePending: state.restorePending ?? [] }).remotePurged ?? [];
    // 有正文没读下来（GET 抛错 / 写盘失败 / 缺对象 / hash 不符）时：
    // 本轮不写半成品的本地状态，也不把远端索引直接写成已对齐的完整基线（移动端按行存 hash 会
    // 误以为远端版本已落地，下一轮不再重试，甚至把旧字节当本地编辑反向覆盖云端）。只留旧基线
    // 打上 pendingPullAll 标记，下一轮 sync 立即重跑全量拉取；成功后才落 state/baseline。
    const failedBodyReads = out.apply.entries.filter((entry) => entry.status !== "applied");
    if (failedBodyReads.length > 0) {
      const previous = await this.device.loadBaseline().catch(() => null);
      await this.device.saveBaseline(pendingPullBaselineOf(pointer, previous));
    } else {
      await this.device.saveState(nextState, state);
      await this.device.saveBaseline({
        epoch: pointer.epoch, generation: pointer.generation,
        lakeCommit: pointer.lake.commit, quickNotesCommit: pointer.quickNotes.commit,
        lake: remote.lake, quickNotes: remote.quickNotes });
      try { await this.device.clearPartialPull?.(); } catch { /* 标记清理失败不影响本轮结果 */ }
    }
    report.generation = pointer.generation;
    report.downloadedDocuments = out.apply.downloaded.documents;
    report.downloadedQuickNotes = out.apply.downloaded.quickNotes;
    report.downloadedBytes = out.apply.downloaded.bytes + out.assets.downloaded.bytes;
    report.downloadedNotes = out.apply.downloaded.documents + out.apply.downloaded.quickNotes;
    report.downloadedFolders = remote.lake.folders.length;
    for (const w of out.warnings) {
      const assetKept = w.code === "asset_missing" && (w.detail ?? "").includes("保留云端声明");
      const kind = assetKept ? "asset_kept_remote" : w.code === "hash_mismatch" || w.code === "cleanup_failed" ? "remote_incomplete" : w.code;
      this.warn(w.code + (w.detail ? " " + w.detail : "") + (w.id ? " [" + w.id + "]" : ""), { kind, ...(w.id ? { noteId: w.id } : {}), ...(w.filename ? { filename: w.filename } : {}) });
    }
    report.warnings = this.warnings;
    this.phase("round-pull-done");
    return report;
  }

  private async snapshotAssetChanges(): Promise<Record<AssetSpace, AssetChange[]>> {
    return {
      lake: await this.device.listAssetChanges?.("lake") ?? [],
      quickNotes: await this.device.listAssetChanges?.("quickNotes") ?? [],
    };
  }

  private async confirmPublishedAssets(round: InitialRoundResult, snapshot: Record<AssetSpace, AssetChange[]>) {
    if (!round.publish || (round.commit.status !== "published" && round.commit.status !== "unchanged")) return;
    if (!snapshot.lake.length && !snapshot.quickNotes.length) return;
    const incomplete = new Set([...round.apply.failedUploads, ...round.assets.failedUploads, ...(round.assets.keptRemote ?? [])]
      .map(item => item.space + ":" + item.id));
    const desired = new Map(round.assets.assetsHashes.map(item => [item.space + ":" + item.id, item.assetsHash]));
    for (const space of ["lake", "quickNotes"] as const) {
      if (!snapshot[space].length) continue;
      const entries = space === "lake" ? round.publish.lake.notes : round.publish.quickNotes.items;
      const committed = new Map(entries.map(item => [item.id, item.assetsHash]));
      const confirmed = snapshot[space].filter(({ id }) => {
        const key = space + ":" + id;
        return !incomplete.has(key) && desired.has(key) && committed.has(id) && committed.get(id) === desired.get(key);
      });
      if (confirmed.length) {
        try { await this.device.confirmAssetChanges?.(space, confirmed); }
        catch { this.warn("远端附件已确认，本机标记等待下次结算", { kind: "remote_incomplete" }); }
      }
    }
  }

  /** v4 首传（空桶/无 pointer）：本地就是真相，全部上传后发布 generation 1。 */
  private async syncFirstRound(state: DeviceState, report: S3v3SyncReport, opts: S3v3SyncOptions): Promise<S3v3SyncReport> {
    const hasLocal = state.lake.notes.length > 0 || state.quickNotes.items.length > 0 || state.folders.length > 0;
    if (!hasLocal) return report;
    if (opts.onEmptyCloud === "stay") return report;
    if (opts.onEmptyCloud !== "upload") throw new S3v3SyncError("empty-cloud", "云端为空，需要选择上传本地或保持为空");
    this.phase("round-initial");
    const ports = createRoundPorts({
      remote: this.remote,
      device: this.device,
      largeAssetChunkBytes: this.largeAssetChunkBytes,
      loadIntentLog: async () => ({ intents: state.intents, restorePending: state.restorePending ?? [] }),
      saveIntentLog: async (log) => { state.intents = log.intents; state.restorePending = log.restorePending; },
      loadPending: async () => state.pending,
      savePending: async (pending) => { state.pending = pending; } });
    const assetChanges = await this.snapshotAssetChanges();
    const round = await initialRound({
      local: planWorldOf(state), deviceId: this.deviceId,
      trashRetentionProposal: opts.trashRetentionProposal,
      // 261113（P2 #11）：首传也带本地意图（purge/恢复/小记 purged 墓碑），索引当轮就裁剪干净。
      state: planStateOf(state),
      downloadConcurrency: this.downloadConcurrency,
      uploadConcurrency: this.transferConcurrency,
      progress: (p: { phase: string; done: number; total: number; bytesDone: number }) => this.emitApplyProgress(p),
    }, ports, { lockWaitMs: this.publishLockWaitMs });
    for (const w of [...round.apply.warnings, ...round.assets.warnings]) {
      this.warn(w.code + " " + (w.detail ?? "") + (w.id ? " [" + w.id + "]" : ""), { kind: w.code === "hash_mismatch" || w.code === "cleanup_failed" ? "remote_incomplete" : w.code, noteId: w.id });
    }
    report.warnings = this.warnings;
    if (round.commit.status !== "published" || !round.publish) return report;
    const nextState = mergeRoundIntoState(state, { ...round, nextPointer: round.commit.pointer, deleted: 0, remainingPending: state.pending, intents: { intents: state.intents, restorePending: state.restorePending ?? [] } } as never);
    await this.device.saveState(nextState, state);
    await this.device.saveBaseline({
      epoch: round.commit.pointer.epoch, generation: round.commit.pointer.generation,
      lakeCommit: round.commit.lakeCommit, quickNotesCommit: round.commit.quickNotesCommit,
      lake: round.publish.lake, quickNotes: round.publish.quickNotes });
    await this.confirmPublishedAssets(round, assetChanges);
    report.published = true;
    report.generation = round.commit.generation;
    report.uploadedDocuments = round.apply.uploaded.documents;
    report.uploadedQuickNotes = round.apply.uploaded.quickNotes;
    report.uploadedBytes = round.apply.uploaded.bytes + round.assets.uploaded.bytes;
    report.uploadedNotes = round.apply.uploaded.documents + round.apply.uploaded.quickNotes;
    this.phase("round-initial-done");
    return report;
  }

  /** 单次四相执行（不含重试/回写；供 syncOnceRound 的重试环调用）。 */
  private async runRoundOnce(state: DeviceState, baseline: DeviceBaseline, pointer: S3v3Pointer, remoteLake: LakeIndex, remoteQuick: QuickNotesIndex, opts: S3v3SyncOptions, forcePublish = false): Promise<Awaited<ReturnType<typeof runSyncRound>>> {
    // 发布锁等待交给 commitPlan：只有在别的端持锁时才等（正常轮不产生任何额外往返）。
    const ports = createRoundPorts({
      remote: this.remote,
      device: this.device,
      largeAssetChunkBytes: this.largeAssetChunkBytes,
      loadIntentLog: async () => ({ intents: state.intents, restorePending: state.restorePending ?? [] }),
      saveIntentLog: async (log) => { state.intents = log.intents; state.restorePending = log.restorePending; },
      loadPending: async () => state.pending,
      savePending: async (pending) => { state.pending = pending; } });
    // 字段级变更（is_locked/locked_at/icon/title/parentId/sortOrder）不 bump updatedAt，
    // 内容级合并判据看不见它们 ⇒ 用「本地 vs 基线」的字段 diff 显式喂给 plan。
    const baseById = new Map(baseline.lake.notes.map((n) => [n.id, n] as const));
    // 261124 B5：判定收进 engineBridge.fieldChangedIdsOf（parent 比较过 wire 投影归一 ——
    // 旧裸比较让回收站条目每轮误判字段变更 ⇒ 零变更短路永久失效 + restoresIds 污染）。
    const fieldChangedIds = fieldChangedIdsOf(state.lake.notes, baseById);
    // 261214（回收站语义·资产域）：用户清理了这篇的孤儿资产 ⇒ 下一轮必须重新发布它的声明（正文没变不 PUT 正文）。
    const assetChanges = await this.snapshotAssetChanges();
    const assetDirtyIds = assetChanges.lake.map(item => item.id);
    const quickAssetDirtyIds = assetChanges.quickNotes.map(item => item.id);
    // P1-4 正文突变保护：找出「hash 变了但行没动 + 内容像坏了」的篇（正常编辑 updatedAt 前进 ⇒ 永不在候选里）。
    // 成本：正常轮候选为空 = 零 IO；只有可疑候选才读正文判内容。
    // 261124 A8：**正文恢复队列里的条目按可疑抑制**（P1-4 同一闸）——下载失败后本地旧字节在
    // 「基线已推进」的下一轮会被判本地新编辑（上行败者 → 胜者正文被 GC）。抑制 = 不上传正文、
    // 发布只用远端版本，等 heal 落地后自动解闸（队列清空 ⇒ 正常参与）。
    const suspiciousBodyIds = [...new Set([
      ...(await this.detectSuspiciousBodyChanges(state, baseById)),
      ...(state.bodyRecoveryPending ?? []),
    ])];
    const round = await runSyncRound({
      local: planWorldOf(state),
      base: { lake: baseline.lake, quickNotes: baseline.quickNotes, folders: baseline.lake.folders },
      remote: { lake: remoteLake, quickNotes: remoteQuick, folders: remoteLake.folders },
      basePointer: pointer,
      trashRetentionProposal: opts.trashRetentionProposal,
      expireMirroredTrash: opts.expireMirroredTrash,
      downloadConcurrency: this.downloadConcurrency,
      uploadConcurrency: this.transferConcurrency,
      deviceId: this.deviceId,
      state: {
        ...planStateOf(state),
        fieldChangedIds,
        ...(assetDirtyIds.length > 0 ? { assetDirtyIds } : {}),
        ...(quickAssetDirtyIds.length > 0 ? { quickAssetDirtyIds } : {}),
        ...(suspiciousBodyIds.length > 0 ? { suspiciousBodyIds } : {}),
        ...(forcePublish ? { forcePublish: true } : {}),
      },
      progress: (p: { phase: string; done: number; total: number; bytesDone: number }) => this.emitApplyProgress(p),
      ...(this.progressiveApply ? {
        onBodiesApplied: async ({ plan, apply }: { plan: SyncPlan; apply: ApplyResult }) => {
          const saved = await this.persistProgressiveApply(state, plan, apply, pointer);
          // 首遇合并轮也可能只落了部分正文就中断；标同目标 partial-pull，让下次 loadBaseline 放行续拉。
          if (saved) await this.device.markPartialPull?.(this.targetKey);
        },
      } : {}),
      // opts 已在 syncOnceInner 按「仅首相遇轮生效」门控（roundOpts 剥离后续轮的 firstEncounter）。
      encounter: opts.firstEncounter?.mode,
      staleRebase: opts.staleRebase === true,
      now: this.iso(),
      commitOptions: { lockWaitMs: this.publishLockWaitMs } }, ports);
    await this.confirmPublishedAssets(round, assetChanges);
    return round;
  }

  /**
   * 261105 P1 第 4 项：把本轮 plan 里的「远端覆盖 / 他端删除」事件落进设备本地账本。
   * 判据全部来自 core `selectConflictEvents`（这里只提供标题快照；historyRef 由平台在落库时补全）。
   */
  private async recordSyncConflicts(round: { plan: { writes: Parameters<typeof selectConflictEvents>[0]["writes"] }; apply: ApplyResult }, state: DeviceState): Promise<void> {
    if (!this.device.recordSyncConflicts) return;
    try {
      // 先选事件；零事件（绝大多数轮次）不建全库标题表。
      const events: SyncConflictEvent[] = selectConflictEvents(round.plan, {
        at: this.iso(),
        historyRefOf: (space, id) => space === "quickNotes" ? round.apply.quickArchives?.get(id) : undefined,
      });
      if (events.length === 0) return;
      const lake = new Map(state.lake.notes.map((n) => [n.id, n]));
      const quick = new Map(state.quickNotes.items.map((n) => [n.id, n]));
      const remoteHashes = new Map(round.plan.writes.flatMap((write) =>
        write.kind === "apply-remote" && write.bodyHash ? [[write.space + ":" + write.id, write.bodyHash] as const] : []));
      const remoteUpdatedAts = new Map(round.plan.writes.flatMap((write) =>
        write.kind === "apply-remote" && write.meta?.updatedAt ? [[write.space + ":" + write.id, write.meta.updatedAt] as const] : []));
      for (const event of events) {
        const local = event.space === "lake" ? lake.get(event.noteId) : quick.get(event.noteId);
        if (local && "title" in local) event.title = local.title;
        if (event.kind === "remote_wins") {
          event.localHash = local?.contentHash;
          event.remoteHash = remoteHashes.get(event.space + ":" + event.noteId);
          // 261217：冲突提示要能说清「哪一版（本地被覆盖版 / 远端胜出版）什么时间更新」。
          if (local?.updatedAt) event.localUpdatedAt = local.updatedAt;
          const remoteUpdatedAt = remoteUpdatedAts.get(event.space + ":" + event.noteId);
          if (remoteUpdatedAt) event.remoteUpdatedAt = remoteUpdatedAt;
        }
      }
      await this.device.recordSyncConflicts(events);
    } catch (error) {
      this.warn("同步记录账本落库失败（不阻断同步）: " + (error instanceof Error ? error.message : String(error)), { kind: "remote_incomplete" });
    }
  }

  /**
   * P1-4：检测「正文疑似被外部损坏/替换」的文档 id（纯判据在 core 的 bodyChangeGuard）。
   * 候选 = 基线有 hash、实算 hash 变了、但 DB 行 updatedAt 没有前进（App 内保存必定 bump）。
   * 只对候选读正文判「空 / 非 UTF-8 / 含 NUL」：正常轮候选为空 = 零 IO。
   */
  private async detectSuspiciousBodyChanges(state: DeviceState, baseById: Map<string, LakeNoteEntry>): Promise<string[]> {
    const candidates = state.lake.notes.filter((n) => isUnexplainedBodyChange({
      baselineHash: baseById.get(n.id)?.contentHash,
      baselineUpdatedAt: baseById.get(n.id)?.updatedAt,
      localUpdatedAt: n.updatedAt,
      localHash: n.contentHash,
    }));
    if (candidates.length === 0) return [];
    const ids = candidates.map((n) => n.id);
    let bodies: Array<Uint8Array | null> | null = null;
    if (this.device.readBodies) {
      try { bodies = await this.device.readBodies(ids); } catch { bodies = null; }
    }
    const out: string[] = [];
    for (let i = 0; i < candidates.length; i += 1) {
      const candidate = candidates[i];
      let bytes: Uint8Array | null;
      if (bodies) bytes = bodies[i] ?? null;
      else bytes = await this.device.readBody(candidate.id);
      if (isSuspiciousBodyChange({
        baselineHash: baseById.get(candidate.id)?.contentHash,
        baselineUpdatedAt: baseById.get(candidate.id)?.updatedAt,
        localUpdatedAt: candidate.updatedAt,
        localHash: candidate.contentHash,
        bytes,
      })) out.push(candidate.id);
    }
    return out;
  }


  /**
   * 深度清理（手动/周期）：列举对象并用「当前指针+索引+声明」算 keep 集，删除不可达对象。
   * 用于崩溃/半途失败留下的孤儿（如「声明已写、pointer 未切」）。不进入日常同步。
   *
   * 护栏（对齐旧协议 s3Maintenance 的 keep 集 / 窗口口径，补齐 v3 parity F3/F4）：
   * 1) `extraKeep`：本机历史快照引用的资产（桌面 `store.assetRepository.getProtectedRefs`）必须保留——
   *    否则清理会删掉历史面板仍在引用的图片/附件；
   * 2) 上一版索引：每空间额外保留「未被当前 pointer 引用、lastModified 最新」的 1 个 index，
   *    给「他端还在读旧索引」留出容错（索引是内容寻址对象，保留不会污染当前世界）；
   * 3) 保留窗口：默认 7 天（可传 retentionDays；<=0 表示立即到期=手动显式清理）；
   *    窗口内对象一律不删；provider 不返回 lastModified（无法判龄）时保守保留；
   * 4) dryRun：只返回候选，不删对象、不动本地 pending。
   * 契约引注：docs/SYNC-PROTOCOL.md §14（GC 保留窗口/keep 集口径）。
   */
  async deepCleanup(opts: S3v3DeepCleanupOptions = {}): Promise<S3v3DeepCleanupResult> {
    const signal = opts.signal;
    const report = (progress: S3v3DeepCleanupProgress): void => {
      try { opts.onProgress?.(progress); } catch { /* 进度回调失败不影响清理 */ }
    };
    throwIfTaskAborted(signal, "深度清理已取消");
    report({ phase: "scan", done: 0, total: 0 });
    const pointer = await this.readPointer();
    if (!pointer) throw new S3v3SyncError("pointer-corrupt", "云端没有 pointer，无法深度清理");
    throwIfTaskAborted(signal, "深度清理已取消");
    const lake = (await this.readIndex("lake", pointer.lake.commit)) as LakeIndex;
    const quick = (await this.readIndex("quickNotes", pointer.quickNotes.commit)) as QuickNotesIndex;
    throwIfTaskAborted(signal, "深度清理已取消");
    const keep = new Set<string>();
    keep.add(S3V3_POINTER_KEY);
    keep.add(LOCK_KEY);
    keep.add(indexKey("lake", pointer.lake.commit));
    keep.add(indexKey("quickNotes", pointer.quickNotes.commit));
    // 声明并发取（261026）：深度清理要遍历全库声明，逐条串行在大库上很慢；keep 集写入是同步的，安全。
    const cleanupDeclTasks: Array<{ space: "lake" | "quickNotes"; id: string; declHash: string; objectVersion?: string }> = [];
    for (const n of lake.notes) {
      keep.add(lakeBodyKey(n.id, n.contentHash, n.objectVersion));
      if (!n.assetsHash) continue;
      keep.add(declarationKey("lake", n.id, n.assetsHash, n.objectVersion));
      cleanupDeclTasks.push({ space: "lake", id: n.id, declHash: n.assetsHash, objectVersion: n.objectVersion });
    }
    for (const q of quick.items) {
      keep.add(bodyKey("quickNotes", q.id, q.contentHash, q.objectVersion));
      if (!q.assetsHash) continue;
      keep.add(declarationKey("quickNotes", q.id, q.assetsHash, q.objectVersion));
      cleanupDeclTasks.push({ space: "quickNotes", id: q.id, declHash: q.assetsHash, objectVersion: q.objectVersion });
    }
    if (cleanupDeclTasks.length > 0) {
      report({ phase: "declarations", done: 0, total: cleanupDeclTasks.length });
      const declRun = await runTransferPipeline(cleanupDeclTasks, Math.min(8, this.transferConcurrency), async (t) => {
        const d = await this.getDeclaration(t.space, t.id, t.declHash, t.objectVersion);
        if (!d) throw new Error("无法确认当前索引的资源声明，已暂停云端清理：" + t.id);
        for (const a of d.assets) keep.add(entryAssetKey(t.space, t.id, a.filename, t.objectVersion));
        return 0;
      }, {
        phase: "declarations",
        ...(signal ? { signal } : {}),
        onProgress: (p) => report({ phase: "declarations", done: p.done, total: p.total }),
      });
      throwIfTaskAborted(signal, "深度清理已取消");
      // runTransferPipeline 把 worker 的异常收进 errors，不抛出；声明没读全就不能信任下面的 keep 集/删除集。
      if (declRun.errors.length > 0) {
        const first = declRun.errors[0]!;
        const failed = cleanupDeclTasks[first.index];
        throw new Error("无法确认当前索引的资源声明，已暂停云端清理：" + (failed ? failed.space + ":" + failed.id : ""), { cause: first.error });
      }
    }
    // 本机历史快照引用（平台注入；调用方负责只读收集，引擎不碰设备 API）。
    const extraKeep = opts.extraKeep;
    if (extraKeep) {
      const versions = new Map(lake.notes.filter((entry) => entry.objectVersion).map((entry) => [entry.id, entry.objectVersion]));
      const quickVersions = new Map(quick.items.filter((entry) => entry.objectVersion).map((entry) => [entry.id, entry.objectVersion]));
      for (const key of extraKeep) {
        keep.add(key);
        const parts = key.split("/");
        if (parts.length === 3 && parts[0] === "assets") {
          const id = parts[1], filename = parts[2];
          const version = versions.get(id);
          if (version && isValidSafeSegment(filename)) keep.add(entryAssetKey("lake", id, filename, version));
          continue;
        }
        // 261224 小记历史快照：形状 quick-notes/assets/<noteId>/<filename>，同样展开当前 objectVersion 变体。
        if (parts.length === 4 && parts[0] === "quick-notes" && parts[1] === "assets") {
          const quickId = parts[2], quickFilename = parts[3];
          const version = quickVersions.get(quickId);
          if (version && isValidSafeSegment(quickFilename)) keep.add(entryAssetKey("quickNotes", quickId, quickFilename, version));
        }
      }
    }

    const all = new Map<string, { key: string; lastModified?: number }>();
    let listedPrefixes = 0;
    report({ phase: "list", done: 0, total: SYNC_OBJECT_PREFIXES.length });
    for (const prefix of SYNC_OBJECT_PREFIXES) {
      throwIfTaskAborted(signal, "深度清理已取消");
      for (const item of await this.remote.list(prefix)) all.set(item.key, item);
      listedPrefixes += 1;
      report({ phase: "list", done: listedPrefixes, total: SYNC_OBJECT_PREFIXES.length });
    }
    throwIfTaskAborted(signal, "深度清理已取消");

    // 上一版索引保护：每空间保留最近一个未引用的 index（当前 pointer 的索引已在 keep 里）。
    const previousIndexes: string[] = [];
    const indexPrefixes: Array<["lake" | "quickNotes", string]> = [["lake", "meta/index/"], ["quickNotes", "quick-notes/meta/index/"]];
    for (const [space, prefix] of indexPrefixes) {
      const commit = space === "lake" ? pointer.lake.commit : pointer.quickNotes.commit;
      let best: { key: string; lastModified: number } | null = null;
      for (const item of all.values()) {
        if (!item.key.startsWith(prefix) || item.key === indexKey(space, commit)) continue;
        const at = item.lastModified ?? 0;
        if (!best || at > best.lastModified) best = { key: item.key, lastModified: at };
      }
      if (best) { keep.add(best.key); previousIndexes.push(best.key); }
    }

    const nowMs = (opts.now ?? this.now)().getTime();
    const retentionDays = opts.retentionDays ?? 7;
    // 261124 P3-11（审计③发现 11）：**新鲜度下限 = 发布锁 TTL** —— keep 集先于列举计算，他端在窗口里
    // 「已上传未切 pointer」的对象不在 keep；retentionDays<=0（手动显式清理）旧实现 = 立即全删 ⇒
    // 会删掉这类对象（对方随后发布 pointer ⇒ 索引引用的正文已丢）。窗口取两者较大：锁 TTL 内一律保留。
    const cutoff = nowMs - Math.max(retentionDays > 0 ? retentionDays * 86_400_000 : 0, LOCK_TTL_MS);
    const toDelete: string[] = [];
    let skippedRecent = 0;
    let ageUnknown = 0;
    for (const item of all.values()) {
      if (keep.has(item.key)) continue;
      if (item.lastModified === undefined) { ageUnknown += 1; continue; } // 判不出年龄 ⇒ 保守保留
      if (item.lastModified > cutoff) { skippedRecent += 1; continue; }   // 窗口内 ⇒ 保留
      toDelete.push(item.key);
    }
    toDelete.sort();
    if (!opts.dryRun && toDelete.length > 0) {
      const CHUNK = 1000;
      let deletedCount = 0;
      report({ phase: "delete", done: 0, total: toDelete.length });
      for (let i = 0; i < toDelete.length; i += CHUNK) {
        // 取消只落在批量边界：当前 deleteMany 批次会完成，之后不再发起新批次；已删对象幂等，重跑跳过。
        throwIfTaskAborted(signal, "深度清理已取消");
        const current = await this.readPointer();
        if (!current || current.epoch !== pointer.epoch || current.generation !== pointer.generation
          || current.lake.commit !== pointer.lake.commit || current.quickNotes.commit !== pointer.quickNotes.commit) {
          throw new Error("云端索引已更新，请重新运行深度清理");
        }
        // 读 pointer 也是网络往返：取消落在读 pointer 期间时，不再发起后面的删除批次。
        throwIfTaskAborted(signal, "深度清理已取消");
        await this.remote.deleteMany(toDelete.slice(i, i + CHUNK));
        deletedCount += Math.min(CHUNK, toDelete.length - i);
        report({ phase: "delete", done: deletedCount, total: toDelete.length });
      }
      const deletedSet = new Set(toDelete);
      const state = await this.device.loadState();
      if (state) {
        // 只摘掉「本轮真的删掉了目标」的待删项；前缀删除/未命中项保持原样等门禁重判。
        state.pending = state.pending.filter((p) => !deletedSet.has(p.key));
        await this.device.saveState(state, state);
      }
    }
    report({ phase: "done", done: toDelete.length, total: toDelete.length });
    return { deleted: toDelete, kept: keep.size, dryRun: !!opts.dryRun, skippedRecent, ageUnknown, previousIndexes };
  }

  /**
   * 全量重拉（epoch/回滚/换桶后由 UI 调用）：云端赢，本地多出的归档（v4 四相）。
   * 契约引注：docs/SYNC-PROTOCOL.md §8.2（全量拉取 pullAll；只拉不推、建立基线）。
   */
  async resetFromCloud(): Promise<S3v3SyncReport> {
    const pointer = await this.readPointer();
    if (!pointer) throw new S3v3SyncError("pointer-corrupt", "云端没有 pointer，无法全量重拉");
    const state = (await this.device.loadState()) ?? emptyState();
    const report: S3v3SyncReport = { downloadedNotes: 0, uploadedNotes: 0, deletedObjects: 0, published: false, generation: null, warnings: this.warnings, warningDetails: this.warningDetails, supersededNotes: this.supersededNotes };
    const out = await this.syncPullAllRound(pointer, { ...state, pending: [] }, report, {});
    // 261124 P3-8（审计③发现 8）：全量重拉的 saveBaseline 同样要补 targetKey 盖章（整轮内盖章点
    // 只覆盖 syncOnceInner，resetFromCloud 直走 syncPullAllRound 会丢章）。
    const baseline = await this.stampTargetKey();
    if (this.targetKey && baseline && out.generation === baseline.generation) {
      await this.device.observeTrashRetention?.(this.targetKey, baseline.lake.trashRetention);
    }
    return out;
  }
}
