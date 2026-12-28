/**
 * 小记历史快照（261224）：冲突归档的唯一落点。
 *
 * 与文档 history（note_history + history/{id}/*.body.gz）同一模型：
 * - 快照正文 = 当时 .qnote 文件的 gzip 副本（与文档一样是「正文原文」）；
 * - 同 note + 同 content_hash 永久去重（重复冲突只留一份）；
 * - 冲突归档带 protected_until（默认 30 天），到期后跟其他快照统一走保留策略；
 * - 只存本机，不进 S3 / 便携包；
 * - 不加自动兜底快照（用户 261224 裁决：只做冲突快照）。
 */
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import crypto from "node:crypto";
import type { DbLike } from "../dbLike.js";
import type { QuickNotesQueries } from "../quickNotesQueries.js";
import type { QuickNotePaths } from "./context.js";
import type { QuickNoteSearchDeps } from "./searchIndex.js";
import { AppError } from "../../src/core/storeErrors.js";
import { isSafePathSegment } from "../../src/core/storeUtils.js";
import { selectHistoryDrops } from "../../src/core/storeUtils.js";
import {
  quickNoteHistoryAssetRefs,
  quickNoteHistorySnapshotFilename,
  type QuickNoteHistoryPreview,
  type QuickNoteHistorySummary,
} from "../../src/core/quickNoteHistory.js";
import { quickNoteHistorySnapshotRelativePath } from "../../src/core/noteBodyPaths.js";
import { validateQuickNoteContent, previewQuickNote } from "../quickNoteModel.js";
import { atomicWriteFile, itemPathOf, nowIso, sha256Hex } from "./context.js";
import { reconcileQuickOrphans } from "./orphans.js";
import { reindexQuickNoteFromDisk } from "./searchIndex.js";

export interface QuickNoteHistoryDeps {
  db: DbLike;
  paths: QuickNotePaths;
  queries: QuickNotesQueries;
  search: QuickNoteSearchDeps;
}

interface QuickNoteHistoryRow {
  id: number;
  note_id: string;
  file_path: string;
  content_hash: string;
  created_at: string;
  size: number;
  ref_count: number;
  protected_until: string | null;
}

function workspaceRootOf(paths: QuickNotePaths): string {
  return path.dirname(paths.root);
}

function snapshotAbsPath(paths: QuickNotePaths, filePath: string): string {
  return path.join(workspaceRootOf(paths), filePath);
}

function readSnapshotRaw(deps: QuickNoteHistoryDeps, row: QuickNoteHistoryRow): string {
  return zlib.gunzipSync(fs.readFileSync(snapshotAbsPath(deps.paths, row.file_path))).toString("utf8");
}

function historySummary(row: QuickNoteHistoryRow): QuickNoteHistorySummary {
  return {
    id: row.id,
    createdAt: row.created_at,
    size: row.size,
    contentHash: row.content_hash,
    refCount: row.ref_count,
    filePath: row.file_path,
    protectedUntil: row.protected_until,
  };
}

function getHistoryRow(deps: QuickNoteHistoryDeps, historyId: number): QuickNoteHistoryRow {
  const row = deps.db.prepare("SELECT id,note_id,file_path,content_hash,created_at,size,ref_count,protected_until FROM quick_note_history WHERE id=?").get(historyId) as QuickNoteHistoryRow | undefined;
  if (!row) throw new AppError("NotFound", "历史快照不存在");
  return row;
}

/** 创建时间单调递增（同毫秒内两条 > 按 created_at DESC 的排序不稳定；与文档 historyLifecycle 同口径）。 */
function nextCreatedAt(db: DbLike, noteId: string): string {
  let created = new Date().toISOString();
  const last = db.prepare("SELECT created_at FROM quick_note_history WHERE note_id=? ORDER BY created_at DESC LIMIT 1").get(noteId) as { created_at: string } | undefined;
  if (last && created <= last.created_at) {
    created = new Date(new Date(last.created_at).getTime() + 1).toISOString();
  }
  return created;
}

/**
 * 记一份小记历史快照（同 note + 同 content_hash 永久去重；重复时返回已有快照 id，
 * 让冲突同步记录的 history_ref 仍能指向可恢复的那一份）。
 * content 缺省时读该小记当前 .qnote 原文；正文文件缺失返回 null（与文档 createHistorySnapshot 同语义）。
 */
export function recordQuickNoteHistorySnapshot(
  deps: QuickNoteHistoryDeps,
  noteId: string,
  options: { protectedDays?: number; content?: string } = {},
): number | null {
  if (!isSafePathSegment(noteId)) throw new AppError("InvalidInput", "无效的小记 ID");
  let raw = options.content;
  if (raw === undefined) {
    try { raw = fs.readFileSync(itemPathOf(deps.paths, noteId), "utf8"); }
    catch { return null; }
  }
  const content = validateQuickNoteContent(JSON.parse(raw));
  const contentHash = sha256Hex(raw);
  const duplicate = deps.db.prepare("SELECT id,protected_until FROM quick_note_history WHERE note_id=? AND content_hash=? ORDER BY id DESC LIMIT 1").get(noteId, contentHash) as { id: number; protected_until: string | null } | undefined;
  if (duplicate) {
    // 重复命中旧快照也要把新的冲突保护期续上：新冲突发生 30 天后仍应可恢复，
    // 不能被旧快照较短的 protected_until 提前交给保留策略清掉。
    if (options.protectedDays && options.protectedDays > 0) {
      const nextProtected = new Date(Date.now() + options.protectedDays * 24 * 3600 * 1000).toISOString();
      if (!duplicate.protected_until || duplicate.protected_until < nextProtected) {
        deps.db.prepare("UPDATE quick_note_history SET protected_until=? WHERE id=?").run(nextProtected, Number(duplicate.id));
      }
    }
    return Number(duplicate.id);
  }

  const createdAt = nextCreatedAt(deps.db, noteId);
  const suffix = crypto.randomBytes(4).toString("hex");
  const filename = quickNoteHistorySnapshotFilename(createdAt, contentHash, suffix);
  const filePath = quickNoteHistorySnapshotRelativePath(noteId, filename);
  const abs = snapshotAbsPath(deps.paths, filePath);
  const gz = zlib.gzipSync(Buffer.from(raw, "utf8"), { level: 6 });
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  atomicWriteFile(abs, gz);
  const refs = quickNoteHistoryAssetRefs(content);
  const protectedUntil = options.protectedDays && options.protectedDays > 0
    ? new Date(new Date(createdAt).getTime() + options.protectedDays * 24 * 3600 * 1000).toISOString()
    : null;
  try {
    const info = deps.db.prepare(
      "INSERT INTO quick_note_history(note_id,file_path,content_hash,created_at,size,refs_json,ref_count,protected_until) VALUES(?,?,?,?,?,?,?,?)",
    ).run(noteId, filePath, contentHash, createdAt, gz.length, JSON.stringify(refs), refs.length, protectedUntil);
    return Number(info.lastInsertRowid);
  } catch (error) {
    try { fs.rmSync(abs, { force: true }); } catch { /* best effort */ }
    throw error;
  }
}

/** 某篇小记的历史快照列表（新→旧）。 */
export function listQuickNoteHistory(deps: QuickNoteHistoryDeps, noteId: string): QuickNoteHistorySummary[] {
  const rows = deps.db.prepare(
    "SELECT id,note_id,file_path,content_hash,created_at,size,ref_count,protected_until FROM quick_note_history WHERE note_id=? ORDER BY created_at DESC, id DESC",
  ).all(noteId) as QuickNoteHistoryRow[];
  return rows.map(historySummary);
}

/** 快照预览：解压 + 校验后返回 text/body（与文档 previewHistorySnapshot 同用途）。 */
export function previewQuickNoteHistory(deps: QuickNoteHistoryDeps, historyId: number): QuickNoteHistoryPreview | null {
  const row = deps.db.prepare("SELECT id,note_id,file_path,content_hash,created_at,size,ref_count,protected_until FROM quick_note_history WHERE id=?").get(historyId) as QuickNoteHistoryRow | undefined;
  if (!row) return null;
  try {
    const raw = readSnapshotRaw(deps, row);
    if (sha256Hex(raw) !== row.content_hash) return null;
    const content = validateQuickNoteContent(JSON.parse(raw));
    return { createdAt: row.created_at, contentHash: row.content_hash, text: content.text, body: content.body };
  } catch {
    return null;
  }
}

/** 恢复某个历史快照到同一篇小记（= 文档的 restoreHistory 语义：当前版本先留档，恢复版标脏下次同步上传）。 */
export function restoreQuickNoteHistory(deps: QuickNoteHistoryDeps, historyId: number): string {
  const row = getHistoryRow(deps, historyId);
  const noteId = row.note_id;
  if (!isSafePathSegment(noteId)) throw new AppError("InvalidInput", "历史快照的小记 ID 无效");
  deps.queries.readRow(noteId); // 小记不存在（已删/已 purge）→ NotFound，不静默复活
  let raw: string;
  try { raw = readSnapshotRaw(deps, row); }
  catch { throw new AppError("NotFound", "历史快照文件已缺失，无法恢复"); }
  if (sha256Hex(raw) !== row.content_hash) throw new AppError("InvalidInput", "历史快照文件校验失败，无法恢复");
  const content = validateQuickNoteContent(JSON.parse(raw));

  // 1) 恢复前留档当前版本（可反悔；同内容去重口径由 record 统一）。
  try { recordQuickNoteHistorySnapshot(deps, noteId); } catch { /* 当前版本留档失败不阻断恢复 */ }

  // 2) 正文原子写回 + 索引行同步更新；失败回滚正文文件。
  const itemPath = itemPathOf(deps.paths, noteId);
  let previousRaw: string | null = null;
  try { previousRaw = fs.readFileSync(itemPath, "utf8"); } catch { previousRaw = null; }
  atomicWriteFile(itemPath, raw);
  const now = nowIso();
  try {
    deps.db.prepare(
      "UPDATE quick_notes SET updated_at=?,preview_text=?,image_count=?,content_hash=?,is_dirty=1,is_conflict=0,asset_mimes=? WHERE id=?",
    ).run(now, previewQuickNote(content.text, content.images.length), content.images.length, row.content_hash,
      JSON.stringify([...new Set(content.images.map((image) => image.mimeType))]), noteId);
  } catch (error) {
    try { if (previousRaw !== null) atomicWriteFile(itemPath, previousRaw); } catch { /* best effort */ }
    throw error;
  }
  try { reindexQuickNoteFromDisk(deps.search, noteId); } catch { /* 派生索引重建失败不阻断恢复 */ }
  try { reconcileQuickOrphans(deps.db, deps.paths, noteId, content.images.map((image) => image.filename)); } catch { /* best effort */ }
  return noteId;
}

/** 261228：历史快照增删后按当前正文重算小记孤儿（与文档 reconcileOrphansForNote 同语义）；正文读不到则保留原登记。 */
function reconcileQuickOrphansAfterHistoryChange(deps: Pick<QuickNoteHistoryDeps, "db" | "paths">, noteId: string): void {
  let refs: string[];
  try {
    const content = validateQuickNoteContent(JSON.parse(fs.readFileSync(itemPathOf(deps.paths, noteId), "utf8")));
    refs = content.images.map((image) => image.filename);
  } catch { return; }
  try { reconcileQuickOrphans(deps.db, deps.paths, noteId, refs, { keepMissingRows: true }); }
  catch (error) { console.warn("[quick-notes] 历史快照变更后资源对账失败:", noteId, error); }
}

/** 删除一条小记历史快照（文件 + 行；与文档 deleteHistory 同一先文件后行顺序）。 */
export function deleteQuickNoteHistory(deps: QuickNoteHistoryDeps, historyId: number): void {
  const row = deps.db.prepare("SELECT id,note_id,file_path,content_hash,created_at,size,ref_count,protected_until FROM quick_note_history WHERE id=?").get(historyId) as QuickNoteHistoryRow | undefined;
  if (!row) throw new AppError("NotFound", "历史快照不存在");
  try { fs.rmSync(snapshotAbsPath(deps.paths, row.file_path), { force: true }); } catch { /* 文件缺失不阻断删行 */ }
  deps.db.prepare("DELETE FROM quick_note_history WHERE id=?").run(historyId);
  // 261228：解除最后的历史保护后，文件必须立刻进入 quick_orphan_assets（资源页可删），不能等下次保存。
  reconcileQuickOrphansAfterHistoryChange(deps, row.note_id);
}

/** 历史快照引用的小记资产文件名（保护它们不被孤儿清理误删，对齐文档 refs_json）。 */
export function listQuickNoteHistoryRefs(deps: QuickNoteHistoryDeps, noteId: string): Set<string> {
  const rows = deps.db.prepare("SELECT refs_json FROM quick_note_history WHERE note_id=?").all(noteId) as Array<{ refs_json: string }>;
  const out = new Set<string>();
  for (const row of rows) {
    try {
      const names: unknown = JSON.parse(row.refs_json);
      if (Array.isArray(names)) for (const name of names) if (typeof name === "string") out.add(name);
    } catch { /* 单条坏账跳过 */ }
  }
  return out;
}

/** 小记历史快照的保留策略（复用文档同一 selectHistoryDrops + protected_until 保护）。 */
export function cleanupQuickNoteHistory(
  deps: QuickNoteHistoryDeps,
  settings: { maxSnapshots: number; retentionDays: number },
): { deletedSnapshots: number; freedBytes: number } {
  let deletedSnapshots = 0;
  let freedBytes = 0;
  // 全表一次读，按 note 分组（旧实现按 note 做 SELECT，有 N 条历史的小记就 N 次查询）。
  const all = deps.db.prepare(
    "SELECT id,note_id,file_path,created_at,protected_until FROM quick_note_history ORDER BY note_id ASC, created_at ASC, id ASC",
  ).all() as Array<{ id: number; note_id: string; file_path: string; created_at: string; protected_until: string | null }>;
  const byNote = new Map<string, typeof all>();
  for (const row of all) {
    const group = byNote.get(row.note_id);
    if (group) group.push(row); else byNote.set(row.note_id, [row]);
  }
  const deleteById = deps.db.prepare("DELETE FROM quick_note_history WHERE id=?");
  for (const rows of byNote.values()) {
    if (rows.length === 0) continue;
    const nowIsoValue = new Date().toISOString();
    for (const r of rows) {
      if (r.protected_until != null && r.protected_until <= nowIsoValue) {
        deps.db.prepare("UPDATE quick_note_history SET protected_until=NULL WHERE id=?").run(r.id);
        r.protected_until = null;
      }
    }
    const drops = selectHistoryDrops(rows.map((r) => r.created_at), settings);
    const dropped: typeof rows = [];
    for (const r of rows) {
      if (!drops.has(r.created_at)) continue;
      if (r.protected_until != null && r.protected_until > nowIsoValue) continue;
      try {
        const p = snapshotAbsPath(deps.paths, r.file_path);
        if (fs.existsSync(p)) freedBytes += fs.statSync(p).size;
        fs.rmSync(p, { force: true });
      } catch { /* 文件删失败仍删行 */ }
      dropped.push(r);
    }
    if (dropped.length > 0) {
      deps.db.transaction(() => { for (const r of dropped) deleteById.run(r.id); })();
      deletedSnapshots += dropped.length;
      // 261228：保留策略清理也要重算小记孤儿（与手动删除同一收尾）。
      reconcileQuickOrphansAfterHistoryChange(deps, rows[0].note_id);
    }
  }
  return { deletedSnapshots, freedBytes };
}

/** 彻底删除一篇小记时连它的历史快照一起清（不留无法再打开的版本）。 */
export function deleteQuickNoteHistoryForNote(deps: Pick<QuickNoteHistoryDeps, "db" | "paths">, noteId: string): void {
  const rows = deps.db.prepare("SELECT id,file_path FROM quick_note_history WHERE note_id=?").all(noteId) as Array<{ id: number; file_path: string }>;
  for (const row of rows) {
    try { fs.rmSync(snapshotAbsPath(deps.paths, row.file_path), { force: true }); } catch { /* best effort */ }
  }
  deps.db.prepare("DELETE FROM quick_note_history WHERE note_id=?").run(noteId);
}
