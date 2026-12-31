/**
 * 小记库**门面**（261112 拆分，05 报告 S-3）：装配 + 对外方法名**逐字不变**（IPC 不改）。
 *
 * 模块分工（依赖方向单向，index 在顶层）：
 *   schema.ts        DDL 与一次性迁移（顺序写死）
 *   searchIndex.ts   独立 FTS + 搜索账本（被 save/trash/missing/tags 调用，自己不回调上层）
 *   staging.ts       暂存空间（图片/附件落盘、sidecar、校验、丢弃）
 *   savePipeline.ts  保存/导入落盘（staging→db.transaction→promote 三步在同一函数；启动恢复）
 *   trashLifecycle.ts 删除/回收站/恢复/purge/冲突归档/转换墓碑
 *   tagLinks.ts      标签关系 + 目录合并（关系版本 LWW）
 *   missingBody.ts   缺正文清单与两条恢复路径
 *   context.ts       共享路径/原子写/校验（无状态）
 *
 * 装配顺序（**不要改**，与拆分前构造函数逐行等价）：
 *   db 打开/pragma → migrate → tags/links → 水线自检 → tagService → queries → recoverStagedSaves
 *   → recoverImports → （首次升级）reindexAllSearchTags → ensureSearchIndex
 */
import { readDirtyAssets, recordOrphanRemoval, settleOrphanRemovals, recoverOrphanRemovals, confirmDirtyAssets } from "../assetDirtyStore.js";
import type { AssetChange } from "../../src/core/assetDirty.js";
import Database from "better-sqlite3";
import { createSilentLoggerScopes, type LoggerScopes } from "../../src/core/logger.js";
import fs from "node:fs";
import path from "node:path";
import type { DbLike } from "../dbLike.js";
import type { QuickNoteDocument, QuickNoteImage, QuickNoteImageInput, SaveQuickNoteInput, QuickNoteDeleted } from "../quickNoteTypes.js";
import type { QuickNoteTag } from "../../src/core/quickNoteTags.js";
import { QuickNoteTagsStore, clearTagsPending, readTagsPendingCount } from "../quickNoteTagsStore.js";
import { DocumentTagsService } from "../documentTags.js";
import { QuickNoteTagLinksStore } from "../quickNoteTagLinksStore.js";
import { QuickNoteTagService } from "../quickNoteTagService.js";
import { QuickNotesQueries } from "../quickNotesQueries.js";
import type { QuickNoteListSummary } from "../../src/lib/types.js";
import type { MissingQuickNoteDoc } from "../../src/core/missingBody.js";
import { advanceWaterline, normalizeWaterline } from "../../src/core/syncWaterline.js";
import type { SearchResult } from "../../src/core/searchTypes.js";
import { HISTORY_SNAPSHOT_PROTECT_DAYS } from "../../src/core/s3v3DeviceStore.js";

import { assetDirOf, itemPathOf, nowIso, quickImageUrlOf, stagingDirOf, type QuickNotePaths } from "./context.js";
import { quickNoteSummary, validateQuickNoteContent } from "../quickNoteModel.js";
import { reconcileQuickOrphans } from "./orphans.js";
import { protectedBodyAssetRefs } from "../../src/core/assetNaming.js";
import { migrateQuickNotesSchema } from "./schema.js";
// 261122 大统一迁移包：桌面导入手机快照时要对灌库跑同一份小记 schema（portable 层只允许依赖
// domain ⇒ 从门面 quickNotes.ts 走到这里；schema 实现仍是 schema.ts 单一来源）。
export { migrateQuickNotesSchema } from "./schema.js";
import {
  ensureQuickNoteSearchIndex,
  rebuildQuickNoteSearchIndex,
  reindexAllQuickNoteSearchTags,
  reindexQuickNoteSearchTagsForTags,
  searchQuickNotes,
  searchQuickNotesPhrase,
  type QuickNoteSearchDeps,
} from "./searchIndex.js";
import type { QuickNoteBodySearchHit } from "../../src/core/quickNoteSearch.js";
import { discardDraft, discardStagedImage, stageFile, stageImage } from "./staging.js";
import { createQuickNote, createQuickNoteFromContent, importRemoteQuickNote, recoverImports, recoverStagedSaves, removeUnsyncedQuickNote, updateQuickNote, type LocalQuickNotePreparation, type QuickNoteSaveDeps } from "./savePipeline.js";
import {
  beginConversion,
  deleteQuickNote,
  deletedRecord,
  finalizeConversion,
  hasDeleted,
  listAllDeleted,
  listCloudDeletedQuickNoteIds,
  listDeferredDeletedForSync,
  listDeletedForSync,
  listQuickNoteTrash,
  listRestorePendingQuickNoteIds,
  markConversionTargetCreated,
  markQuickNoteTrashCloudDeleted,
  markTargetNotesSynced,
  pendingConversion,
  purgeOrphanQuickNote,
  purgeQuickNote,
  readTrashQuickNote,
  recoverConversions,
  rememberDeleted,
  restoreQuickNote,
  revokeLocalDeletion,
  type QuickNoteTrashDeps,
} from "./trashLifecycle.js";
import {
  applyRemoteQuickNoteTagLinks,
  cleanupQuickTagLinks,
  listQuickNoteTagIds,
  mergeQuickTags,
  reindexSearchForNoteIds,
  setQuickNoteTags,
  type QuickNoteTagLinkDeps,
} from "./tagLinks.js";
import {
  applyRecoveredQuickNoteFromCloud,
  listMissingQuickNotes,
  purgeMissingQuickNote,
  recoverQuickNoteFromText,
  type QuickNoteMissingBodyDeps,
} from "./missingBody.js";
import {
  cleanupQuickNoteHistory,
  deleteQuickNoteHistory,
  deleteQuickNoteHistoryForNote,
  listQuickNoteHistory,
  listQuickNoteHistoryRefs,
  previewQuickNoteHistory,
  recordQuickNoteHistorySnapshot,
  restoreQuickNoteHistory,
  type QuickNoteHistoryDeps,
} from "./history.js";

export { QUICK_NOTE_VERSION, MAX_QUICK_NOTE_TEXT_LENGTH } from "../quickNoteModel.js";
export type { QuickNoteContent, QuickNoteConversion, QuickNoteDeleted, QuickNoteDocument, QuickNoteImage, QuickNoteImageInput, QuickNoteSummary, SaveQuickNoteInput } from "../quickNoteTypes.js";
export type { StoredQuickNoteContent } from "../quickNoteModel.js";
export { MAX_IMAGE_BYTES as MAX_QUICK_NOTE_IMAGE_BYTES } from "../../src/core/storeLimits.js";
export { MAX_ATTACHMENT_BYTES as MAX_QUICK_NOTE_ATTACHMENT_BYTES } from "../../src/core/storeLimits.js";

/**
 * 小记的本地数据空间。它不读取或写入既有 metadata.sqlite3 / notes / note-assets，
 * 唯一跨空间动作由 main.ts 的转换协调器通过 conversion journal 显式编排。
 */
export class QuickNotesStore {
  private db: DbLike;
  /** 261107：供标签存储迁移/接线使用；不要用于绕过 store 的领域方法。 */
  get databaseHandle(): Database.Database { return this.db as Database.Database; }
  private paths: QuickNotePaths;
  private queries: QuickNotesQueries;
  /** 标签目录子系统（独立表；不认识小记）。 */
  readonly tags: QuickNoteTagsStore;
  /** 小记 ↔ 标签关联（唯一关系真相）。 */
  readonly links: QuickNoteTagLinksStore;
  readonly documentTags: DocumentTagsService;
  /** 唯一同时接触两个子系统的协调层。 */
  readonly tagService: QuickNoteTagService;
  /** V5 Phase 2：日志注入点（桌面默认 = electron-log，由 main.ts 装配；v3 适配器经此读取） */
  readonly logScopes: LoggerScopes;

  // 拆分后的窄依赖（构造一次、只读复用；不要在方法里临时 new）
  private readonly searchDeps!: QuickNoteSearchDeps;
  private readonly tagLinkDeps!: QuickNoteTagLinkDeps;
  private readonly saveDeps!: QuickNoteSaveDeps;
  private readonly trashDeps!: QuickNoteTrashDeps;
  private readonly missingDeps!: QuickNoteMissingBodyDeps;
  private readonly historyDeps!: QuickNoteHistoryDeps;
  /** v3 事实：上一轮成功同步的云端小记 id 集合（「缺小记 · 可云恢复」判据；desktopSync 成功后回填）。 */
  private remoteQuickNoteIds = new Set<string>();

  constructor(workspaceRoot: string, logScopes: LoggerScopes = createSilentLoggerScopes()) {
    this.logScopes = logScopes;
    const root = path.join(workspaceRoot, "quick-notes");
    const itemsDir = path.join(root, "items");
    const assetsDir = path.join(root, "assets");
    const stagingDir = path.join(root, "staging");
    this.paths = { root, itemsDir, assetsDir, stagingDir };
    fs.mkdirSync(itemsDir, { recursive: true });
    fs.mkdirSync(assetsDir, { recursive: true });
    fs.mkdirSync(stagingDir, { recursive: true });
    this.db = new Database(path.join(root, "metadata.sqlite3"));
    this.db.pragma("journal_mode = WAL");
    this.db.pragma("foreign_keys = ON");
    migrateQuickNotesSchema(this.db);
    this.tags = new QuickNoteTagsStore(this.db);
    this.links = new QuickNoteTagLinksStore(this.db);
    this.documentTags = new DocumentTagsService(this.db);
    // P1-3 启动自检：历史库可能已写入未来水线（时钟前跳）⇒ 归一后回写一次。
    try { this.repairTombstonesWaterline(); } catch { /* 自检失败不阻断启动 */ }
    // tagService 的回调闭包捕获 this（不在此刻调用），所以可以先建；随后 queries 与各窄依赖就绪。
    this.tagService = new QuickNoteTagService(this.db, this.tags, this.links, this.documentTags, (tagIds, noteIds) => {
      if (tagIds.length > 0) reindexQuickNoteSearchTagsForTags(this.searchDeps, tagIds);
      // 关联已被删掉（删除标签/合并源标签）的场景：按小记 id 重刷，否则 FTS 里会残留旧标签词。
      if (noteIds && noteIds.length > 0) reindexSearchForNoteIds(this.tagLinkDeps, noteIds);
    });
    this.queries = new QuickNotesQueries({
      db: this.db,
      itemPath: (id) => itemPathOf(this.paths, id),
      imageUrl: (noteId, filename) => quickImageUrlOf(noteId, filename),
      listTags: () => this.tags.list(),
      tagIds: (id) => this.links.listFor(id),
      allTagIds: () => this.links.listAll(),
    });
    this.searchDeps = { db: this.db, queries: this.queries, tags: this.tags, links: this.links };
    this.tagLinkDeps = { db: this.db, tags: this.tags, links: this.links, tagService: this.tagService, search: this.searchDeps };
    this.saveDeps = { db: this.db, paths: this.paths, queries: this.queries, search: this.searchDeps };
    this.trashDeps = { db: this.db, paths: this.paths, queries: this.queries, links: this.links, search: this.searchDeps };
    this.missingDeps = { db: this.db, paths: this.paths, queries: this.queries, tags: this.tags, tagService: this.tagService, search: this.searchDeps };
    this.historyDeps = { db: this.db, paths: this.paths, queries: this.queries, search: this.searchDeps };
    recoverStagedSaves(this.saveDeps);
    recoverImports(this.saveDeps);
    // 261214：列表 MIME 投影回填（一次性）——历史行从未写过 asset_mimes 时从正文补齐，
    // 之后列表不再依赖 quick_note_assets（为删表铺路）。
    try { this.backfillAssetMimes(); } catch { /* 回填失败不阻断启动（下次再试） */ }
    // 261024(B) 首次升级：标签已移出正文，旧 FTS 账本里的标签词失去来源 ⇒ 重建一次小记索引。
    if (this.links.schemaCreated) this.reindexAllSearchTags();
    this.ensureSearchIndex();
  }

  /**
   * 261106 批量操作：把一批小记写动作放进**单个事务**（嵌套调用由 better-sqlite3 走 SAVEPOINT）。
   * 用途 = `batch_notes`（space=quickNotes）的"先全部校验、再一次性落地，异常整批回滚"。
   */
  batchTransaction<T>(fn: () => T): T {
    return this.db.transaction(() => fn())() as T;
  }

  /** A1 一致性 DB 快照：VACUUM INTO 单文件（无 WAL 依赖、可独立打开）。目标必须不存在。 */
  backupDatabaseTo(targetPath: string): void {
    const escaped = targetPath.replace(/'/g, "''");
    this.db.exec(`VACUUM INTO '${escaped}'`);
  }

  // ===== 读（投影 / 文档 / 计数） =====

  /**
   * 单条小记的同步行（261110 单条推送提速）：只读 DB 行 + 标签关系，不读正文、不扫其它小记。
   */
  getQuickNoteSyncRow(id: string): {
    id: string; createdAt: string; updatedAt: string; contentHash: string; isConflict: boolean;
    tagIds: string[]; tagsUpdatedAt: string | null; cloudDeleted?: boolean; deletedAt?: string; restoreOperation?: string;
  } | null {
    const row = this.db.prepare("SELECT id,created_at,updated_at,content_hash,is_conflict,cloud_deleted,deleted_at,restore_pending_at FROM quick_notes WHERE id=?").get(id) as
      { id: string; created_at: string; updated_at: string; content_hash: string; is_conflict: number; cloud_deleted?: number; deleted_at?: string | null; restore_pending_at?: string | null } | undefined;
    if (!row) return null;
    return {
      id: row.id, createdAt: row.created_at, updatedAt: row.updated_at, contentHash: row.content_hash,
      isConflict: Number(row.is_conflict) === 1,
      tagIds: [...this.listQuickNoteTagIds(row.id)].toSorted(),
      tagsUpdatedAt: this.links.tagsUpdatedAt(row.id),
      ...(Number(row.cloud_deleted) === 1 ? { cloudDeleted: true } : {}),
      ...(row.deleted_at ? { deletedAt: row.deleted_at } : {}),
      ...(row.restore_pending_at ? { restoreOperation: row.restore_pending_at } : {}),
    };
  }

  /** 单条存在性（只读 DB 行，**不读正文**）：单条推送的 fail-fast，避免为"不存在"多读一次正文。 */
  hasQuickNote(id: string): boolean {
    return !!this.db.prepare("SELECT 1 FROM quick_notes WHERE id=?").get(id);
  }

  /**
   * DT-05：列表只回投影（**不读 .qnote 正文**）——2 万小记时 body 是最大的一块 IPC payload。
   * 正文/资源在打开单条时走 readQuickNote；列表只读 DB 行 + 关联表 + 资源 mime。
   */
  listQuickNotes(): QuickNoteListSummary[] {
    const rows = this.db.prepare(
      "SELECT id, created_at, updated_at, preview_text, image_count, content_hash, is_dirty, is_conflict, asset_mimes " +
      "FROM quick_notes ORDER BY created_at DESC"
    ).all() as Array<{ id: string; created_at: string; updated_at: string; preview_text: string; image_count: number; content_hash: string; is_dirty: number; is_conflict: number; asset_mimes: string | null }>;
    const tagNames = this.tags.nameById();
    const links = this.links.listAll();
    // 261214：列表 MIME 只读投影列（保存/恢复/导入时写入，启动时回填历史行）。
    const assetMimeTypes = new Map<string, string[]>();
    for (const row of rows) {
      if (!row.asset_mimes) continue;
      try { assetMimeTypes.set(row.id, (JSON.parse(row.asset_mimes) as unknown[]).filter((m): m is string => typeof m === "string")); } catch { /* 坏值按无图处理 */ }
    }
    return rows.map((row) => {
      const tagIds = links.get(row.id) ?? [];
      return {
        id: row.id,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
        previewText: row.preview_text,
        imageCount: row.image_count,
        contentHash: row.content_hash,
        syncState: row.is_dirty ? "local" as const : "synced" as const,
        isConflict: !!row.is_conflict,
        tagIds: tagIds.filter((id) => tagNames.has(id)),
        tags: tagIds.filter((id) => tagNames.has(id)).map((id) => tagNames.get(id)!),
        assetMimeTypes: assetMimeTypes.get(row.id) ?? [],
      };
    });
  }

  /** 同步/搜索索引重建需要完整文档（正文 + 资源 URL）；**不要**把它接回列表 IPC。 */
  listQuickNoteDocuments(): QuickNoteDocument[] {
    return this.queries.list();
  }

  /** 关于页概览用：小记条数（独立库；小记无软删列，删除走 quick_note_deleted）。 */
  countQuickNotes(): number {
    return (this.db.prepare("SELECT COUNT(*) AS c FROM quick_notes").get() as { c: number }).c;
  }

  readQuickNote(id: string): QuickNoteDocument {
    return this.queries.read(id);
  }

  // ===== 标签关系（委托 tagLinks） =====

  listQuickNoteTagIds(noteId: string): string[] { return listQuickNoteTagIds(this.tagLinkDeps, noteId); }
  setQuickNoteTags(noteId: string, tagIds: readonly string[]): string[] { return setQuickNoteTags(this.tagLinkDeps, noteId, tagIds); }
  applyRemoteQuickNoteTagLinks(noteId: string, tagIds: readonly string[], tagsUpdatedAt: string): boolean {
    return applyRemoteQuickNoteTagLinks(this.tagLinkDeps, noteId, tagIds, tagsUpdatedAt);
  }
  mergeQuickTags(tags: readonly QuickNoteTag[], removedIds: readonly string[] = []): void {
    mergeQuickTags(this.tagLinkDeps, tags, removedIds);
  }

  /** 261214：收敛小记关系（清掉指向不存在标签的孤儿 id）。 */
  cleanupOrphanQuickTagLinks(validTagIds: ReadonlySet<string>): void {
    cleanupQuickTagLinks(this.tagLinkDeps, validTagIds);
  }
  reindexSearchForNoteIds(noteIds: readonly string[]): void { reindexSearchForNoteIds(this.tagLinkDeps, noteIds); }

  // ===== 缺正文（委托 missingBody） =====

  listMissingQuickNotes(options: { cloudConfigured: boolean }): MissingQuickNoteDoc[] {
    // 「可云恢复」判据 = v3 事实（上一轮成功同步的云端小记集合，desktopSync → markRemoteQuickNoteIds；
    // 与文档侧 store.markRemoteNoteIds / 移动端 cloudIds 同口径，Del-6：sync_base 账本已删）。
    return listMissingQuickNotes(this.missingDeps, { ...options, remoteQuickNoteIds: this.remoteQuickNoteIds });
  }
  /** v3 同步成功后回填：这批小记在云端有副本（缺正文时可尝试从云端拉回）。内存态，重启后由下一次同步回填。 */
  markRemoteQuickNoteIds(ids: string[]): void {
    this.remoteQuickNoteIds = new Set(ids);
  }
  recoverQuickNoteFromText(id: string): QuickNoteDocument { return recoverQuickNoteFromText(this.missingDeps, id); }
  applyRecoveredQuickNoteFromCloud(id: string, rawContent: unknown, options: { updatedAt: string }): QuickNoteDocument {
    return applyRecoveredQuickNoteFromCloud(this.missingDeps, id, rawContent, options);
  }
  purgeMissingQuickNote(id: string): void { purgeMissingQuickNote(this.missingDeps, id); }

  // ===== 搜索（委托 searchIndex） =====

  search(query: string, limit = 20): Array<SearchResult & { kind: "quick-note" }> {
    return searchQuickNotes(this.searchDeps, query, limit);
  }
  /** Q6b：空间内正文搜索（整条查询按短语匹配；只回 id + snippet，渲染层自行高亮/合并）。 */
  searchPhrase(query: string, limit = 20): QuickNoteBodySearchHit[] {
    return searchQuickNotesPhrase(this.searchDeps, query, limit).map(({ id, snippet }) => ({ id, snippet }));
  }
  rebuildSearchIndex(): void { rebuildQuickNoteSearchIndex(this.searchDeps); }
  ensureSearchIndex(): void { ensureQuickNoteSearchIndex(this.searchDeps); }
  reindexSearchTagsForTags(tagIds: readonly string[]): void { reindexQuickNoteSearchTagsForTags(this.searchDeps, tagIds); }
  reindexAllSearchTags(): void { reindexAllQuickNoteSearchTags(this.searchDeps); }

  // ===== 暂存（委托 staging） =====

  async stageImage(draftId: string, input: QuickNoteImageInput): Promise<QuickNoteImage> {
    return stageImage({ paths: this.paths }, draftId, input);
  }
  stageFile(draftId: string, input: QuickNoteImageInput): QuickNoteImage {
    return stageFile({ paths: this.paths }, draftId, input);
  }
  discardDraft(draftId: string): void { discardDraft({ paths: this.paths }, draftId); }
  discardStagedImage(draftId: string, assetId: string): void { discardStagedImage({ paths: this.paths }, draftId, assetId); }

  // ===== 保存/导入（委托 savePipeline） =====

  createQuickNote(input: SaveQuickNoteInput): QuickNoteDocument { return createQuickNote(this.saveDeps, input); }
  updateQuickNote(id: string, input: SaveQuickNoteInput): QuickNoteDocument { return updateQuickNote(this.saveDeps, id, input); }
  importRemoteQuickNote(
    item: { id: string; createdAt: string; updatedAt: string; contentHash: string; isConflict: boolean },
    contentBytes: Buffer,
    assets: { filename: string; bytes: Buffer }[],
  ): void {
    importRemoteQuickNote(this.saveDeps, item, contentBytes, assets);
  }
  /** 本地转换（日记→小记）：逐件暂存资产后创建一条待上传小记（journal 原子）。 */
  createQuickNoteFromContent(input: { id: string; prepare: LocalQuickNotePreparation }): QuickNoteDocument {
    createQuickNoteFromContent(this.saveDeps, input);
    return this.readQuickNote(input.id);
  }
  /** 仅转换回滚用：删除刚创建、尚未同步的小记（不写墓碑）。 */
  removeUnsyncedQuickNote(id: string): void { removeUnsyncedQuickNote(this.saveDeps, id); }

  // ===== 删除/回收站/转换（委托 trashLifecycle） =====

  deleteQuickNote(id: string, trashedAt?: string): void { deleteQuickNote(this.trashDeps, id, trashedAt); }
  listQuickNoteTrash(): Array<{ id: string; createdAt: string; updatedAt: string; deletedAt: string; cloudDeleted?: boolean; previewText: string }> {
    return listQuickNoteTrash(this.trashDeps);
  }
  /** 回收站条目只读预览（261124）：行已离开 quick_notes ⇒ 不能走 readQuickNote；按墓碑 + 保留的正文文件读回。 */
  readTrashQuickNote(id: string): QuickNoteDocument { return readTrashQuickNote(this.trashDeps, id); }
  markQuickNoteTrashCloudDeleted(ids: readonly string[]): void { markQuickNoteTrashCloudDeleted(this.trashDeps, ids); }
  listCloudDeletedQuickNoteIds(): string[] { return listCloudDeletedQuickNoteIds(this.trashDeps); }
  listQuickRestoreOperations(): Map<string, string> {
    const rows = this.db.prepare("SELECT id,restore_pending_at FROM quick_notes WHERE restore_pending_at IS NOT NULL").all() as Array<{ id: string; restore_pending_at: string }>;
    return new Map(rows.map((row) => [row.id, row.restore_pending_at]));
  }
  clearQuickRestoreOperation(id: string, operation: string, contentHash: string): void {
    this.db.prepare("UPDATE quick_notes SET restore_pending_at=NULL,is_dirty=CASE WHEN content_hash=? THEN 0 ELSE is_dirty END WHERE id=? AND restore_pending_at=?").run(contentHash, id, operation);
  }
  listRestorePendingQuickNoteIds(): string[] { return listRestorePendingQuickNoteIds(this.trashDeps); }
  restoreQuickNote(id: string): QuickNoteDocument { return restoreQuickNote(this.trashDeps, id); }
  revokeLocalDeletion(id: string): void { revokeLocalDeletion(this.trashDeps, id); }
  purgeQuickNote(id: string): void {
    purgeQuickNote(this.trashDeps, id);
    deleteQuickNoteHistoryForNote(this.historyDeps, id);
  }

  emptyTrash(confirmedIds?: readonly string[]): { purged: number; skipped: number } {
    // 只清理可恢复的回收站条目，转换记录与已发布墓碑仍给同步引擎使用。
    const confirmed = confirmedIds ? new Set(confirmedIds) : null;
    let purged = 0;
    let skipped = 0;
    for (const item of this.listQuickNoteTrash()) {
      if (confirmed && !confirmed.has(item.id)) continue;
      try {
        this.purgeQuickNote(item.id);
        purged += 1;
      } catch (error) {
        console.warn("[quick-notes] 清空小记回收站跳过条目:", item.id, error);
        skipped += 1;
      }
    }
    return { purged, skipped };
  }
  /**
   * 261224：小记冲突归档 = 同一篇小记的历史快照（不再复制新 id 到小记回收站）。
   * 返回历史快照 id 字符串（引擎拿它写 sync_conflicts.history_ref）；正文缺失返回 null。
   */
  archiveLocalToHistory(id: string): string | null {
    const snapshotId = recordQuickNoteHistorySnapshot(this.historyDeps, id, { protectedDays: HISTORY_SNAPSHOT_PROTECT_DAYS });
    return snapshotId == null ? null : String(snapshotId);
  }
  listQuickNoteHistory(noteId: string) { return listQuickNoteHistory(this.historyDeps, noteId); }
  previewQuickNoteHistory(historyId: number) { return previewQuickNoteHistory(this.historyDeps, historyId); }
  restoreQuickNoteHistory(historyId: number): string { return restoreQuickNoteHistory(this.historyDeps, historyId); }
  deleteQuickNoteHistory(historyId: number): void { deleteQuickNoteHistory(this.historyDeps, historyId); }
  cleanupQuickNoteHistory(settings: { maxSnapshots: number; retentionDays: number }) { return cleanupQuickNoteHistory(this.historyDeps, settings); }
  /** 261228：设置页历史统计要包含小记历史快照（与 cleanup_history 的合并口径一致）。 */
  quickHistoryStats(): { snapshotCount: number; totalBytes: number } {
    const row = this.db.prepare("SELECT COUNT(*) AS c, COALESCE(SUM(size),0) AS bytes FROM quick_note_history").get() as { c: number; bytes: number };
    return { snapshotCount: row.c, totalBytes: row.bytes };
  }
  listQuickNoteHistoryRefs(noteId: string): Set<string> { return listQuickNoteHistoryRefs(this.historyDeps, noteId); }
  purgeOrphanQuickNote(id: string): void { purgeOrphanQuickNote(this.trashDeps, id); }

  /** 同步安全窗口淘汰：早于 cutoff 的已彻底删除小记墓碑从本地账本删除（不删正文/快照——已无）。 */
  pruneExpiredPurgedQuickNotes(cutoffIso: string): number {
    const res = this.db.prepare("DELETE FROM quick_note_deleted WHERE purged_at IS NOT NULL AND purged_at < ?").run(cutoffIso) as { changes?: number };
    return Number(res?.changes ?? 0);
  }
  rememberDeleted(item: { id: string; createdAt: string; updatedAt: string; deletedAt: string }): void {
    rememberDeleted(this.trashDeps, item);
  }
  beginConversion(sourceQuickNoteId: string, targetNoteId: string, targetNotebookId: string): QuickNoteDocument {
    return beginConversion(this.trashDeps, sourceQuickNoteId, targetNoteId, targetNotebookId);
  }
  markConversionTargetCreated(sourceQuickNoteId: string): void { markConversionTargetCreated(this.trashDeps, sourceQuickNoteId); }
  finalizeConversion(sourceQuickNoteId: string): void { finalizeConversion(this.trashDeps, sourceQuickNoteId); }
  pendingConversion(sourceQuickNoteId: string): ReturnType<typeof pendingConversion> { return pendingConversion(this.trashDeps, sourceQuickNoteId); }
  recoverConversions(noteExists: (noteId: string) => boolean, cleanupUntrackedTarget: (noteId: string) => void): void {
    recoverConversions(this.trashDeps, noteExists, cleanupUntrackedTarget);
  }
  markTargetNotesSynced(noteIds?: Set<string>): void { markTargetNotesSynced(this.trashDeps, noteIds); }

  // ===== 同步适配（水线 / 基线 / 标记 / 列表）：薄 DB 封装留在这里 =====

  getPendingSyncSummary(): { items: number; resources: number; tags: number } {
    const row = this.db.prepare("SELECT COUNT(*) AS items, COALESCE(SUM(image_count), 0) AS resources FROM quick_notes WHERE is_dirty=1").get() as { items: number; resources: number };
    // 墓碑计数只算「可发布且晚于成功同步水线」的（Del-6：deleted_at > waterline，替代逐行 published_at）
    const deleted = this.db.prepare("SELECT COUNT(*) AS items FROM quick_note_deleted WHERE ready_to_sync=1 AND deleted_at > ?").get(this.getTombstonesWaterline()) as { items: number };
    return { items: row.items + deleted.items, resources: row.resources, tags: readTagsPendingCount(this.db) };
  }

  /** 261204：成功同步后清零标签变动计数（与墓碑水线同刻）。 */
  clearTagsPending(): void { clearTagsPending(this.db); }

  /** 成功同步后推进小记墓碑水线（P1-3：单调 + 夹到 now，永不写未来值）。 */
  markTombstonesWaterline(at: string = nowIso()): void {
    const next = advanceWaterline(this.getTombstonesWaterline(), at);
    this.db.prepare("INSERT INTO device_state(key,value) VALUES('quick_tombstones_published_at',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(next);
  }
  /** 小记墓碑水线读取（P1-3：非法/未来值回退 "0"，避免删除永不传播）。 */
  getTombstonesWaterline(): string {
    const row = this.db.prepare("SELECT value FROM device_state WHERE key='quick_tombstones_published_at'").get() as { value: string } | undefined;
    return normalizeWaterline(row?.value ?? "0");
  }
  /** 启动自检（P1-3）：历史库若已写入未来水线，归一后回写一次（幂等）。 */
  repairTombstonesWaterline(): void {
    const row = this.db.prepare("SELECT value FROM device_state WHERE key='quick_tombstones_published_at'").get() as { value: string } | undefined;
    const normalized = normalizeWaterline(row?.value ?? "0");
    if (!row || row.value === normalized) return;
    this.db.prepare("UPDATE device_state SET value=? WHERE key='quick_tombstones_published_at'").run(normalized);
  }
  listQuickNotesForSync(): QuickNoteDocument[] { return this.queries.listForSync(); }
  /** 正文文件缺失的行 id（同步侧自愈用）。 */
  listMissingQuickNoteIds(): string[] { return this.queries.listMissingItemIds(); }
  quickNotePathFor(id: string): string { return itemPathOf(this.paths, id); }
  quickNoteAssetsPathFor(id: string): string { return assetDirOf(this.paths, id); }
  /** 小记编辑暂存目录（quick-notes/staging/{draftId}；draftId = 编辑器 ownerId）。 */
  quickNoteStagingPathFor(draftId: string): string { return stagingDirOf(this.paths, draftId); }

  /** 261214：把历史小记的 MIME 投影从正文补齐（只补 NULL 行；正文缺失/损坏保持 NULL 下次再试）。 */
  private backfillAssetMimes(): void {
    const rows = this.db.prepare("SELECT id FROM quick_notes WHERE asset_mimes IS NULL").all() as Array<{ id: string }>;
    if (rows.length === 0) return;
    const update = this.db.prepare("UPDATE quick_notes SET asset_mimes=? WHERE id=?");
    const tx = this.db.transaction(() => {
      for (const row of rows) {
        try {
          const raw = JSON.parse(fs.readFileSync(itemPathOf(this.paths, row.id), "utf8")) as { images?: Array<{ mimeType?: unknown }> };
          const mimes = [...new Set((raw.images ?? []).map((i) => i.mimeType).filter((m): m is string => typeof m === "string"))];
          update.run(JSON.stringify(mimes), row.id);
        } catch { /* 正文缺失/损坏：保持 NULL */ }
      }
    });
    tx();
  }

  // ===== 261214：小记「孤儿资产」= 磁盘上有、但正文资源清单（quick_note_assets）已不引用的文件 =====
  // 背景：保存时 quick_note_assets 由正文重建，被删掉的图片**行没了、文件还在** ⇒ 声明按目录全量
  // 继续带着它，云端永不释放，资源页也看不到（orphan_assets 只覆盖文档 note-assets）。
  // 这里只做「列 + 清」；清理后标 quick_assets_dirty，让该条小记下次发布时把声明收窄。

  /** 261214：列出小记孤儿（读取时对账；正文读不到的条目不猜，保留旧行）。
   *  261228：对账保留「缺失」行（keepMissingRows），并回传 fileMissing（与文档资源页同口径）。 */
  listOrphanQuickAssets(): Array<{ noteId: string; filename: string; size: number; mimeType: string; previewText: string; detectedAt: string; noteUpdatedAt: string; cloudDeleted: boolean; fileMissing: boolean }> {
    const notes = this.db.prepare("SELECT id FROM quick_notes").all() as Array<{ id: string }>;
    for (const note of notes) {
      let referenced: Set<string>;
      try {
        const raw = JSON.parse(fs.readFileSync(itemPathOf(this.paths, note.id), "utf8")) as { images?: Array<{ filename?: unknown }> };
        referenced = new Set((raw.images ?? []).map((i) => i.filename).filter((f): f is string => typeof f === "string"));
      } catch { continue; }
      this.reconcileQuickOrphans(note.id, referenced, { keepMissingRows: true });
    }
    const rows = this.db.prepare(
      "SELECT o.note_id AS noteId, o.filename, o.size, o.mime_type AS mimeType, o.detected_at AS detectedAt, o.cloud_deleted_at AS cloudDeletedAt, n.preview_text AS previewText, n.updated_at AS noteUpdatedAt " +
      "FROM quick_orphan_assets o JOIN quick_notes n ON n.id = o.note_id ORDER BY o.detected_at DESC",
    ).all() as Array<{ noteId: string; filename: string; size: number; mimeType: string; detectedAt: string; cloudDeletedAt: string | null; previewText: string | null; noteUpdatedAt: string }>;
    return rows.map((r) => ({
      noteId: r.noteId, filename: r.filename, size: r.size, mimeType: r.mimeType,
      // 261214：资源页标题用统一摘要（30 字），不再显示整段 preview_text。
      previewText: quickNoteSummary(r.previewText ?? ""), detectedAt: r.detectedAt, noteUpdatedAt: r.noteUpdatedAt, cloudDeleted: r.cloudDeletedAt != null,
      fileMissing: !fs.existsSync(path.join(assetDirOf(this.paths, r.noteId), r.filename)),
    }));
  }

  /** 保存/导入/恢复后对账（引用集来自正文 images[]）——与文档 detectOrphans 同一套语义。 */
  reconcileQuickOrphans(noteId: string, referenced: Iterable<string>, options?: { keepMissingRows?: boolean }): void {
    reconcileQuickOrphans(this.db, this.paths, noteId, referenced, options);
  }

  /** 清理小记孤儿文件（只删「正文不再引用」的磁盘文件）；删前再读正文复核，删完删行并标 dirty。 */
  cleanQuickAssets(noteId?: string, filenames?: string[]): { count: number; freedBytes: number } {
    const targets = this.listOrphanQuickAssets().filter((o) =>
      (!noteId || o.noteId === noteId) && (!filenames || filenames.includes(o.filename)));
    let count = 0;
    let freed = 0;
    const names = new Map<string, string[]>();
    for (const t of targets) {
      const files = names.get(t.noteId);
      if (files) files.push(t.filename);
      else names.set(t.noteId, [t.filename]);
    }
    const refsByNote = new Map<string, Set<string>>();
    for (const [id, files] of names) {
      try {
        const content = validateQuickNoteContent(JSON.parse(fs.readFileSync(itemPathOf(this.paths, id), "utf8")));
        const refs = protectedBodyAssetRefs(content.body, files);
        for (const image of content.images) refs.add(image.filename);
        for (const name of this.listQuickNoteHistoryRefs(id)) refs.add(name);
        refsByNote.set(id, refs);
      } catch { /* 正文不可核对，整条小记的文件保留。 */ }
    }
    for (const t of targets) {
      const refs = refsByNote.get(t.noteId);
      if (!refs || refs.has(t.filename)) continue;
      try {
        recordOrphanRemoval(this.db, "quickNotes", t.noteId, t.filename);
        const full = path.join(assetDirOf(this.paths, t.noteId), t.filename);
        let size = 0;
        // 261228：文件已不在（「缺失」行）也要能清掉登记；存在时删文件并计入释放字节。
        if (fs.existsSync(full)) {
          const st = fs.statSync(full);
          if (st.isFile()) { size = st.size; fs.unlinkSync(full); }
        }
        settleOrphanRemovals(this.db, "quickNotes", t.noteId, [t.filename]);
        freed += size;
        count += 1;
      } catch { /* 删不掉：下次再列出来 */ }
    }
    return { count, freedBytes: freed };
  }

  // ===== 261214：「云端已删除·仅本地」（与文档同语义）：标记落在 quick_orphan_assets.cloud_deleted_at =====
  // 判据由 core applyAssets 给出（base 声明有、当前云端没有、本机仍有）；这些文件永不进声明、永不 PUT。

  listQuickCloudDeletedAssets(id: string): string[] {
    const rows = this.db.prepare("SELECT filename FROM quick_orphan_assets WHERE note_id=? AND cloud_deleted_at IS NOT NULL").all(id) as Array<{ filename: string }>;
    return rows.map((r) => r.filename);
  }

  /** 登记「云端已删除·仅本地」（只标记已存在的孤儿行）。 */
  markQuickAssetsCloudDeleted(id: string, filenames: string[]): void {
    if (filenames.length === 0) return;
    const stmt = this.db.prepare("UPDATE quick_orphan_assets SET cloud_deleted_at=datetime('now') WHERE note_id=? AND filename=? AND cloud_deleted_at IS NULL");
    this.db.transaction(() => { for (const f of filenames) stmt.run(id, f); })();
  }

  /** 正文重新引用 ⇒ 清标记（恢复上传）。 */
  clearQuickCloudDeleted(id: string, filenames: string[]): void {
    if (filenames.length === 0) return;
    const stmt = this.db.prepare("UPDATE quick_orphan_assets SET cloud_deleted_at=NULL WHERE note_id=? AND filename=?");
    this.db.transaction(() => { for (const f of filenames) stmt.run(id, f); })();
  }

  /** 资产域 dirty（设备本地，不进 wire）：下次同步重发该条小记的资产声明。 */
  listAssetChanges() {
    recoverOrphanRemovals(this.db, "quickNotes", (id, name) => path.join(assetDirOf(this.paths, id), name));
    return readDirtyAssets(this.db, "quickNotes");
  }

  confirmAssetChanges(entries: AssetChange[]) { confirmDirtyAssets(this.db, "quickNotes", entries); }

  markSynced(id: string): void {
    // restore_pending_at 一并清除：恢复已生效后残留标记会让本设备永远 local-wins（墓碑永胜被破坏）。
    this.db.prepare("UPDATE quick_notes SET is_dirty=0, restore_pending_at=NULL WHERE id=?").run(id);
  }

  /**
   * 记账快照保护（I2，见 src/core/maintenancePolicy）：仅当本地当前 content_hash 仍等于 expectedContentHash
   * （= 同步期间未被编辑）才标 synced；否则保持 local，下轮重传。
   * 对齐 Lake 侧的 markSyncedIfUnchanged 与移动端同名实现。
   */
  markSyncedIfUnchanged(id: string, expectedContentHash: string, clearRestorePending = true): void {
    const row = this.db.prepare("SELECT content_hash FROM quick_notes WHERE id=?").get(id) as { content_hash: string } | undefined;
    if (!row) return;
    if (row.content_hash !== expectedContentHash) return;
    if (clearRestorePending) this.markSynced(id);
    else this.db.prepare("UPDATE quick_notes SET is_dirty=0 WHERE id=? AND content_hash=? AND restore_pending_at IS NULL").run(id, expectedContentHash);
  }

  /** 是否处于"小记回收站恢复后待同步"状态（显式恢复标记）。 */
  isRestorePending(id: string): boolean { return this.queries.isRestorePending(id); }
  markLocal(id: string): void { this.db.prepare("UPDATE quick_notes SET is_dirty=1 WHERE id=?").run(id); }
  listDeletedForSync(): QuickNoteDeleted[] { return listDeletedForSync(this.trashDeps, this.getTombstonesWaterline()); }
  /** 全部墓碑记录（含已发布）：下载方向 LWW 判定用。 */
  listAllDeleted(): QuickNoteDeleted[] { return listAllDeleted(this.trashDeps); }
  /** 已删除、但尚不能同步出去的转换 tombstone。 */
  listDeferredDeletedForSync(): QuickNoteDeleted[] { return listDeferredDeletedForSync(this.trashDeps); }
  hasDeleted(id: string): boolean { return hasDeleted(this.trashDeps, id); }
  deletedRecord(id: string): QuickNoteDeleted | null { return deletedRecord(this.trashDeps, id); }
}
