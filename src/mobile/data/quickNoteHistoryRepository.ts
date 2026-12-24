/**
 * 移动端小记历史快照（261224，与桌面 electron/quickNotes/history.ts 同模型）：
 * - 正文 = 当时的 .qnote 原文 gzip 副本（Data/quick-notes/history/{id}/{filename}）；
 * - 行在 quick_note_history（与文档 note_history 分表，避免 join notes 的文档域语义）；
 * - 同 note + 同 content_hash 永久去重；冲突归档 protected_until 30 天（与文档一致）；
 * - 只存本机，不进 S3 / 便携包；不参与自动兜底快照（用户 261224：只做冲突快照）。
 */
import { sha256Sync } from "../../core/sha256Sync.js";
import { selectHistoryDrops } from "../../core/storeUtils.js";
import { validateQuickNoteContent, type StoredQuickNoteContent } from "../../core/quickNoteModel.js";
import {
  quickNoteHistoryAssetRefs,
  quickNoteHistorySnapshotFilename,
  type QuickNoteHistoryPreview,
  type QuickNoteHistorySummary,
} from "../../core/quickNoteHistory.js";
import { quickNoteHistorySnapshotRelativePath } from "../../core/noteBodyPaths.js";
import { readHistorySnapshot, writeHistorySnapshot, deleteHistorySnapshot, readQuickNoteBody } from "./noteBodies.js";
import { saveQuickNoteContent } from "./quickNotesRepository.js";
import { executeBatch, type MobileBatchStatement, type MobileDb } from "./dbPortTypes";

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

function summaryOf(row: QuickNoteHistoryRow): QuickNoteHistorySummary {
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

async function nextCreatedAt(d: MobileDb, noteId: string): Promise<string> {
  let created = new Date().toISOString();
  const last = await d.prepare("SELECT created_at FROM quick_note_history WHERE note_id=? ORDER BY created_at DESC LIMIT 1").get(noteId) as { created_at: string } | undefined;
  if (last && created <= last.created_at) created = new Date(new Date(last.created_at).getTime() + 1).toISOString();
  return created;
}

/** 记一份小记历史快照；同 note+hash 已有快照返回已有 id（供 sync_conflicts.history_ref 使用）。 */
export async function createQuickNoteHistorySnapshot(
  d: MobileDb,
  noteId: string,
  rawContent: string,
  meta: { protectedDays?: number } = {},
): Promise<number | null> {
  const content = validateQuickNoteContent(JSON.parse(rawContent));
  const contentHash = sha256Sync(new TextEncoder().encode(rawContent));
  const duplicate = await d.prepare("SELECT id,protected_until FROM quick_note_history WHERE note_id=? AND content_hash=? ORDER BY id DESC LIMIT 1")
    .get(noteId, contentHash) as { id: number; protected_until: string | null } | undefined;
  if (duplicate) {
    // 与桌面同口径：新的冲突命中同内容旧快照，也要把保护期往后续（新冲突同样享有 30 天）。
    if (meta.protectedDays && meta.protectedDays > 0) {
      const nextProtected = new Date(Date.now() + meta.protectedDays * 24 * 3600 * 1000).toISOString();
      if (!duplicate.protected_until || duplicate.protected_until < nextProtected) {
        await d.prepare("UPDATE quick_note_history SET protected_until=? WHERE id=?").run(nextProtected, Number(duplicate.id));
      }
    }
    return Number(duplicate.id);
  }

  const createdAt = await nextCreatedAt(d, noteId);
  const suffix = crypto.randomUUID().replace(/-/g, "").slice(0, 8);
  const filename = quickNoteHistorySnapshotFilename(createdAt, contentHash, suffix);
  const filePath = quickNoteHistorySnapshotRelativePath(noteId, filename);
  const size = await writeHistorySnapshot(filePath, rawContent);
  const refs = quickNoteHistoryAssetRefs(content);
  const protectedUntil = meta.protectedDays && meta.protectedDays > 0
    ? new Date(new Date(createdAt).getTime() + meta.protectedDays * 24 * 3600 * 1000).toISOString()
    : null;
  try {
    const res = await d.prepare(
      "INSERT INTO quick_note_history(note_id,file_path,content_hash,created_at,size,refs_json,ref_count,protected_until) VALUES(?,?,?,?,?,?,?,?)",
    ).run(noteId, filePath, contentHash, createdAt, size, JSON.stringify(refs), refs.length, protectedUntil);
    return Number(res.lastInsertRowid);
  } catch (error) {
    await deleteHistorySnapshot(filePath).catch(() => undefined);
    throw error;
  }
}

export async function listQuickNoteHistory(d: MobileDb, noteId: string): Promise<QuickNoteHistorySummary[]> {
  const rows = await d.prepare(
    "SELECT id,note_id,file_path,content_hash,created_at,size,ref_count,protected_until FROM quick_note_history WHERE note_id=? ORDER BY created_at DESC, id DESC",
  ).all(noteId) as unknown as QuickNoteHistoryRow[];
  return rows.map(summaryOf);
}

export async function readQuickNoteHistory(d: MobileDb, historyId: number): Promise<QuickNoteHistoryPreview | null> {
  const row = await d.prepare("SELECT id,note_id,file_path,content_hash,created_at,size,ref_count,protected_until FROM quick_note_history WHERE id=?").get(historyId) as QuickNoteHistoryRow | undefined;
  if (!row) return null;
  try {
    const raw = await readHistorySnapshot(row.file_path);
    if (raw == null || sha256Sync(new TextEncoder().encode(raw)) !== row.content_hash) return null;
    const content = validateQuickNoteContent(JSON.parse(raw));
    return { createdAt: row.created_at, contentHash: row.content_hash, text: content.text, body: content.body };
  } catch {
    return null;
  }
}

/** 恢复快照 = 同一篇小记就地回滚（当前版本先留档，恢复后标 is_dirty 走下次同步）。 */
export async function restoreQuickNoteHistory(d: MobileDb, historyId: number): Promise<string> {
  const row = await d.prepare("SELECT id,note_id,file_path,content_hash,created_at,size,ref_count,protected_until FROM quick_note_history WHERE id=?").get(historyId) as QuickNoteHistoryRow | undefined;
  if (!row) throw new Error("历史快照不存在");
  // 与桌面 readRow 对齐：小记行已不存在（已 purge/收尸）时历史快照不能把它 INSERT..ON CONFLICT 复活。
  const exists = await d.prepare("SELECT 1 AS one FROM quick_notes WHERE id=?").get(row.note_id);
  if (!exists) throw new Error("小记不存在，无法恢复历史快照");
  const raw = await readHistorySnapshot(row.file_path);
  if (raw == null) throw new Error("历史快照文件已缺失，无法恢复");
  if (sha256Sync(new TextEncoder().encode(raw)) !== row.content_hash) throw new Error("历史快照文件校验失败，无法恢复");
  const content: StoredQuickNoteContent = validateQuickNoteContent(JSON.parse(raw));
  const current = await readQuickNoteBody(row.note_id);
  if (current != null) {
    try { await createQuickNoteHistorySnapshot(d, row.note_id, current); } catch { /* 当前版本留档失败不阻断恢复 */ }
  }
  await saveQuickNoteContent(d, row.note_id, { text: content.text, body: content.body, images: content.images });
  // 桌面 restore 在同一 UPDATE 清 is_conflict；移动保存路径的 ON CONFLICT 不清 ⇒ 这里显式对齐。
  await d.prepare("UPDATE quick_notes SET is_conflict=0 WHERE id=?").run(row.note_id);
  return row.note_id;
}

export async function deleteQuickNoteHistory(d: MobileDb, historyId: number): Promise<void> {
  const row = await d.prepare("SELECT file_path FROM quick_note_history WHERE id=?").get(historyId) as { file_path: string } | undefined;
  if (row) await deleteHistorySnapshot(row.file_path).catch(() => undefined);
  await d.prepare("DELETE FROM quick_note_history WHERE id=?").run(historyId);
}

export async function listQuickNoteHistoryRefs(d: MobileDb, noteId: string): Promise<Set<string>> {
  const rows = await d.prepare("SELECT refs_json FROM quick_note_history WHERE note_id=?").all(noteId) as Array<{ refs_json: string }>;
  const out = new Set<string>();
  for (const row of rows) {
    try {
      const names: unknown = JSON.parse(row.refs_json);
      if (Array.isArray(names)) for (const name of names) if (typeof name === "string") out.add(name);
    } catch { /* 单条坏账跳过 */ }
  }
  return out;
}

/** 深度清理用：所有小记历史快照的云端资产 key（`quick-notes/assets/<noteId>/<filename>`）。 */
export async function listAllQuickNoteHistoryAssetRefs(d: MobileDb): Promise<Set<string>> {
  const rows = await d.prepare("SELECT note_id, refs_json FROM quick_note_history").all() as Array<{ note_id: string; refs_json: string }>;
  const out = new Set<string>();
  for (const row of rows) {
    try {
      const names: unknown = JSON.parse(row.refs_json);
      if (Array.isArray(names)) for (const name of names) if (typeof name === "string") out.add(`quick-notes/assets/${row.note_id}/${name}`);
    } catch { /* 单条坏账跳过 */ }
  }
  return out;
}

export async function cleanupQuickNoteHistory(d: MobileDb, settings: { maxSnapshots: number; retentionDays: number }): Promise<{ deleted: number }> {
  // 全表一次读，按 note 分组（旧实现每篇有历史的 note 都多一次桥往返）。
  const all = await d.prepare("SELECT id,note_id,file_path,created_at,protected_until FROM quick_note_history ORDER BY note_id ASC, created_at ASC, id ASC").all() as Array<{
    id: number; note_id: string; file_path: string; created_at: string; protected_until: string | null;
  }>;
  const byNote = new Map<string, typeof all>();
  for (const row of all) {
    const group = byNote.get(row.note_id);
    if (group) group.push(row); else byNote.set(row.note_id, [row]);
  }
  let deleted = 0;
  const statements: MobileBatchStatement[] = [];
  for (const rows of byNote.values()) {
    if (rows.length === 0) continue;
    const nowIsoValue = new Date().toISOString();
    for (const row of rows) {
      if (row.protected_until != null && row.protected_until <= nowIsoValue) {
        statements.push({ statement: "UPDATE quick_note_history SET protected_until=NULL WHERE id=?", values: [row.id] });
        row.protected_until = null;
      }
    }
    const drops = selectHistoryDrops(rows.map((row) => row.created_at), {
      maxSnapshots: settings.maxSnapshots,
      retentionDays: settings.retentionDays,
    });
    for (const row of rows) {
      if (!drops.has(row.created_at)) continue;
      if (row.protected_until != null && row.protected_until > nowIsoValue) continue;
      await deleteHistorySnapshot(row.file_path).catch(() => undefined);
      statements.push({ statement: "DELETE FROM quick_note_history WHERE id=?", values: [row.id] });
      deleted += 1;
    }
  }
  await executeBatch(d, statements);
  return { deleted };
}

export async function deleteQuickNoteHistoryForNote(d: MobileDb, noteId: string): Promise<void> {
  const rows = await d.prepare("SELECT file_path FROM quick_note_history WHERE note_id=?").all(noteId) as Array<{ file_path: string }>;
  for (const row of rows) await deleteHistorySnapshot(row.file_path).catch(() => undefined);
  await d.prepare("DELETE FROM quick_note_history WHERE note_id=?").run(noteId);
}
