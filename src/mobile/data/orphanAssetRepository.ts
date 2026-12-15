/**
 * 移动端孤儿资产：列举/删除「正文引用之外」的落盘资产文件（资源管理页数据源）。
 * 物理删除与最终引用检查在 orphanAssetCleanup.ts。
 */
import type { MobileDb } from "./dbPortTypes";

export interface OrphanAsset {
  id: number;
  noteId: string;
  filename: string;
  size: number;
  mimeType: string;
  detectedAt: string;
}

export interface OrphanAssetRepositoryDeps {
  assets: Map<string, Uint8Array>;
  removeAssetFile: (key: string) => Promise<void>;
}

function rowToOrphanAsset(row: {
  id: number;
  note_id: string;
  filename: string;
  size: number;
  mime_type: string;
  detected_at: string;
}): OrphanAsset {
  return {
    id: row.id,
    noteId: row.note_id,
    filename: row.filename,
    size: row.size,
    mimeType: row.mime_type,
    detectedAt: row.detected_at,
  };
}

export async function listOrphanAssets(d: MobileDb): Promise<OrphanAsset[]> {
  const rows = await d.prepare(
    "SELECT id, note_id, filename, size, mime_type, detected_at FROM orphan_assets WHERE space='lake' ORDER BY detected_at DESC",
  ).all() as Array<{
    id: number;
    note_id: string;
    filename: string;
    size: number;
    mime_type: string;
    detected_at: string;
  }>;
  return rows.map(rowToOrphanAsset);
}
