import fs from "node:fs";
import { isSafePathSegment } from "../src/core/storeUtils.js";
import type { DbLike } from "./dbLike.js";
import { assetDirtyKey, orphanIntentKey, orphanIntentPrefix, markAssetChange, readAssetChanges, remainingAssetChanges, type AssetChange, type AssetSpace } from "../src/core/assetDirty.js";

export function readDirtyAssets(db: DbLike, space: AssetSpace): AssetChange[] {
  const row = db.prepare("SELECT value FROM device_state WHERE key=?").get(assetDirtyKey(space)) as { value: string } | undefined;
  return readAssetChanges(row?.value);
}

export function markDirtyAsset(db: DbLike, space: AssetSpace, id: string) {
  const entries = markAssetChange(readDirtyAssets(db, space), id);
  db.prepare("INSERT INTO device_state(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value")
    .run(assetDirtyKey(space), JSON.stringify(entries));
}

export function confirmDirtyAssets(db: DbLike, space: AssetSpace, confirmed: AssetChange[]) {
  db.transaction(() => {
    const current = readDirtyAssets(db, space);
    const remaining = remainingAssetChanges(current, confirmed);
    if (remaining.length === current.length) return;
    if (remaining.length === 0) db.prepare("DELETE FROM device_state WHERE key=?").run(assetDirtyKey(space));
    else db.prepare("UPDATE device_state SET value=? WHERE key=?").run(JSON.stringify(remaining), assetDirtyKey(space));
  })();
}

export function recordOrphanRemoval(db: DbLike, space: AssetSpace, id: string, filename: string) {
  db.prepare("INSERT OR IGNORE INTO device_state(key,value) VALUES(?,'1')").run(orphanIntentKey(space, id, filename));
}

export function settleOrphanRemovals(db: DbLike, space: AssetSpace, id: string, filenames: string[]) {
  const table = space === "lake" ? "orphan_assets" : "quick_orphan_assets";
  const clearIntent = db.prepare("DELETE FROM device_state WHERE key=?");
  const unregister = db.prepare("DELETE FROM " + table + " WHERE note_id=? AND filename=?");
  db.transaction(() => {
    let changed = false;
    for (const name of filenames) {
      if (!clearIntent.run(orphanIntentKey(space, id, name)).changes) continue;
      unregister.run(id, name);
      changed = true;
    }
    if (changed) markDirtyAsset(db, space, id);
  })();
}

export function recoverOrphanRemovals(db: DbLike, space: AssetSpace, pathFor: (id: string, name: string) => string) {
  const prefix = orphanIntentPrefix(space);
  const pending = db.prepare("SELECT key FROM device_state WHERE key GLOB ?").all(prefix + "*") as { key: string }[];
  for (const row of pending) {
    const parts = row.key.slice(prefix.length).split("/");
    if (parts.length !== 2 || !parts.every(isSafePathSegment)) continue;
    const [id, name] = parts;
    let present: boolean;
    try { present = !!fs.statSync(pathFor(id, name), { throwIfNoEntry: false }); }
    catch { continue; } // 路径暂不可读，留下意图供下轮核对。
    if (!present) settleOrphanRemovals(db, space, id, [name]);
  }
}
