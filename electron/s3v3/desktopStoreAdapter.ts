import type { TrashRetentionPolicy, TrashRetentionProposal } from "../../src/core/trashPolicy.js";
import type { AssetChange, AssetSpace } from "../../src/core/assetDirty.js";
import { promises as fs } from "node:fs";
import path from "node:path";
import { gzipSync, gunzipSync } from "node:zlib";
import { type Store } from "../store.js";
import type { QuickNotesStore } from "../quickNotes.js";
import type { DeviceBaseline, DeviceState, S3v3DeviceStore } from "./deviceStore.js";
import { migratePersisted } from "../../src/core/s3v3/state/intentLogState.js";
import {
  createDeviceStoreMeta, createFileBackedAssetIo, mergeSyncMarkers,
  type AssetIoPort, type DeviceStoreMeta,
} from "../../src/core/s3v3/state/deviceStore.js";
import { createDesktopPlatformPort } from "./desktopPlatformPort.js";
import { createNodeFileDriver } from "./nodeFileDriver.js";
import type { SyncConflictEvent } from "../../src/core/syncConflictLog.js";
import type { PlanWarning } from "../../src/core/s3v3/plan/types.js";

/**
 * 桌面现有 Store → S3v3DeviceStore 适配器（E2-4：**薄壳**）。
 *
 * 决策/映射（loadState/saveState/saveFolders/saveQuickNotes/资产 IO/信封迁移）都在
 * src/core/s3v3/state/deviceStore.ts；本文件只做：
 * - 平台装配：`PlatformDataPort`（Store/QuickNotesStore）＋ `FileDriver`（fs）；
 * - 平台私有生命周期：正文 staging（引擎 writeBody → saveState 落盘）、正文 hash 缓存、
 *   「资产目录延迟删」（行/正文落库后再删）、quick-notes 库存在性护栏；
 * - baseline 文件（gzip）与 saveBaseline 的 UI dirty 清理。
 */
export class DesktopStoreDevice implements S3v3DeviceStore {
  /** 单篇 apply 失败的警告队列（drainApplyWarnings 消费；不进持久状态）。 */
  private applyWarnings: PlanWarning[] = [];
  static readonly MISSING_SCAN_INTERVAL_MS = 15 * 60_000;
  private readonly store: Store;
  private readonly stateFile: string;
  private readonly baselineFile: string;
  /** 261215：渐进首拉进度标记；中断续拉时与首遇闸门区分（同目标才有效）。 */
  private readonly partialPullFile: string;
  private readonly stagedBodies = new Map<string, Uint8Array>();
  private readonly stagedQuickBodies = new Map<string, Uint8Array>();
  /** 已登记删除的资产目录：延迟到该篇正文/行落库之后再真删（P0-3 顺序要求）。 */
  private readonly clearedAssets = new Set<string>();
  private readonly skipQuickNotesGuard: boolean;
  /** 正文 hash 缓存：文件 mtime+size 未变则复用，避免每轮全库读正文。首次/变更文件才重算。 */
  private readonly hashCache = new Map<string, { mtimeMs: number; size: number; hash: string }>();
  private readonly quickNotes?: QuickNotesStore;
  /** 同步期兜底创建/复用的目录（未进远端索引）：同轮 deleteMissing 不得删，否则文档父级悬空。 */
  private readonly protectedFolderIds = new Set<string>();
  /** 本轮 loadState 时缺正文队列是否非空（决定 saveState 收尾要不要清库；正常轮为 false）。 */
  private sawRecoverySeen = false;
  private readonly assetIo: AssetIoPort;
  private readonly meta: DeviceStoreMeta;

  constructor(store: Store, storeRoot: string, opts: { stateFile?: string; baselineFile?: string; skipQuickNotesGuard?: boolean; quickNotes?: QuickNotesStore } = {}) {
    this.skipQuickNotesGuard = !!opts.skipQuickNotesGuard;
    this.quickNotes = opts.quickNotes;
    this.store = store;
    const dir = path.join(storeRoot, "sync-v3");
    this.stateFile = opts.stateFile ?? path.join(dir, "state.json");
    this.baselineFile = opts.baselineFile ?? path.join(dir, "baseline.json.gz");
    this.partialPullFile = path.join(dir, "partial-pull.json");
    const files = createNodeFileDriver();
    const quick = this.quickNotes;
    this.assetIo = createFileBackedAssetIo({
      files,
      assetDirFor: (noteId: string) => this.store.noteAssetsPathFor(noteId),
      ...(quick ? { quickAssetDirFor: (quickNoteId: string) => quick.quickNoteAssetsPathFor(quickNoteId) } : {}),
      // 桌面：删除资产目录必须延迟到正文/行落库之后，这里只登记（saveState 内按篇 flush）。
      removeAssetsDir: async (noteId: string) => { this.clearedAssets.add(noteId); },
    });
    this.meta = createDeviceStoreMeta({
      platform: createDesktopPlatformPort(store, quick),
      files: { ...files, read: async (file) => this.stagedQuickBodies.get(file) ?? files.read(file) },
      assets: this.assetIo,
      state: {
        read: () => this.readJson<unknown>(this.stateFile),
        write: (persisted) => this.writeAtomic(this.stateFile, JSON.stringify(persisted)),
      },
      baseline: { load: () => this.loadBaseline() },
      stagedBodies: this.stagedBodies,
      hashCache: this.hashCache,
      protectedFolderIds: this.protectedFolderIds,
      markRecoverySeen: (seen: boolean) => { this.sawRecoverySeen = seen; },
      recoveryConsumed: () => {
        if (!this.sawRecoverySeen) return;
        try { this.store.missingBody.clearBodyRecoveryPending(); } catch { /* 清理失败不影响同步结果 */ }
        this.sawRecoverySeen = false;
      },
      flushAssetDirDeletion: async (noteId: string) => {
        if (!this.clearedAssets.has(noteId)) return;
        try { await fs.rm(this.store.getNotePaths(noteId).assetsDir, { recursive: true, force: true }); } catch { /* ignore */ }
      },
      clearAssetDirDeletions: () => this.clearedAssets.clear(),
      log: (message: string) => this.store.logScopes.sync.info(message),
      // task-44：单篇 apply 失败的结构化警告（由 desktopSync 并入 SyncResult.warnings）。
      onApplyWarning: (warning) => this.applyWarnings.push(warning),
    });
  }

  /** 排空「单篇 apply 失败」警告（261112 task-44）。 */
  drainApplyWarnings(): PlanWarning[] {
    const out = this.applyWarnings;
    this.applyWarnings = [];
    return out;
  }

  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- 桌面 init 只有 mkdir，无需区分轻量/整轮
  async init(_opts?: { skipStagingCleanup?: boolean }): Promise<void> {
    await fs.mkdir(path.dirname(this.stateFile), { recursive: true });
    if (!this.quickNotes && !this.skipQuickNotesGuard) {
      const quickDb = path.join(path.dirname(this.stateFile), "..", "quick-notes", "metadata.sqlite3");
      if (await this.exists(quickDb)) throw new Error("DesktopStoreDevice: quick notes store 未注入（拒绝静默跳过小记）");
    }
  }

  private async exists(p: string): Promise<boolean> { try { await fs.stat(p); return true; } catch { return false; } }
  private async readJson<T>(file: string): Promise<T | null> {
    try { return JSON.parse(await fs.readFile(file, "utf8")) as T; } catch { return null; }
  }
  /** 原子写 + fsync（261105 Batch3-C）：tmp → fsync → rename → 目录 fsync（尽力而为）。 */
  private async writeAtomic(file: string, data: string | Uint8Array): Promise<void> {
    const dir = path.dirname(file);
    const tmp = file + ".tmp-" + process.pid + "-" + Date.now();
    let handle: Awaited<ReturnType<typeof fs.open>> | null = null;
    try {
      handle = await fs.open(tmp, "w");
      await handle.writeFile(data);
      await handle.sync();
    } catch (error) {
      if (handle) { try { await handle.close(); } catch { /* 已关闭 */ } }
      try { await fs.rm(tmp, { force: true }); } catch { /* best effort */ }
      throw error;
    }
    await handle.close();
    try {
      await fs.rename(tmp, file);
    } catch (error) {
      try { await fs.rm(tmp, { force: true }); } catch { /* best effort */ }
      throw error;
    }
    if (process.platform !== "win32") {
      try {
        const dirHandle = await fs.open(dir, "r");
        await dirHandle.sync();
        await dirHandle.close();
      } catch { /* 平台/文件系统不支持目录 fsync：best effort */ }
    }
  }

  // ===== E2-4：世界状态编排 = core 单一实现 =====
  async loadState(): Promise<DeviceState | null> { return this.meta.loadState(); }
  /** 单条推送轻量状态（261110）：不扫全库文档/不重算 hash。 */
  async loadQuickPushState(id: string) { return this.meta.loadQuickPushState(id); }
  async saveState(state: DeviceState, previous?: DeviceState): Promise<void> {
    try { await this.meta.saveState(state, previous); }
    finally { this.stagedQuickBodies.clear(); }
  }

  async loadBaseline(): Promise<DeviceBaseline | null> {
    try { return JSON.parse(gunzipSync(await fs.readFile(this.baselineFile)).toString("utf8")) as DeviceBaseline; } catch { return null; }
  }
  /** 261215：首拉渐进中断续拉标记（与移动端 device_state 标记同语义）。 */
  async markPartialPull(targetKey?: string): Promise<void> {
    if (!targetKey) return;
    try { await this.writeAtomic(this.partialPullFile, JSON.stringify({ targetKey })); } catch { /* 续拉优化，不阻断同步 */ }
  }
  async readPartialPull(targetKey?: string): Promise<boolean> {
    if (!targetKey) return false;
    try {
      const saved = JSON.parse(await fs.readFile(this.partialPullFile, "utf8")) as { targetKey?: string };
      if (saved.targetKey === targetKey) return true;
      await this.clearPartialPull();
      return false;
    } catch { return false; }
  }
  async clearPartialPull(): Promise<void> {
    try { await fs.rm(this.partialPullFile, { force: true }); } catch { /* ignore */ }
  }
  async loadTrashRetentionProposal(targetKey: string): Promise<TrashRetentionProposal | undefined> {
    return this.store.settingsRepository.loadTrashRetentionProposal(targetKey);
  }

  async observeTrashRetention(targetKey: string, policy: TrashRetentionPolicy | undefined, attempted?: TrashRetentionProposal): Promise<void> {
    this.store.settingsRepository.observeTrashRetention(targetKey, policy, attempted);
  }

  async pruneExpiredTombstones(cutoffIso: string): Promise<void> {
    const ids = this.store.syncState.listPurgedTombstones()
      .filter((t) => !!t.purgedAt && t.purgedAt < cutoffIso).map((t) => t.id);
    if (ids.length > 0) this.store.syncState.pruneTombstones(ids);
    this.quickNotes?.pruneExpiredPurgedQuickNotes(cutoffIso);
  }

  async retireRestoredTombstones(ids: string[]): Promise<void> {
    if (ids.length > 0) this.store.syncState.pruneTombstones(ids);
  }

  async saveBaseline(baseline: DeviceBaseline): Promise<void> {
    await this.writeAtomic(this.baselineFile, gzipSync(Buffer.from(JSON.stringify(baseline)), { level: 1 }));
    // baseline 只在发布成功后写 ⇒ 这里清 UI dirty；但必须守卫：只清本地 updated_at 仍等于基线快照的行，
    // 同步窗口内改名/移动/恢复的行保持 dirty，避免「标已同步后编辑永远不传」（261107 数据安全）。
    this.store.syncState.markNotesSyncedIfUnchanged(baseline.lake.notes.map((n) => ({ id: n.id, updatedAt: n.updatedAt })), false);
    await this.meta.settlePublishedRestoreOperations(baseline.lake, baseline.quickNotes);
  }

  /**
   * 缺正文清单（261028，内核自愈用）：staging 优先；其余走 Store.readNote 一次读盘。
   * 「真的观察到正文缺失才入队」（事件驱动，正常同步不扫描）。
   */
  async readBody(id: string): Promise<Uint8Array | null> {
    const staged = this.stagedBodies.get(id);
    if (staged) return staged;
    try {
      const doc = this.store.readNote(id);
      if (doc.bodyMissing) {
        this.store.missingBody.markBodyRecoveryPending([id]);
        return null;
      }
      return new TextEncoder().encode(doc.content);
    } catch { return null; }
  }
  async writeBody(id: string, bytes: Uint8Array): Promise<void> { this.stagedBodies.set(id, bytes); }
  async deleteBody(id: string): Promise<void> { this.stagedBodies.delete(id); }
  async writeHistory(id: string, bytes: Uint8Array): Promise<string> {
    try { this.store.historyLifecycle.createHistorySnapshot(id, new TextDecoder().decode(bytes), true); } catch { /* ignore */ }
    return id;
  }
  async archiveBody(id: string, bytes: Uint8Array | null): Promise<void> { if (bytes) await this.writeHistory(id, bytes); }

  // ===== E2-4：资产 IO = core 单一实现（这里只委托）=====
  async listAssets(id: string): Promise<string[]> { return this.assetIo.listAssets(id); }
  async readAsset(id: string, filename: string): Promise<Uint8Array | null> { return this.assetIo.readAsset(id, filename); }
  async writeAsset(id: string, filename: string, bytes: Uint8Array): Promise<void> { return this.assetIo.writeAsset(id, filename, bytes); }
  async deleteAssetsDir(id: string): Promise<void> { return this.assetIo.deleteAssetsDir(id); }
  async listQuickAssets(id: string): Promise<string[]> { return this.assetIo.listQuickAssets(id); }
  async readQuickAsset(id: string, filename: string): Promise<Uint8Array | null> { return this.assetIo.readQuickAsset(id, filename); }
  async writeQuickAsset(id: string, filename: string, bytes: Uint8Array): Promise<void> { return this.assetIo.writeQuickAsset(id, filename, bytes); }
  async deleteQuickAssetsDir(id: string): Promise<void> { return this.assetIo.deleteQuickAssetsDir(id); }

  // ===== 261214「云端已删除·仅本地」与资产域 dirty（回收站语义，见 AGENTS §3#11） =====
  async listCloudDeletedAssets(id: string): Promise<string[]> { return this.store.orphanLifecycle.listCloudDeletedAssets(id); }
  async markAssetsCloudDeleted(id: string, filenames: string[]): Promise<void> { this.store.orphanLifecycle.markAssetsCloudDeleted(id, filenames); }
  async listAssetChanges(space: AssetSpace): Promise<AssetChange[]> {
    return space === "lake" ? this.store.orphanLifecycle.listAssetChanges() : this.quickNotes?.listAssetChanges() ?? [];
  }
  async confirmAssetChanges(space: AssetSpace, entries: AssetChange[]): Promise<void> {
    if (space === "lake") this.store.orphanLifecycle.confirmAssetChanges(entries);
    else this.quickNotes?.confirmAssetChanges(entries);
  }
  async listQuickCloudDeletedAssets(id: string): Promise<string[]> { return this.quickNotes?.listQuickCloudDeletedAssets(id) ?? []; }
  async markQuickAssetsCloudDeleted(id: string, filenames: string[]): Promise<void> { this.quickNotes?.markQuickAssetsCloudDeleted(id, filenames); }
  async listAssetSettled(space: string, id: string): Promise<string[]> { return this.store.orphanLifecycle.listAssetSettled(space, id); }
  async markAssetsSettled(space: string, id: string, filenames: string[]): Promise<void> { this.store.orphanLifecycle.markAssetsSettled(space, id, filenames); }

  async readQuickBody(id: string): Promise<Uint8Array | null> {
    if (!this.quickNotes) return null;
    const file = this.quickNotes.quickNotePathFor(id);
    const staged = this.stagedQuickBodies.get(file);
    if (staged) return staged;
    try { return new Uint8Array(await fs.readFile(file)); } catch { return null; }
  }
  async writeQuickBody(id: string, bytes: Uint8Array): Promise<void> {
    if (!this.quickNotes) throw new Error("quickNotes 未注入");
    this.stagedQuickBodies.set(this.quickNotes.quickNotePathFor(id), bytes);
  }
  async deleteQuickBody(id: string): Promise<void> {
    if (!this.quickNotes) return;
    const file = this.quickNotes.quickNotePathFor(id);
    this.stagedQuickBodies.delete(file);
    try { await fs.unlink(file); } catch { /* 已不存在 */ }
  }

  /** 轻量落盘同步标记：不跑整轮 saveState（不碰正文/脏标记），只清信封标记 + DB cloud_deleted 投影。 */
  async persistSyncMarkers(markers: { remotePurged: string[]; restorePending: string[] }): Promise<void> {
    try { this.store.syncState.applyNotesCloudDeleted(markers.remotePurged); } catch { /* 投影失败不阻断 */ }
    // E3-1 信封化后：必须把标记并进 envelope（spread 旧 JSON + 覆盖顶层键会静默丢标记）。
    const persisted = migratePersisted(await this.readJson<unknown>(this.stateFile));
    if (!persisted) return;
    await this.writeAtomic(this.stateFile, JSON.stringify(mergeSyncMarkers(persisted, markers)));
  }

  /** 单条推送记账：markSynced 同时清 restore_pending_at；按内容 hash 未变才标（I2 守卫）。 */
  async markQuickNoteSynced(id: string, expectedContentHash: string): Promise<void> {
    if (!this.quickNotes) return;
    this.quickNotes.markSyncedIfUnchanged(id, expectedContentHash, false);
  }

  /** 小记冲突归档（261224）：写同一篇小记的历史快照；返回快照 id（engine 写入 sync_conflicts.history_ref）。 */
  async archiveQuickNote(id: string): Promise<string | void> {
    if (!this.quickNotes) return;
    return this.quickNotes.archiveLocalToHistory(id) ?? undefined;
  }

  /** 261105 P1 第 4 项：同步记录账本落库（标题快照已由引擎给；historyRef 由 Store 按最新历史快照补全）。 */
  async recordSyncConflicts(events: readonly SyncConflictEvent[]): Promise<void> {
    this.store.recordSyncConflictEvents(events);
  }
}
