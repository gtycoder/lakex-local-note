/**
 * 261214：小记孤儿资产账本（移动端）——与文档共用 orphan_assets 表，用 space='quickNotes' 区分。
 * 引用集来自正文 images[]（由调用方传入）；保存后对账，清理后删行；
 * cloud_deleted_at 跨对账保留（与桌面 quick_orphan_assets 同语义）。
 */
import type { MobileDb } from "./dbPortTypes";
import { mimeTypeForFilename } from "../../core/assetNaming.js";

export async function reconcileQuickOrphans(d: MobileDb, noteId: string, referenced: readonly string[], files: readonly string[]): Promise<void> {
  const refs = new Set(referenced);
  const previousRows = await d.prepare("SELECT filename, cloud_deleted_at FROM orphan_assets WHERE space='quickNotes' AND note_id=?").all(noteId) as Array<{ filename: string; cloud_deleted_at: string | null }>;
  const previous = new Map(previousRows.map((row) => [row.filename, row.cloud_deleted_at] as const));
  const insert = await d.prepare("INSERT INTO orphan_assets(note_id,filename,file_path,size,mime_type,detected_at,cloud_deleted_at,space) VALUES(?,?,?,?,?,?,?,?)");
  const now = new Date().toISOString();
  await d.transaction(async () => {
    await d.prepare("DELETE FROM orphan_assets WHERE space='quickNotes' AND note_id=?").run(noteId);
    for (const filename of files) {
      if (refs.has(filename)) continue;
      await insert.run(noteId, filename, "quick-notes/" + noteId + "/" + filename, 0, mimeTypeForFilename(filename), now, previous.get(filename) ?? null, "quickNotes");
    }
  });
}

export async function deleteQuickOrphanRow(d: MobileDb, noteId: string, filename: string): Promise<void> {
  await d.prepare("DELETE FROM orphan_assets WHERE space='quickNotes' AND note_id=? AND filename=?").run(noteId, filename);
}

export async function deleteQuickOrphanRowsForNote(d: MobileDb, noteId: string): Promise<void> {
  await d.prepare("DELETE FROM orphan_assets WHERE space='quickNotes' AND note_id=?").run(noteId);
}

export async function listQuickOrphanRows(d: MobileDb, noteId?: string): Promise<Array<{ noteId: string; filename: string; mimeType: string; cloudDeleted: boolean }>> {
  const rows = await d.prepare(
    "SELECT note_id, filename, mime_type, cloud_deleted_at FROM orphan_assets WHERE space='quickNotes'" + (noteId ? " AND note_id=?" : ""),
  ).all(...(noteId ? [noteId] : [])) as Array<{ note_id: string; filename: string; mime_type: string; cloud_deleted_at: string | null }>;
  return rows.map((row) => ({ noteId: row.note_id, filename: row.filename, mimeType: row.mime_type, cloudDeleted: row.cloud_deleted_at != null }));
}
