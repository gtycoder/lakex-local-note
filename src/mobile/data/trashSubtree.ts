import { executeBatchInTransaction, type MobileBatchStatement, type MobileDb } from "./dbPortTypes";
import { hasSearchIndex } from "./searchIndex.js";
import { sqlParameterBatches } from "../../core/sqlParameterBatch.js";

export interface TrashSubtreeRow {
  id: string;
  parent_id: string | null;
  deleted_from_parent_id: string | null;
  trashed_at: string | null;
  title: string;
  sort_order: number;
  updated_at: string;
  kind: "folder" | "note";
  node_type: string;
  space: string | null;
  cloud_deleted: number;
}

/** UNION visits each ID once, including when an old parent chain contains a cycle. */
export async function loadTrashSubtree(d: MobileDb, rootId: string): Promise<TrashSubtreeRow[]> {
  return await d.prepare(`
    WITH RECURSIVE subtree(id) AS (
      SELECT ? WHERE EXISTS (SELECT 1 FROM folders WHERE id=?) OR EXISTS (SELECT 1 FROM notes WHERE id=?)
      UNION SELECT f.id FROM subtree s JOIN folders f ON f.parent_id=s.id
      UNION SELECT n.id FROM subtree s JOIN notes n ON n.parent_id=s.id
      UNION SELECT f.id FROM subtree s JOIN folders f ON f.deleted_from_parent_id=s.id WHERE f.trashed_at IS NOT NULL
      UNION SELECT n.id FROM subtree s JOIN notes n ON n.deleted_from_parent_id=s.id WHERE n.trashed_at IS NOT NULL
    )
    SELECT f.id,f.parent_id,f.deleted_from_parent_id,f.trashed_at,f.title,f.sort_order,f.updated_at,'folder' AS kind,f.node_type,f.space,f.cloud_deleted
      FROM subtree s JOIN folders f ON f.id=s.id
    UNION ALL
    SELECT n.id,n.parent_id,n.deleted_from_parent_id,n.trashed_at,n.title,n.sort_order,n.updated_at,'note','note',NULL,n.cloud_deleted
      FROM subtree s JOIN notes n ON n.id=s.id
  `).all(rootId, rootId, rootId) as unknown as TrashSubtreeRow[];
}

export async function appendTrashSearchDeletes(
  d: MobileDb, statements: MobileBatchStatement[], noteIds: string[],
): Promise<void> {
  if (!noteIds.length || !await hasSearchIndex(d)) return;
  for (const batch of sqlParameterBatches(noteIds)) {
    const placeholders = batch.map(() => "?").join(",");
    statements.push(
      { statement: `DELETE FROM notes_fts WHERE rowid IN (SELECT fts_rowid FROM search_index WHERE note_id IN (${placeholders}))`, values: batch },
      { statement: `DELETE FROM search_index WHERE note_id IN (${placeholders})`, values: batch },
    );
  }
}

/** Soft-delete both kinds of nodes in one transaction with their search entries. */
export async function trashSubtree(
  d: MobileDb, rootId: string, now = new Date().toISOString(), expectedKind?: TrashSubtreeRow["kind"],
): Promise<string[]> {
  const rows = await loadTrashSubtree(d, rootId);
  const root = rows.find((row) => row.id === rootId);
  if (!root || (expectedKind && root.kind !== expectedKind)) return [];
  const noteIds: string[] = [];
  const statements: MobileBatchStatement[] = [];
  for (const row of rows) {
    if (row.kind === "note") noteIds.push(row.id);
  }
  for (const table of ["folders", "notes"] as const) {
    const kind = table === "folders" ? "folder" : "note";
    const ids = rows.filter((row) => row.kind === kind && !row.trashed_at).map((row) => row.id);
    for (const batch of sqlParameterBatches(ids)) {
      const placeholders = batch.map(() => "?").join(",");
      statements.push({
        statement: `UPDATE ${table} SET trashed_at=?,updated_at=?,is_dirty=1,restore_pending_at=NULL,
          deleted_from_parent_id=COALESCE(deleted_from_parent_id,parent_id) WHERE id IN (${placeholders}) AND trashed_at IS NULL`,
        values: [now, now, ...batch],
      });
    }
  }
  await appendTrashSearchDeletes(d, statements, noteIds);
  await executeBatchInTransaction(d, statements);
  return noteIds;
}
