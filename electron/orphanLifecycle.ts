import fs from "node:fs";
import path from "node:path";
import type { DbLike } from "./dbLike.js";
import { AppError } from "../src/core/storeErrors.js";
import { extractAssetRefs, isSafePathSegment } from "../src/core/storeUtils.js";
import { sqlParameterBatches } from "../src/core/sqlParameterBatch.js";
import { mimeTypeForFilename } from "../src/core/assetNaming.js";
import { readBoundedAsset } from "./readBoundedAsset.js";
import { AssetRepository, type OrphanAsset, type OrphanAssetRow } from "./assetRepository.js";

import { readDirtyAssets, recordOrphanRemoval, settleOrphanRemovals, recoverOrphanRemovals, confirmDirtyAssets } from "./assetDirtyStore.js";
import type { AssetChange } from "../src/core/assetDirty.js";

const IMAGE_PREVIEW_LIMIT = 32 * 1024 * 1024;
const TEXT_PREVIEW_LENGTH = 65_536;

/** 孤儿资产生命周期上下文：DB + 路径回调（由 Store 装配）。 */
export interface OrphanLifecycleContext {
  db: DbLike;
  /** workspace root（orphan_assets.file_path 相对于它） */
  root: string;
  /** 某笔记的资产目录（note-assets/{noteId}）绝对路径 */
  noteAssetsDirFor: (noteId: string) => string;
  /** 资产引用查询（当前正文/历史/保护集） */
  assetRepository: AssetRepository;
}

/**
 * 孤儿资产生命周期（写时登记/保存时对账/列出/预览/删除/全局清理）。
 * 从事务语义到 SQL 全部原样迁移自 Store（REFACTOR：只搬家不改行为）。
 * 红线：被当前正文或任何历史快照引用的资源不是孤儿（三处消费者必须一致）。
 */
export class OrphanLifecycle {
  private readonly ctx: OrphanLifecycleContext;

  constructor(ctx: OrphanLifecycleContext) {
    this.ctx = ctx;
  }

  /** 当前正文引用的资源文件名（复用公共 extractAssetRefs） */
  private referencedFilenames(content: string): Set<string> {
    return extractAssetRefs(content);
  }

  /** 孤儿文件预览：读取 note-assets/{noteId}/{filename} 内容。
   * 图片返回 base64 data URL；文本返回前 64KB；其他返回 null。 */
  previewNoteOrphan(noteId: string, filename: string): { kind: "image" | "text"; data: string; size: number } | null {
    if (!isSafePathSegment(noteId) || !isSafePathSegment(filename)) return null;
    const full = path.join(this.ctx.noteAssetsDirFor(noteId), filename);
    if (!fs.existsSync(full)) return null;
    try {
      const mime = mimeTypeForFilename(filename);
      const image = mime.startsWith("image/");
      const file = readBoundedAsset(full, image ? IMAGE_PREVIEW_LIMIT : TEXT_PREVIEW_LENGTH * 4, !image);
      if (!file) return null;
      return image
        ? { kind: "image", data: `data:${mime};base64,${file.bytes.toString("base64")}`, size: file.size }
        : { kind: "text", data: file.bytes.toString("utf8").slice(0, TEXT_PREVIEW_LENGTH), size: file.size };
    } catch {
      return null;
    }
  }

  /** 清理某文档"当前正文不引用 + 无历史快照引用"的资源。
   *  ⚠️ 删文件必须**同时撤销 orphan_assets 登记**（与 cleanNoteOrphans / cleanOrphanAssets 同口径）：
   *  只删文件会留下"登记在、文件没了"的漂移行——正向对账（detectOrphans 扫磁盘）永远看不到它。 */
  cleanupUnreferencedAssetsForNote(noteId: string): void {
    const dir = this.ctx.noteAssetsDirFor(noteId);
    if (!fs.existsSync(dir)) return;
    this.cleanOwnerFiles(noteId, fs.readdirSync(dir), true);
  }

  /** 文档级孤儿列表（实时）：磁盘文件 − (当前正文引用 ∪ 历史 refs)。
   *  261228：正文缺失时引用集不可判定 ⇒ bodyMissing=true，调用方必须把全部文件当作不可清理（fail-closed）。 */
  listNoteOrphans(noteId: string): Array<{ filename: string; size: number; mimeType: string; protectedByHistory: boolean; bodyMissing: boolean }> {
    const dir = this.ctx.noteAssetsDirFor(noteId);
    if (!fs.existsSync(dir)) return [];
    const content = this.ctx.assetRepository.readCurrentContent(noteId);
    const bodyMissing = content === null;
    const currentRefs = bodyMissing ? new Set<string>() : this.referencedFilenames(content ?? "");
    const historyRefs = this.ctx.assetRepository.getHistoryRefs(noteId);
    const out: Array<{ filename: string; size: number; mimeType: string; protectedByHistory: boolean; bodyMissing: boolean }> = [];
    for (const f of fs.readdirSync(dir)) {
      const full = path.join(dir, f);
      const st = fs.statSync(full);
      if (!st.isFile()) continue;
      const inCurrent = currentRefs.has(f);
      const inHistory = historyRefs.has(f);
      if (inCurrent) continue; // 当前引用不是孤儿
      out.push({ filename: f, size: st.size, mimeType: mimeTypeForFilename(f), protectedByHistory: inHistory, bodyMissing });
    }
    return out;
  }

  /** 清理文档级孤儿：删除判据必须与其它删除入口同源 —— 用 assetRepository.getProtectedRefs
   * （当前正文 ∪ 历史 ∪ 未保存草稿），而不是只看 protectedByHistory（审计 F10：草稿唯一引用的图不会被删）。
   * 列表展示仍按「当前正文 ∪ 历史」判 protectedByHistory，展示与删除判定分离。
   * filenames 缺省清全部可清。 */
  cleanNoteOrphans(noteId: string, filenames?: string[]): { count: number; freedBytes: number } {
    const dir = this.ctx.noteAssetsDirFor(noteId);
    const disk = fs.existsSync(dir) ? fs.readdirSync(dir) : [];
    const registered = this.ctx.db.prepare("SELECT filename FROM orphan_assets WHERE note_id=?").all(noteId) as Array<{ filename: string }>;
    const candidates = new Set([...disk, ...registered.map(row => row.filename)]);
    const targets = filenames ? filenames.filter(name => candidates.has(name)) : [...candidates];
    return this.cleanOwnerFiles(noteId, targets, true);
  }

  /** 写盘即登记孤儿（思源式"写时登记、保存时对账"）：
   * 图片下载/插入落盘瞬间正文必然尚未引用它；先登记为孤儿，杜绝"未登记就被同步上传"
   * 的窄窗口（S3 累积无用文件）。随后 saveNote 的 detectOrphans 会按正文引用撤销登记。 */
  registerOrphan(noteId: string, filename: string, size: number, mimeType: string): void {
    try {
      this.ctx.db.prepare(
        `INSERT OR IGNORE INTO orphan_assets(note_id, filename, file_path, size, mime_type)
         VALUES(?,?,?,?,?)`
      ).run(noteId, filename, `note-assets/${noteId}/${filename}`, size, mimeType);
    } catch (error) {
      console.warn("[store] 孤儿登记失败（不影响主流程）:", error);
    }
  }

  detectOrphans(noteId: string, content: string, options: { keepMissingRows?: boolean } = {}): void {
    const dir = this.ctx.noteAssetsDirFor(noteId);
    // 目录不存在 = 该笔记已无资产文件；此时**仍要**往下走，把陈旧的登记行撤掉（见下方反向对账）。
    const diskSet = fs.existsSync(dir) ? new Set(fs.readdirSync(dir)) : new Set<string>();
    const referencedSet = this.referencedFilenames(content);
    // P2：孤儿登记并入"历史 refs"——被任何历史快照引用的资源不算孤儿，
    // 保证全局 cleanOrphanAssets / 同步跳过上传 / 文档级 listNoteOrphans 三个消费者一致，
    // 避免"本机 SyncPanel 全局清理误删历史引用资源 → 本机历史恢复裂图"。
    const historyRefs = this.ctx.assetRepository.getHistoryRefs(noteId);
    const insert = this.ctx.db.prepare(
      `INSERT OR IGNORE INTO orphan_assets(note_id, filename, file_path, size, mime_type)
       VALUES(?,?,?,?,?)`
    );
    const unorphan = this.ctx.db.prepare("DELETE FROM orphan_assets WHERE note_id=? AND filename=?");
    const rows = this.ctx.db.prepare("SELECT id, filename FROM orphan_assets WHERE note_id=?").all(noteId) as Array<{ id: number; filename: string }>;
    if (diskSet.size === 0 && rows.length === 0) return;
    const dropRow = this.ctx.db.prepare("DELETE FROM orphan_assets WHERE id=?");
    const tx = this.ctx.db.transaction(() => {
      for (const filename of diskSet) {
        if (referencedSet.has(filename) || historyRefs.has(filename)) {
          unorphan.run(noteId, filename);
        } else {
          const stat = fs.statSync(path.join(dir, filename));
          if (!stat.isFile()) continue;
          insert.run(noteId, filename, `note-assets/${noteId}/${filename}`, stat.size, mimeTypeForFilename(filename));
        }
      }
      // 反向对账：登记在、磁盘不在（外部删除 / 早期 cleaner 只删文件不撤登记）。上面那个循环按**磁盘**驱动，
      // 这类行永远进不了它的视野 ⇒ 只会在这里被撤销。据此 orphan_assets 恒等于「磁盘上未被引用的文件」，
      // diagnostics 的 orphanRowsFileMissing 应恒为 0。
      // 261228：读取/删快照后的对账传 keepMissingRows，只补登记、不撤「文件已缺失」的行——
      // 资源页「缺失」分类要靠这些行展示（否则打开资源页就会把缺失项抹掉）。
      if (!options.keepMissingRows) for (const row of rows) if (!diskSet.has(row.filename)) dropRow.run(row.id);
    });
    tx();
  }

  /** 单条删除未引用资源（与 cleanOrphanAssets 同规则：清理前按当前正文/历史引用再校验）。 */
  deleteOrphanAsset(id: number): { deleted: boolean; freedBytes: number } {
    const row = this.ctx.db.prepare("SELECT * FROM orphan_assets WHERE id=?").get(id) as OrphanAssetRow | undefined;
    if (!row) return { deleted: false, freedBytes: 0 };
    const result = this.cleanOwnerFiles(row.note_id, [row.filename]);
    return { deleted: result.count === 1, freedBytes: result.freedBytes };
  }

  // ===== 261214「云端已删除·仅本地」（回收站语义，见 AGENTS §3#11 / SYNC-PROTOCOL 资产章节） =====
  // 同步侧判出「base 声明有 ∧ 当前云端没有 ∧ 本机仍有」⇒ 标记到孤儿行；标记的文件永不进声明、永不上传。
  // 清除是自动的：正文重新引用（detectOrphans 正向对账删行）或本地删除（行消失）都会带走标记。

  /** 本机该篇「云端已删除·仅本地」的资产名。 */
  listCloudDeletedAssets(noteId: string): string[] {
    const rows = this.ctx.db.prepare(
      "SELECT filename FROM orphan_assets WHERE note_id=? AND cloud_deleted_at IS NOT NULL"
    ).all(noteId) as Array<{ filename: string }>;
    return rows.map((r) => r.filename);
  }

  /** 登记「云端已删除·仅本地」。只标记**已存在的孤儿行**：仍被引用（无孤儿行）的文件不该被标记。 */
  markAssetsCloudDeleted(noteId: string, filenames: string[]): void {
    if (filenames.length === 0) return;
    const stmt = this.ctx.db.prepare(
      "UPDATE orphan_assets SET cloud_deleted_at=datetime('now') WHERE note_id=? AND filename=? AND cloud_deleted_at IS NULL"
    );
    const tx = this.ctx.db.transaction(() => { for (const f of filenames) stmt.run(noteId, f); });
    tx();
  }

  // ===== 261214：本地「资产已完整落地」记录（键 = space:id → 曾在本机持有过的文件名） =====
  private readSettledMap(): Record<string, string[]> {
    try {
      const row = this.ctx.db.prepare("SELECT value FROM device_state WHERE key='assets_settled'").get() as { value?: string } | undefined;
      const parsed = row?.value ? JSON.parse(row.value) : {};
      return parsed && typeof parsed === "object" ? parsed as Record<string, string[]> : {};
    } catch { return {}; }
  }

  listAssetSettled(space: string, id: string): string[] {
    return this.readSettledMap()[space + ":" + id] ?? [];
  }

  markAssetsSettled(space: string, id: string, filenames: string[]): void {
    if (filenames.length === 0) return;
    try {
      const map = this.readSettledMap();
      const key = space + ":" + id;
      const next = new Set([...(map[key] ?? []), ...filenames]);
      map[key] = [...next];
      this.ctx.db.prepare("INSERT INTO device_state(key,value) VALUES('assets_settled',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value")
        .run(JSON.stringify(map));
    } catch { /* 记账失败：下一轮再写 */ }
  }

  /** 资产域 dirty：清理后让下一轮同步重新发布该篇声明（设备本地，不进 wire / 不上传）。 */
  listAssetChanges(): AssetChange[] {
    recoverOrphanRemovals(this.ctx.db, "lake", (id, name) => path.join(this.ctx.noteAssetsDirFor(id), name));
    return readDirtyAssets(this.ctx.db, "lake");
  }

  confirmAssetChanges(entries: AssetChange[]): void { confirmDirtyAssets(this.ctx.db, "lake", entries); }

  /** 读取孤儿文件预览（仅图片返回 dataUrl；其它类型/过大返回 supported=false）。 */
  readOrphanPreview(id: number): { filename: string; mimeType: string; supported: boolean; dataUrl?: string } {
    const row = this.ctx.db.prepare("SELECT * FROM orphan_assets WHERE id=?").get(id) as OrphanAssetRow | undefined;
    if (!row) throw new AppError("NotFound", "资源记录不存在");
    const segments = row.file_path.split("/");
    if (segments.length < 3 || segments[0] !== "note-assets" || !segments.slice(1).every((s) => isSafePathSegment(s))) {
      throw new AppError("InvalidInput", "非法资源路径");
    }
    const mimeType = row.mime_type || "application/octet-stream";
    const fullPath = path.join(this.ctx.root, row.file_path);
    return this.previewImage(fullPath, row.filename, mimeType);
  }

  /** 按 noteId+filename 直接读取图片预览（未引用资源/历史保护文件共用）。 */
  readAssetPreview(noteId: string, filename: string): { filename: string; mimeType: string; supported: boolean; dataUrl?: string } {
    if (!isSafePathSegment(noteId) || !isSafePathSegment(filename)) throw new AppError("InvalidInput", "非法资源路径");
    return this.previewImage(path.join(this.ctx.noteAssetsDirFor(noteId), filename), filename, mimeTypeForFilename(filename));
  }

  private previewImage(file: string, filename: string, mimeType: string) {
    if (!fs.existsSync(file)) throw new AppError("NotFound", "资源文件已不存在");
    const preview = mimeType.startsWith("image/") ? readBoundedAsset(file, IMAGE_PREVIEW_LIMIT) : null;
    if (!preview) return { filename, mimeType, supported: false };
    return { filename, mimeType, supported: true, dataUrl: `data:${mimeType};base64,${preview.bytes.toString("base64")}` };
  }

  statAsset(noteId: string, filename: string): { size: number; mimeType: string } | null {
    if (!isSafePathSegment(noteId) || !isSafePathSegment(filename)) return null;
    const file = path.join(this.ctx.noteAssetsDirFor(noteId), filename);
    try {
      const stat = fs.statSync(file);
      return stat.isFile() ? { size: stat.size, mimeType: mimeTypeForFilename(filename) } : null;
    } catch { return null; }
  }

  /** 按本轮剩余预算读取原件，文件在元数据检查后变化时返回失败。 */
  readAssetBytes(noteId: string, filename: string, limit: number): Buffer | null {
    if (!isSafePathSegment(noteId) || !isSafePathSegment(filename)) return null;
    try {
      return readBoundedAsset(path.join(this.ctx.noteAssetsDirFor(noteId), filename), limit)?.bytes ?? null;
    } catch { return null; }
  }

  /** 261228：从磁盘正文重算该文档的孤儿登记（手动删除历史快照后调用；正文缺失则不猜引用、跳过）。
   *  必要性：删除快照会解除历史保护，但只删 note_history 行不会经过保存时的 detectOrphans；
   *  不重算的话文件既不在「历史保护」，也没有 orphan_assets 行 ⇒ 设置→资源→可删看不到（用户正式端）。 */
  reconcileOrphansFromDisk(noteId: string): void {
    const content = this.ctx.assetRepository.readCurrentContent(noteId);
    if (content == null) return;
    this.detectOrphans(noteId, content, { keepMissingRows: true });
  }

  /** 有 note-assets 目录的文档 id（只扫目录，不读全库正文）。 */
  private assetNoteIds(): string[] {
    const assetsRoot = path.join(this.ctx.root, "note-assets");
    try {
      return fs.readdirSync(assetsRoot, { withFileTypes: true })
        .filter((entry) => entry.isDirectory() && isSafePathSegment(entry.name))
        .map((entry) => entry.name);
    } catch { return []; }
  }

  /** 261228：列出前按磁盘对账所有带资产目录的文档（与 listOrphanQuickAssets 的读时对账同语义）。
   *  只遍历 note-assets 子目录（= 有资产的文档），不读全库正文；旧版本删除历史遗留的未登记孤儿
   *  也会在打开资源页时自愈为可删。正文文件缺失的文档跳过，保留原登记。 */
  private reconcileOrphanRegistry(): void {
    for (const noteId of this.assetNoteIds()) {
      try { this.reconcileOrphansFromDisk(noteId); }
      catch (error) { console.warn("[store] 资源孤儿对账失败（保留原登记）:", noteId, error); }
    }
  }

  /** 全局“未引用/被移除资源”汇总：当前正文不再引用的本地资产文件，分两类——
   *   orphan  —— 未引用且不在任何历史快照（可删除，即 orphan_assets 行）；
   *   history —— 仍被某历史快照引用（受保护：只预览不可删）。
   * 用于设置页真正聚合所有文档的孤儿文件（2026-09-03 用户需求）。 */
  listRemovedAssets(): Array<{
    noteId: string; filename: string; status: "orphan" | "history"; orphanId?: number;
    size: number; mimeType: string; noteTitle: string; noteState: "active" | "trash" | "missing"; detectedAt?: string;
    /** 261214：所属文档最近变更时间（资源页按时间倒序）与空间（文档 / 日记）。 */
    noteUpdatedAt?: string; noteSpace?: "doc" | "diary";
    /** 登记还在、磁盘文件已不在（"缺失"这一类；设置页可一键筛出来清理）。 */
    fileMissing: boolean;
    /** 261228：所属文档正文缺失 ⇒ 引用集不可判定，按只读保护列出、不可清理。 */
    bodyMissing?: boolean;
  }> {
    this.reconcileOrphanRegistry();
    // 正文缺失的文档不能判定引用：其资产一律只读保护（见下方缺失正文分支），不能当可删。
    const missingBodyIds = new Set(this.assetNoteIds().filter((noteId) => this.ctx.assetRepository.readCurrentContent(noteId) === null));
    const enriched = this.listOrphanAssets() as Array<OrphanAsset & { noteTitle: string; noteState: "active" | "trash" | "missing" }>;
    const dirOf = (noteId: string) => this.ctx.noteAssetsDirFor(noteId);
    const missingOf = (noteId: string, filename: string) => !fs.existsSync(path.join(dirOf(noteId), filename));
    const out: Array<{
      noteId: string; filename: string; status: "orphan" | "history"; orphanId?: number;
      size: number; mimeType: string; noteTitle: string; noteState: "active" | "trash" | "missing"; detectedAt?: string;
      noteUpdatedAt?: string; noteSpace?: "doc" | "diary";
      fileMissing: boolean; bodyMissing?: boolean;
    }> = enriched.map((o) => {
      const bodyMissing = missingBodyIds.has(o.noteId);
      return {
        noteId: o.noteId, filename: o.filename,
        // 261228：缺正文时即使曾有孤儿登记，也不能当可删展示（删除侧已 fail-closed 保留）。
        status: bodyMissing ? "history" as const : "orphan" as const,
        orphanId: bodyMissing ? undefined : o.id,
        size: o.size, mimeType: o.mimeType, noteTitle: o.noteTitle, noteState: o.noteState, detectedAt: o.detectedAt,
        noteUpdatedAt: (o as OrphanAsset & { noteUpdatedAt?: string }).noteUpdatedAt,
        noteSpace: (o as OrphanAsset & { noteSpace?: "doc" | "diary" }).noteSpace,
        // 孤儿登记行来自 DB，文件可能已被外部删除 / 早期 cleaner 漏删登记 ⇒ 这里比一次磁盘
        fileMissing: missingOf(o.noteId, o.filename),
        ...(bodyMissing ? { bodyMissing: true } : {}),
      };
    });
    const seen = new Set(out.map((o) => o.noteId + "/" + o.filename));
    for (const noteId of this.ctx.assetRepository.listNoteIdsWithHistory()) {
      const dir = this.ctx.noteAssetsDirFor(noteId);
      const cur = this.ctx.assetRepository.getCurrentContentRefs(noteId);
      const hist = this.ctx.assetRepository.getHistoryRefs(noteId);
      if (hist.size === 0) continue;
      // ⚠️ 枚举集合必须 =「磁盘 ∪ 历史引用」，不能只扫磁盘：文件被手动删除后它就不在磁盘枚举里，
      // 于是既不显示也不进「缺失」（用户 261006 实测：历史保护里"打开文件位置"删掉 .doc 后什么都没发生）。
      const disk = fs.existsSync(dir) ? new Set(fs.readdirSync(dir)) : new Set<string>();
      for (const filename of new Set<string>([...disk, ...hist])) {
        const key = noteId + "/" + filename;
        if (seen.has(key)) continue;
        if (cur.has(filename) || !hist.has(filename)) continue;   // 仍被当前正文引用 → 非“被移除”
        seen.add(key);
        const full = path.join(dir, filename);
        let size = 0;
        try {
          const stat = fs.statSync(full);
          if (!stat.isFile()) continue;
          size = stat.size;
        } catch { /* 磁盘没有 ⇒ 下面标 fileMissing（归入「缺失」） */ }
        out.push({ noteId, filename, status: "history", size, mimeType: mimeTypeForFilename(filename), noteTitle: noteId, noteState: "active", fileMissing: !disk.has(filename), ...(missingBodyIds.has(noteId) ? { bodyMissing: true } : {}) });
      }
    }
    // 回收站里的文档：其附件仍在磁盘上、恢复后要用 ⇒ **以「历史保护」列出**（只读、不可删）。
    // 用户 261006：删掉多维表后，它的附件在资源页里完全看不到 —— 孤儿登记里没有（保存时它们还被正文引用），
    // 历史那一支又要求"当前正文不再引用"，而回收站文档的正文文件还在 ⇒ 两边都不覆盖。
    // 这也补上了资源页说明里承诺的"文档在回收站时文件仍列出"。
    const trashed = this.ctx.db.prepare("SELECT id, title FROM notes WHERE trashed_at IS NOT NULL").all() as Array<{ id: string; title: string | null }>;
    for (const note of trashed) {
      const dir = dirOf(note.id);
      const disk = fs.existsSync(dir) ? new Set(fs.readdirSync(dir)) : new Set<string>();
      // 同历史那一支：集合 =「磁盘 ∪ 该文档正文引用 ∪ 历史引用」。回收站文档的正文仍算"它需要这些文件"，
      // 所以正文引用但磁盘没有的也要列出来并标缺失（用户 261006 删掉的那个 .doc 就属于这一类）。
      const refs = new Set<string>([...this.ctx.assetRepository.getCurrentContentRefs(note.id), ...this.ctx.assetRepository.getHistoryRefs(note.id)]);
      for (const filename of new Set<string>([...disk, ...refs])) {
        const key = note.id + "/" + filename;
        if (seen.has(key)) continue;
        const full = path.join(dir, filename);
        let size = 0;
        try {
          const stat = fs.statSync(full);
          if (!stat.isFile()) continue;
          size = stat.size;
        } catch { /* 磁盘没有 ⇒ 标缺失 */ }
        seen.add(key);
        out.push({ noteId: note.id, filename, status: "history", size, mimeType: mimeTypeForFilename(filename), noteTitle: note.title || "(无标题)", noteState: "trash", fileMissing: !disk.has(filename) });
      }
    }
    // 261228：活跃但正文缺失的文档，引用集不可判定 ⇒ 磁盘资产只读列出（同「历史保护」）。
    // 防止「缺正文 + 删除最后一个历史快照」后文件在 orphan / history / trash 三支里都不可见（v2.2.5 缺口残留）。
    for (const noteId of missingBodyIds) {
      const dir = dirOf(noteId);
      const disk = fs.existsSync(dir) ? fs.readdirSync(dir) : [];
      for (const filename of disk) {
        const key = noteId + "/" + filename;
        if (seen.has(key)) continue;
        const full = path.join(dir, filename);
        let size = 0;
        try { const stat = fs.statSync(full); if (!stat.isFile()) continue; size = stat.size; } catch { continue; }
        seen.add(key);
        out.push({ noteId, filename, status: "history", size, mimeType: mimeTypeForFilename(filename), noteTitle: noteId, noteState: "active", fileMissing: false, bodyMissing: true });
      }
    }
    // 统一补标题/状态（历史保护文档可能不在孤儿集合里）
    const ids = [...new Set(out.map((o) => o.noteId))];
    const notes = sqlParameterBatches(ids).flatMap((batch) => {
      const placeholders = batch.map(() => "?").join(",");
      return this.ctx.db.prepare(`SELECT id, title, trashed_at, updated_at FROM notes WHERE id IN (${placeholders})`).all(...batch) as Array<{ id: string; title: string; trashed_at: string | null; updated_at: string }>;
    });
    const titleBy = new Map(notes.map((n) => [n.id, { title: n.title || "(无标题)", trashed: n.trashed_at != null, updatedAt: n.updated_at }]));
    const diary = this.diaryNoteIds();
    for (const o of out) {
      const info = titleBy.get(o.noteId);
      o.noteTitle = info?.title ?? "（文档已删除）";
      o.noteState = info ? (info.trashed ? "trash" : "active") : "missing";
      o.noteUpdatedAt = info?.updatedAt;
      o.noteSpace = diary.has(o.noteId) ? "diary" : "doc";
    }
    out.sort((a, b) => a.noteTitle.localeCompare(b.noteTitle) || a.filename.localeCompare(b.filename));
    return out;
  }

  /** 261214：日记子树 id 集合（含日记本自身/年/月分组/条目），资源页按「文档 / 日记 / 小记」分组用。 */
  private diaryNoteIds(): Set<string> {
    try {
      const rows = this.ctx.db.prepare(`WITH RECURSIVE d(id) AS (
        SELECT id FROM tree_nodes WHERE node_type='notebook' AND space='diary'
        UNION ALL SELECT t.id FROM tree_nodes t JOIN d ON t.parent_id = d.id
      ) SELECT id FROM d`).all() as Array<{ id: string }>;
      return new Set(rows.map((row) => row.id));
    } catch { return new Set(); }
  }

  listOrphanAssets(): OrphanAsset[] {
    const rows = this.ctx.assetRepository.listOrphanAssets();
    if (rows.length === 0) return rows;
    const ids = [...new Set(rows.map((r) => r.noteId))];
    const notes = sqlParameterBatches(ids).flatMap((batch) => {
      const placeholders = batch.map(() => "?").join(",");
      return this.ctx.db.prepare(`SELECT id, title, trashed_at, updated_at FROM notes WHERE id IN (${placeholders})`).all(...batch) as Array<{ id: string; title: string; trashed_at: string | null; updated_at: string }>;
    });
    const titleBy = new Map<string, { title: string; trashed: boolean; updatedAt: string }>();
    for (const n of notes) titleBy.set(n.id, { title: n.title || "(无标题)", trashed: n.trashed_at != null, updatedAt: n.updated_at });
    const diary = this.diaryNoteIds();
    return rows.map((r) => {
      const info = titleBy.get(r.noteId);
      return {
        ...r,
        noteTitle: info?.title ?? "（文档已删除）",
        noteState: info ? (info.trashed ? "trash" : "active") : "missing",
        noteUpdatedAt: info?.updatedAt,
        noteSpace: diary.has(r.noteId) ? "diary" : "doc",
      } as OrphanAsset;
    });
  }

  /** 某笔记当前登记的孤儿文件名集合（供“孤儿不同步上传”过滤与 UI 幂等）。 */
  orphanFilenamesForNote(noteId: string): Set<string> {
    const rows = this.ctx.db.prepare("SELECT filename FROM orphan_assets WHERE note_id=?").all(noteId) as Array<{ filename: string }>;
    return new Set(rows.map((r) => r.filename));
  }

  cleanOrphanAssets(): { count: number; freedBytes: number } {
    const rows = this.ctx.db.prepare("SELECT note_id,filename FROM orphan_assets ORDER BY note_id").all() as OrphanAssetRow[];
    const owners = new Map<string, string[]>();
    for (const row of rows) {
      const group = owners.get(row.note_id);
      if (group) group.push(row.filename);
      else owners.set(row.note_id, [row.filename]);
    }
    let count = 0, freedBytes = 0;
    for (const [owner, files] of owners) {
      const result = this.cleanOwnerFiles(owner, files);
      count += result.count;
      freedBytes += result.freedBytes;
    }
    return { count, freedBytes };
  }

  /** 已删文件的登记保留到 dirty 与撤登记共同提交；重试可结算崩溃窗口。 */
  private cleanOwnerFiles(noteId: string, filenames: string[], registerMissingRows = false): { count: number; freedBytes: number } {
    if (!filenames.length || !isSafePathSegment(noteId)) return { count: 0, freedBytes: 0 };
    const protectedRefs = this.ctx.assetRepository.getProtectedRefs(noteId, filenames);
    const removed: string[] = [];
    let freedBytes = 0;
    const register = registerMissingRows ? this.ctx.db.prepare("INSERT OR IGNORE INTO orphan_assets(note_id,filename,file_path,size,mime_type) VALUES(?,?,?,?,?)") : null;
    for (const filename of new Set(filenames)) {
      if (!isSafePathSegment(filename) || protectedRefs.has(filename)) continue;
      const file = path.join(this.ctx.noteAssetsDirFor(noteId), filename);
      try {
        const stat = fs.statSync(file, { throwIfNoEntry: false });
        if (stat && !stat.isFile()) continue;
        recordOrphanRemoval(this.ctx.db, "lake", noteId, filename);
        if (stat) {
          register?.run(noteId, filename, path.relative(this.ctx.root, file), stat.size, mimeTypeForFilename(filename));
          fs.unlinkSync(file);
          freedBytes += stat.size;
        }
        removed.push(filename);
      } catch (error) {
        console.warn("[store] 附件未清理，保留登记待重试", filename, error);
      }
    }
    if (removed.length) settleOrphanRemovals(this.ctx.db, "lake", noteId, removed);
    return { count: removed.length, freedBytes };
  }
}
