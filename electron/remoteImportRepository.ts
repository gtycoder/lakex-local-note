import type { DbLike } from "./dbLike.js";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import type { SyncNote } from "./noteQueries.js";
import { AppError } from "../src/core/storeErrors.js";
import { normalizeNoteKind } from "../src/core/noteKind.js";

interface RemoteAsset {
  filename: string;
  bytes: Buffer;
}

interface RemoteImportDeps {
  db: DbLike;
  workspaceId: string;
  trashNotebookId: string;
  notePathFor(noteId: string): string;
  /** 按 manifest 的 kind 解析正文路径（导入时 DB 尚未建行，notePathFor 会回退 doc）。 */
  bodyPathFor(noteId: string, kind: "doc" | "usheet" | "bitable" | "board" | "ink"): string;
  assetDirFor(noteId: string): string;
  isSafeSegment(value: string): boolean;
  /** 远端 active（非回收站）= 他端显式恢复 ⇒ 退役本地未结算墓碑；与导入 DB 写同事务（失败回滚保留墓碑）。 */
  reviveTombstone(noteId: string): void;
  detectOrphans(noteId: string, content: string): void;
  /** 261228：导入正文后无条件重建缓存/FTS（旧行为只在缓存缺失时才生成，改名/同 hash 正文变化会留下旧索引）。 */
  rebuildNoteCaches(noteId: string, content: string): void;
  logImport(noteId: string, contentBytes: number, assetCount: number, startedAt: number): void;
}

interface FilePlacement {
  destination: string;
  backupPath: string | null;
  placed: boolean;
}

function placeFile(source: string, destination: string, backupDir: string | null, placements: FilePlacement[]): void {
  const backupPath = fs.existsSync(destination)
    ? backupDir
      ? path.join(backupDir, path.basename(destination))
      : `${destination}.previous-${process.pid}-${crypto.randomBytes(4).toString("hex")}`
    : null;
  const placement: FilePlacement = { destination, backupPath, placed: false };
  // 先登记再改位：旧文件一旦移到备份路径，后续 source→destination 的 rename 失败也必须能回滚它
  // （261227 failpoint 回归：旧实现只在整段成功后 push，rename 中途失败会丢原文件且泄漏备份）。
  placements.push(placement);

  if (backupPath) {
    fs.mkdirSync(path.dirname(backupPath), { recursive: true });
    fs.renameSync(destination, backupPath);
  }
  fs.renameSync(source, destination);
  placement.placed = true;
}

function rollbackPlacements(placements: FilePlacement[]): string[] {
  const failures: string[] = [];
  for (let index = placements.length - 1; index >= 0; index -= 1) {
    const placement = placements[index]!;
    try {
      if (placement.backupPath && fs.existsSync(placement.backupPath)) {
        if (fs.existsSync(placement.destination)) fs.rmSync(placement.destination, { force: true });
        fs.renameSync(placement.backupPath, placement.destination);
      } else if (placement.placed) {
        fs.rmSync(placement.destination, { force: true });
      }
    } catch {
      failures.push(placement.backupPath ?? placement.destination);
    }
  }
  return failures;
}

/** Owns remote note staging and atomic file placement; Store keeps the wrapper. */
export class RemoteImportRepository {
  constructor(private readonly deps: RemoteImportDeps) {}

  importNote(note: SyncNote, content: Buffer, assets: RemoteAsset[]): void {
    const startedAt = Date.now();
    const noteKind = normalizeNoteKind(note.kind);
    const lakePath = this.deps.bodyPathFor(note.id, noteKind);
    for (const asset of assets) {
      if (!this.deps.isSafeSegment(asset.filename)) {
        throw new AppError("InvalidInput", `无效的资源文件名: ${asset.filename}`);
      }
    }
    if (new Set(assets.map((asset) => asset.filename)).size !== assets.length) {
      throw new AppError("InvalidInput", "远端资源文件名重复");
    }

    const assetDir = assets.length > 0 ? this.deps.assetDirFor(note.id) : null;
    const lakeTmp = `${lakePath}.tmp-${process.pid}-${crypto.randomBytes(4).toString("hex")}`;
    const assetTmpDir = assetDir ? `${assetDir}.staging-${crypto.randomBytes(4).toString("hex")}` : null;
    const assetBackupDir = assetDir ? `${assetDir}.backup-${crypto.randomBytes(4).toString("hex")}` : null;
    const placements: FilePlacement[] = [];
    let committed = false;
    try {
      // 先完成文件落盘，再提交 DB。这样 rename 故障不会留下“DB 已 synced、正文文件不存在”的半状态。
      fs.writeFileSync(lakeTmp, content, "utf8");
      if (assetTmpDir) {
        fs.mkdirSync(assetTmpDir, { recursive: true });
        for (const asset of assets) fs.writeFileSync(path.join(assetTmpDir, asset.filename), asset.bytes);
      }

      fs.mkdirSync(path.dirname(lakePath), { recursive: true });
      placeFile(lakeTmp, lakePath, null, placements);

      if (assetTmpDir && assetDir) {
        fs.mkdirSync(assetDir, { recursive: true });
        for (const asset of assets) {
          const destination = path.join(assetDir, asset.filename);
          placeFile(path.join(assetTmpDir, asset.filename), destination, assetBackupDir, placements);
        }
        try { fs.rmdirSync(assetTmpDir); } catch { /* staging cleanup is best effort */ }
      }

      const transaction = this.deps.db.transaction(() => {
        const trashed = note.parentId === this.deps.trashNotebookId;
        // 261227：墓碑退役必须与导入写入同事务——旧实现在 Store.importRemoteNote 里先单独 DELETE，
        // 后续导入失败（DB/文件/校验）时未结算墓碑已被删掉，删除意图丢失。
        if (!note.trashedAt) this.deps.reviveTombstone(note.id);
        const trashedAt = trashed ? (note.trashedAt ?? null) : null;
        const deletedFrom = trashed ? (note.deletedFromParentId ?? null) : null;
        this.deps.db.prepare(
          `INSERT INTO notes(id,title,parent_id,sort_order,updated_at,is_dirty,is_conflict,deleted_at,is_locked,locked_at,trashed_at,deleted_from_parent_id,kind)
           VALUES(?,?,?,?,?,0,?,NULL,?,?,?,?,?)
           ON CONFLICT(id) DO UPDATE SET title=excluded.title,parent_id=excluded.parent_id,
             sort_order=excluded.sort_order,updated_at=excluded.updated_at,
             is_locked=excluded.is_locked,locked_at=excluded.locked_at,
             is_dirty=0,is_conflict=excluded.is_conflict,deleted_at=NULL,
             trashed_at=excluded.trashed_at,
             deleted_from_parent_id=CASE WHEN excluded.trashed_at IS NOT NULL THEN COALESCE(excluded.deleted_from_parent_id, notes.deleted_from_parent_id) ELSE excluded.deleted_from_parent_id END,
             kind=excluded.kind`
        ).run(note.id, note.title, note.parentId, note.sortOrder, note.updatedAt, note.isConflict ? 1 : 0,
          note.isEditLocked ? 1 : 0, note.editLockedAt ?? null, trashedAt, deletedFrom, noteKind);
        this.deps.db.prepare(
          `INSERT INTO tree_nodes(id,workspace_id,parent_id,node_type,title,note_file_id,sort_order,created_at,updated_at,deleted_at,is_dirty,is_conflict,icon,trashed_at,deleted_from_parent_id)
           VALUES(?,?,?,'note',?,?,?,?,?,NULL,0,?,?,?,?)
           ON CONFLICT(id) DO UPDATE SET parent_id=excluded.parent_id,title=excluded.title,
             sort_order=excluded.sort_order,updated_at=excluded.updated_at,
             deleted_at=NULL,is_dirty=0,is_conflict=excluded.is_conflict,icon=excluded.icon,
             trashed_at=excluded.trashed_at,
             deleted_from_parent_id=CASE WHEN excluded.trashed_at IS NOT NULL THEN COALESCE(excluded.deleted_from_parent_id, tree_nodes.deleted_from_parent_id) ELSE excluded.deleted_from_parent_id END`
        ).run(note.id, this.deps.workspaceId, note.parentId, note.title, note.id, note.sortOrder, note.updatedAt, note.updatedAt, note.isConflict ? 1 : 0, note.icon ?? null, trashedAt, deletedFrom);
      });
      transaction();
      committed = true;
      for (const placement of placements) {
        if (placement.backupPath) {
          try { fs.rmSync(placement.backupPath, { force: true }); } catch { /* best effort */ }
        }
      }
      if (assetBackupDir) {
        try { fs.rmSync(assetBackupDir, { recursive: true, force: true }); } catch { /* best effort */ }
      }
    } catch (error) {
      // DB 尚未提交时，按落位逆序恢复旧文件；恢复失败的备份必须保留。
      const rollbackFailures = rollbackPlacements(placements);
      if (assetDir) {
        try { if (fs.existsSync(assetDir) && fs.readdirSync(assetDir).length === 0) fs.rmdirSync(assetDir); } catch { /* best effort */ }
      }
      if (rollbackFailures.length > 0) {
        throw new AppError(
          "Internal",
          `远端导入回滚失败，已保留备份: ${rollbackFailures.join(", ")}；原错误: ${(error as Error).message}`,
        );
      }
      throw error;
    } finally {
      try { fs.rmSync(lakeTmp, { force: true }); } catch { /* best effort */ }
      if (assetTmpDir) { try { fs.rmSync(assetTmpDir, { recursive: true, force: true }); } catch { /* best effort */ } }
      if (!committed && assetBackupDir && fs.existsSync(assetBackupDir) && fs.readdirSync(assetBackupDir).length === 0) {
        try { fs.rmdirSync(assetBackupDir); } catch { /* best effort */ }
      }
    }

    const text = content.toString("utf8");
    try { this.deps.detectOrphans(note.id, text); }
    catch (error) { console.warn("[store] 导入后孤儿对账失败（不影响导入）:", error); }
    try { this.deps.rebuildNoteCaches(note.id, text); }
    catch (error) { console.warn("[store] 导入后缓存重建失败（不影响导入）:", error); }
    this.deps.logImport(note.id, content.length, assets.length, startedAt);
  }
}
