import fs from "node:fs";
import path from "node:path";
import type { DbLike } from "./dbLike.js";
import { AppError } from "../src/core/storeErrors.js";
import { extractAssetRefs, isSafePathSegment } from "../src/core/storeUtils.js";
import { sqlParameterBatches } from "../src/core/sqlParameterBatch.js";
import { mimeTypeForFilename } from "../src/core/assetNaming.js";
import { AssetRepository, type OrphanAsset, type OrphanAssetRow } from "./assetRepository.js";

/** 资产域 dirty 的设备本地键（device_state）：清理孤儿后让同步重新发布该篇的声明。 */
const ASSET_DIRTY_KEY = "assets_dirty";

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
      const stat = fs.statSync(full);
      const mime = mimeTypeForFilename(filename);
      if (mime.startsWith("image/")) {
        const buf = fs.readFileSync(full);
        return { kind: "image", data: `data:${mime};base64,${buf.toString("base64")}`, size: stat.size };
      }
      const buf = fs.readFileSync(full);
      const text = buf.toString("utf8").slice(0, 65536);
      return { kind: "text", data: text, size: stat.size };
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
    const disk = fs.readdirSync(dir);
    if (disk.length === 0) return;
    const protectedRefs = this.ctx.assetRepository.getProtectedRefs(noteId);
    const unregister = this.ctx.db.prepare("DELETE FROM orphan_assets WHERE note_id=? AND filename=?");
    for (const filename of disk) {
      if (protectedRefs.has(filename)) continue;
      try { fs.rmSync(path.join(dir, filename), { force: true }); } catch { /* 文件删失败：仍撤登记，detectOrphans 下次会按磁盘重新登记 */ }
      unregister.run(noteId, filename);
    }
  }

  /** 文档级孤儿列表（实时）：磁盘文件 − (当前正文引用 ∪ 历史 refs) */
  listNoteOrphans(noteId: string): Array<{ filename: string; size: number; mimeType: string; protectedByHistory: boolean }> {
    const dir = this.ctx.noteAssetsDirFor(noteId);
    if (!fs.existsSync(dir)) return [];
    const currentRefs = this.ctx.assetRepository.getCurrentContentRefs(noteId);
    const historyRefs = this.ctx.assetRepository.getHistoryRefs(noteId);
    const out: Array<{ filename: string; size: number; mimeType: string; protectedByHistory: boolean }> = [];
    for (const f of fs.readdirSync(dir)) {
      const full = path.join(dir, f);
      const st = fs.statSync(full);
      if (!st.isFile()) continue;
      const inCurrent = currentRefs.has(f);
      const inHistory = historyRefs.has(f);
      if (inCurrent) continue; // 当前引用不是孤儿
      out.push({ filename: f, size: st.size, mimeType: mimeTypeForFilename(f), protectedByHistory: inHistory });
    }
    return out;
  }

  /** 清理文档级孤儿：删除判据必须与其它删除入口同源 —— 用 assetRepository.getProtectedRefs
   * （当前正文 ∪ 历史 ∪ 未保存草稿），而不是只看 protectedByHistory（审计 F10：草稿唯一引用的图不会被删）。
   * 列表展示仍按「当前正文 ∪ 历史」判 protectedByHistory，展示与删除判定分离。
   * filenames 缺省清全部可清。 */
  cleanNoteOrphans(noteId: string, filenames?: string[]): { count: number; freedBytes: number } {
    const protectedRefs = this.ctx.assetRepository.getProtectedRefs(noteId);
    const orphans = this.listNoteOrphans(noteId);
    const targets = orphans.filter((o) => !protectedRefs.has(o.filename) && (!filenames || filenames.includes(o.filename)));
    // ⚠️ 删文件与撤登记必须成对：历史上这里只 unlink、不删 orphan_assets 行，导致设置页出现
    // "文件缺失"的资源（2026-10-06 用户实测：5 条里有 2 条）。文件已不在也算成功（与全局清理同口径）。
    const unorphan = this.ctx.db.prepare("DELETE FROM orphan_assets WHERE note_id=? AND filename=?");
    let count = 0, freed = 0;
    for (const o of targets) {
      const full = path.join(this.ctx.noteAssetsDirFor(noteId), o.filename);
      try {
        if (fs.existsSync(full)) { freed += fs.statSync(full).size; fs.unlinkSync(full); }
        unorphan.run(noteId, o.filename);
        count++;
      } catch { /* 保留登记待重试 */ }
    }
    // 261214：清理成功 ⇒ 标记该篇资产域变更，下一轮同步重新发布声明（云端声明里随之去掉这些文件）。
    if (count > 0) this.markAssetDirty(noteId);
    return { count, freedBytes: freed };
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

  detectOrphans(noteId: string, content: string): void {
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
      for (const row of rows) if (!diskSet.has(row.filename)) dropRow.run(row.id);
    });
    tx();
  }

  /** 单条删除未引用资源（与 cleanOrphanAssets 同规则：清理前按当前正文/历史引用再校验）。 */
  deleteOrphanAsset(id: number): { deleted: boolean; freedBytes: number } {
    const row = this.ctx.db.prepare("SELECT * FROM orphan_assets WHERE id=?").get(id) as OrphanAssetRow | undefined;
    if (!row) return { deleted: false, freedBytes: 0 };
    const refs = this.ctx.assetRepository.getProtectedRefs(row.note_id);
    if (refs.has(row.filename)) return { deleted: false, freedBytes: 0 };   // 此刻被引用 → 不删
    const fullPath = path.join(this.ctx.root, row.file_path);
    let freedBytes = 0;
    try {
      if (fs.existsSync(fullPath)) {
        freedBytes = fs.statSync(fullPath).size;
        fs.unlinkSync(fullPath);
      }
      this.ctx.db.prepare("DELETE FROM orphan_assets WHERE id=?").run(row.id);
      this.markAssetDirty(row.note_id);
      return { deleted: true, freedBytes };
    } catch (error) {
      console.warn("[store] 删除孤儿资源失败（保留记录待重试）:", fullPath, error);
      return { deleted: false, freedBytes: 0 };
    }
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
  markAssetDirty(noteId: string): void {
    try {
      const ids = new Set(this.listAssetDirtyNoteIds());
      if (ids.has(noteId)) return;
      ids.add(noteId);
      this.ctx.db.prepare("INSERT INTO device_state(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value")
        .run(ASSET_DIRTY_KEY, JSON.stringify([...ids]));
    } catch { /* 标记失败不阻断清理（下轮保存对账会再次触发） */ }
  }

  listAssetDirtyNoteIds(): string[] {
    try {
      const row = this.ctx.db.prepare("SELECT value FROM device_state WHERE key=?").get(ASSET_DIRTY_KEY) as { value?: string } | undefined;
      const parsed = row?.value ? JSON.parse(row.value) : [];
      return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === "string") : [];
    } catch { return []; }
  }

  clearAssetDirtyNoteIds(ids: string[]): void {
    if (ids.length === 0) return;
    const drop = new Set(ids);
    const next = this.listAssetDirtyNoteIds().filter((id) => !drop.has(id));
    try {
      if (next.length === 0) this.ctx.db.prepare("DELETE FROM device_state WHERE key=?").run(ASSET_DIRTY_KEY);
      else this.ctx.db.prepare("UPDATE device_state SET value=? WHERE key=?").run(JSON.stringify(next), ASSET_DIRTY_KEY);
    } catch { /* 清理标记失败不致命：dirty 保留，下一轮会再发布一次（幂等） */ }
  }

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
    if (!fs.existsSync(fullPath)) throw new AppError("NotFound", "资源文件已不存在");
    if (!mimeType.startsWith("image/")) return { filename: row.filename, mimeType, supported: false };
    const bytes = fs.readFileSync(fullPath);
    if (bytes.length > 32 * 1024 * 1024) return { filename: row.filename, mimeType, supported: false };  // 过大不进弹层
    return { filename: row.filename, mimeType, supported: true, dataUrl: `data:${mimeType};base64,${bytes.toString("base64")}` };
  }

  /** 按 noteId+filename 直接读取 note-assets 下文件预览（未引用资源/历史保护文件共用；路径双段校验）。 */
  readAssetPreview(noteId: string, filename: string): { filename: string; mimeType: string; supported: boolean; dataUrl?: string } {
    if (!isSafePathSegment(noteId) || !isSafePathSegment(filename)) throw new AppError("InvalidInput", "非法资源路径");
    const full = path.join(this.ctx.noteAssetsDirFor(noteId), filename);
    if (!fs.existsSync(full)) throw new AppError("NotFound", "资源文件已不存在");
    const mimeType = mimeTypeForFilename(filename);
    if (!mimeType.startsWith("image/")) return { filename, mimeType, supported: false };
    const bytes = fs.readFileSync(full);
    if (bytes.length > 32 * 1024 * 1024) return { filename, mimeType, supported: false };
    return { filename, mimeType, supported: true, dataUrl: `data:${mimeType};base64,${bytes.toString("base64")}` };
  }

  /** 读取 note-assets 下文件**原始字节**（多模态 AI：图片 → data URL / PDF → 抽文本；双段路径校验）。 */
  readAssetBytes(noteId: string, filename: string): { bytes: Buffer; size: number; mimeType: string } | null {
    if (!isSafePathSegment(noteId) || !isSafePathSegment(filename)) return null;
    const full = path.join(this.ctx.noteAssetsDirFor(noteId), filename);
    if (!fs.existsSync(full)) return null;
    try {
      const stat = fs.statSync(full);
      if (!stat.isFile()) return null;
      return { bytes: fs.readFileSync(full), size: stat.size, mimeType: mimeTypeForFilename(filename) };
    } catch {
      return null;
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
  }> {
    const enriched = this.listOrphanAssets() as Array<OrphanAsset & { noteTitle: string; noteState: "active" | "trash" | "missing" }>;
    const dirOf = (noteId: string) => this.ctx.noteAssetsDirFor(noteId);
    const missingOf = (noteId: string, filename: string) => !fs.existsSync(path.join(dirOf(noteId), filename));
    const out: Array<{
      noteId: string; filename: string; status: "orphan" | "history"; orphanId?: number;
      size: number; mimeType: string; noteTitle: string; noteState: "active" | "trash" | "missing"; detectedAt?: string;
      noteUpdatedAt?: string; noteSpace?: "doc" | "diary";
      fileMissing: boolean;
    }> = enriched.map((o) => ({
      noteId: o.noteId, filename: o.filename, status: "orphan", orphanId: o.id,
      size: o.size, mimeType: o.mimeType, noteTitle: o.noteTitle, noteState: o.noteState, detectedAt: o.detectedAt,
      noteUpdatedAt: (o as OrphanAsset & { noteUpdatedAt?: string }).noteUpdatedAt,
      noteSpace: (o as OrphanAsset & { noteSpace?: "doc" | "diary" }).noteSpace,
      // 孤儿登记行来自 DB，文件可能已被外部删除 / 早期 cleaner 漏删登记 ⇒ 这里比一次磁盘
      fileMissing: missingOf(o.noteId, o.filename),
    }));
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
        out.push({ noteId, filename, status: "history", size, mimeType: mimeTypeForFilename(filename), noteTitle: noteId, noteState: "active", fileMissing: !disk.has(filename) });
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
    // 审计 #12：仅当文件不存在或删除成功时才删除记录并计数；失败保留记录（UI 可重试）。
    // 清理前再校验一次引用（当前正文/历史快照）——孤儿表是"保存时对账"的快照，
    // 若在"刚插入未保存"的窗口里打开全局清理，避免误删刚写盘但正文尚未引用到的文件。
    const rows = this.ctx.db.prepare("SELECT * FROM orphan_assets").all() as OrphanAssetRow[];
    let count = 0;
    let freedBytes = 0;
    for (const row of rows) {
      const refs = this.ctx.assetRepository.getProtectedRefs(row.note_id);
      if (refs.has(row.filename)) continue;   // 此刻已被当前正文/历史引用 → 撤销孤儿语义，保留文件
      const fullPath = path.join(this.ctx.root, row.file_path);
      try {
        if (fs.existsSync(fullPath)) {
          freedBytes += fs.statSync(fullPath).size;
          fs.unlinkSync(fullPath);
        }
        this.ctx.db.prepare("DELETE FROM orphan_assets WHERE id=?").run(row.id);
        count++;
      } catch (error) {
        console.warn("[store] 清理孤儿资源失败，保留记录待重试:", fullPath, error);
      }
    }
    return { count, freedBytes };
  }
}
