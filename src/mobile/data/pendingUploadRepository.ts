import { assetDirtyKey } from "../../core/assetDirty";
import { compareQuickNoteTagVersion } from "../../core/quickNoteTags";
import { TRASH_NOTEBOOK_ID } from "../../core/syncDecisions";
import { sameSyncTargetKey } from "../../core/firstEncounter";
import type { MobileV3Baseline } from "./v3StateRepository";
import type { MobileDb } from "./dbPortTypes";
import { readBaselineForPendingUploads } from "./v3BaselineFile";
import { PENDING_TAG_DELETES_KEY } from "./quickNoteTagsRepository";

const syncableNote = "is_purged=0 AND deleted_at IS NULL AND (cloud_deleted=0 OR restore_pending_at IS NOT NULL)";
const syncableQuickNote = "deleted_at IS NULL AND (cloud_deleted=0 OR restore_pending_at IS NOT NULL)";

function projectBaseline(baseline: MobileV3Baseline) {
  const docs = new Map(baseline.lake.notes.map((row) => [row.id, row.tagsUpdatedAt ?? ""]));
  const quick = new Map(baseline.quickNotes.items.map((row) => [row.id, row]));
  const folders = new Set(baseline.lake.folders.map((row) => row.id));
  const tags = new Map((baseline.quickNotes.tags ?? []).map((row) => [row.id, row]));
  const quickPurges = new Set(baseline.quickNotes.purged ?? []);
  return { docs, quick, folders, tags, quickPurges };
}

const projections = new WeakMap<MobileV3Baseline, ReturnType<typeof projectBaseline>>();

/** 只读本机元数据。正文、附件内容和远端都无需读取。 */
export async function hasPendingUploads(db: MobileDb, targetKey: string): Promise<boolean> {
  const dirty = await db.prepare(`SELECT
    EXISTS(SELECT 1 FROM notes WHERE is_dirty=1 AND ${syncableNote})
    OR EXISTS(SELECT 1 FROM folders WHERE is_dirty=1 AND id!=? AND cloud_deleted=0)
    OR EXISTS(SELECT 1 FROM quick_notes WHERE is_dirty=1 AND ${syncableQuickNote}) AS pending`).get(TRASH_NOTEBOOK_ID);
  if (dirty?.pending) return true;

  const saved = await readBaselineForPendingUploads(db);
  const baseline = saved && !saved.bootstrap && (!saved.targetKey || sameSyncTargetKey(saved.targetKey, targetKey)) ? saved : null;
  // 关系、目录删除和小记回收站有独立版本，不依赖正文的 is_dirty。
  // 回收站的行会保留，必须和已发布小记索引比对，不能一直把它当成待上传。
  const entries = await db.prepare(`
    SELECT 'tag' AS kind,id,updated_at AS version,name,created_at FROM tags
    UNION ALL SELECT 'docTag',v.target_id,v.links_updated_at,'','' FROM tag_link_versions v
      JOIN notes ON notes.id=v.target_id WHERE v.target_kind='note' AND ${syncableNote}
    UNION ALL SELECT 'quickTag',v.target_id,v.links_updated_at,'','' FROM tag_link_versions v
      JOIN quick_notes ON quick_notes.id=v.target_id WHERE v.target_kind='quickNote' AND ${syncableQuickNote}
    UNION ALL SELECT 'purge',id,'','','' FROM deleted_notes WHERE purged_at IS NOT NULL
    UNION ALL SELECT 'quickPurge',id,'','','' FROM quick_note_deleted WHERE purged_at IS NOT NULL
    UNION ALL SELECT 'quickTrash',id,deleted_at,'','' FROM quick_notes
      WHERE deleted_at IS NOT NULL AND ready_to_sync=1 AND cloud_deleted=0
    UNION ALL SELECT 'quickDelete',id,'','','' FROM quick_note_deleted WHERE purged_at IS NULL
    UNION ALL SELECT 'tagDelete',j.value,'','','' FROM device_state s, json_each(s.value) j WHERE s.key=?
    UNION ALL SELECT 'asset',notes.id,'','','' FROM device_state s, json_each(s.value) j
      JOIN notes ON notes.id=CASE j.type WHEN 'text' THEN j.value ELSE json_extract(j.value,'$.id') END
      WHERE s.key=? AND ${syncableNote}
    UNION ALL SELECT 'asset',quick_notes.id,'','','' FROM device_state s, json_each(s.value) j
      JOIN quick_notes ON quick_notes.id=CASE j.type WHEN 'text' THEN j.value ELSE json_extract(j.value,'$.id') END
      WHERE s.key=? AND ${syncableQuickNote}
  `).all(PENDING_TAG_DELETES_KEY, assetDirtyKey("lake"), assetDirtyKey("quickNotes"));

  if (!baseline) {
    if (entries.length) return true;
    // 新目标尚无基线，同步过的本机文档也可在首次相遇时上传。
    const local = await db.prepare(`SELECT
      EXISTS(SELECT 1 FROM notes WHERE ${syncableNote})
      OR EXISTS(SELECT 1 FROM folders WHERE id!=? AND cloud_deleted=0)
      OR EXISTS(SELECT 1 FROM quick_notes WHERE ${syncableQuickNote}) AS pending`).get(TRASH_NOTEBOOK_ID);
    return Boolean(local?.pending);
  }
  let projection = projections.get(baseline);
  if (!projection) {
    projection = projectBaseline(baseline);
    projections.set(baseline, projection);
  }
  const { docs, quick, folders, tags, quickPurges } = projection;
  for (const row of entries) {
    const id = String(row.id);
    const version = String(row.version);
    switch (row.kind) {
      case "asset": return true;
      case "tag": {
        const former = tags.get(id);
        if (!former || compareQuickNoteTagVersion({ id, name: String(row.name), createdAt: String(row.created_at), updatedAt: version }, former) > 0) return true;
        break;
      }
      case "docTag": if (version > (docs.get(id) ?? "")) return true; break;
      case "quickTag": if (version > (quick.get(id)?.tagsUpdatedAt ?? "")) return true; break;
      case "tagDelete": if (tags.has(id)) return true; break;
      case "purge": if (docs.has(id) || folders.has(id)) return true; break;
      case "quickTrash": if (quick.get(id)?.trashedAt !== version) return true; break;
      case "quickDelete": if (quick.has(id) && !quick.get(id)?.trashedAt) return true; break;
      case "quickPurge":
        if (!quickPurges.has(id)) return true;
        break;
    }
  }
  return false;
}
