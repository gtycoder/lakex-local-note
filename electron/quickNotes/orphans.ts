/**
 * 261214：小记孤儿资产对账（与文档 detectOrphans 语义一致，只是小记没有历史/草稿保护集）。
 *
 * 约定：
 *  - 引用集 = 正文 .qnote 的 images[]（正文读不到时调用方不调用，绝不猜）；
 *  - 孤儿 = quick-assets/{id}/ 里未被正文引用的文件；
 *  - 行落 quick_orphan_assets（同文档 orphan_assets 形状），保存/导入/恢复后整条重算；
 *  - cloud_deleted_at 跨对账保留（同一 filename 的行重建时继承旧标记）。
 * 只在保存/恢复/清理路径调用；同步热路径不读正文。
 */
import fs from "node:fs";
import path from "node:path";
import type { DbLike } from "../dbLike.js";
import { assetDirOf, type QuickNotePaths } from "./context.js";
import { mimeTypeForFilename } from "../../src/core/assetNaming.js";

export function reconcileQuickOrphans(db: DbLike, paths: QuickNotePaths, noteId: string, referenced: Iterable<string>): void {
  const refs = new Set(referenced);
  const dir = assetDirOf(paths, noteId);
  let entries: fs.Dirent[] = [];
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { entries = []; }
  const previous = new Map(
    (db.prepare("SELECT filename, cloud_deleted_at FROM quick_orphan_assets WHERE note_id=?").all(noteId) as Array<{ filename: string; cloud_deleted_at: string | null }>)
      .map((row) => [row.filename, row.cloud_deleted_at] as const),
  );
  const tx = db.transaction(() => {
    db.prepare("DELETE FROM quick_orphan_assets WHERE note_id=?").run(noteId);
    const insert = db.prepare(
      "INSERT INTO quick_orphan_assets(note_id,filename,file_path,size,mime_type,detected_at,cloud_deleted_at) VALUES(?,?,?,?,?,?,?)",
    );
    for (const entry of entries) {
      if (!entry.isFile() || entry.name.includes(".tmp-") || refs.has(entry.name)) continue;
      try {
        const stat = fs.statSync(path.join(dir, entry.name));
        insert.run(
          noteId,
          entry.name,
          "quick-notes/assets/" + noteId + "/" + entry.name,
          stat.size,
          mimeTypeForFilename(entry.name),
          stat.mtime.toISOString(),
          previous.get(entry.name) ?? null,
        );
      } catch { /* 读不到 stat 就跳过（下次保存再对账） */ }
    }
  });
  tx();
}
