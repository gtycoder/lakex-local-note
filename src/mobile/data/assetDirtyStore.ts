import { isSafePathSegment } from "../../core/storeUtils";
import { assetDirtyKey, orphanIntentKey, orphanIntentPrefix, readAssetChanges, markAssetChange, remainingAssetChanges, type AssetChange, type AssetSpace } from "../../core/assetDirty";
import type { MobileDb } from "./dbPortTypes";

async function readRow(db: MobileDb, space: AssetSpace) {
  return await db.prepare("SELECT value FROM device_state WHERE key=?").get(assetDirtyKey(space)) as { value: string } | undefined;
}

export async function readDirtyAssets(db: MobileDb, space: AssetSpace) {
  return readAssetChanges((await readRow(db, space))?.value);
}

/** 跨异步边界用原值做条件更新，避免并行结算抹掉其他写入。 */
async function updateDirtyAssets(db: MobileDb, space: AssetSpace, update: (entries: AssetChange[]) => AssetChange[]) {
  const key = assetDirtyKey(space);
  for (;;) {
    const row = await readRow(db, space);
    const current = readAssetChanges(row?.value);
    const next = update(current);
    if (current.length === next.length && current.every((entry, i) => entry === next[i])) return;
    const json = JSON.stringify(next);
    const write = row
      ? await db.prepare("UPDATE device_state SET value=? WHERE key=? AND value=?").run(json, key, row.value)
      : await db.prepare("INSERT OR IGNORE INTO device_state(key,value) VALUES(?,?)").run(key, json);
    if (write.changes > 0) return;
  }
}

export function markDirtyAsset(db: MobileDb, space: AssetSpace, id: string) {
  return updateDirtyAssets(db, space, current => markAssetChange(current, id));
}

export function confirmDirtyAssets(db: MobileDb, space: AssetSpace, confirmed: AssetChange[]) {
  return updateDirtyAssets(db, space, current => remainingAssetChanges(current, confirmed));
}

export async function settleRemoval(db: MobileDb, { space, noteId, filename }: { space: AssetSpace; noteId: string; filename: string }) {
  await db.transaction(async () => {
    const intent = await db.prepare("DELETE FROM device_state WHERE key=?").run(orphanIntentKey(space, noteId, filename));
    if (!intent.changes) return;
    await markDirtyAsset(db, space, noteId);
    await db.prepare("DELETE FROM orphan_assets WHERE space=? AND note_id=? AND filename=?").run(space, noteId, filename);
  });
}

/** 只结算上次已确认要清理且物理上已经消失的文件；恢复过程本身不删文件。 */
export async function recoverOrphanRemovals(db: MobileDb, space: AssetSpace, exists: (key: string) => Promise<boolean>) {
  const prefix = orphanIntentPrefix(space);
  const pending = await db.prepare("SELECT key FROM device_state WHERE key GLOB ?").all(prefix + "*");
  for (const row of pending) {
    const parts = String(row.key).slice(prefix.length).split("/");
    if (parts.length !== 2 || !parts.every(isSafePathSegment)) continue;
    const [noteId, filename] = parts;
    const key = (space === "lake" ? "" : "quick-notes/") + noteId + "/" + filename;
    let present: boolean;
    try { present = await exists(key); } catch { continue; }
    if (!present) await settleRemoval(db, { space, noteId, filename });
  }
}
