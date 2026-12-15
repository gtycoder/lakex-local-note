import { randomUuid } from "./randomId.js";

export type AssetSpace = "lake" | "quickNotes";
export interface AssetChange { id: string; version: string }

export function assetDirtyKey(space: AssetSpace): string {
  return space === "lake" ? "assets_dirty" : "quick_assets_dirty";
}

/** 旧库只有 ID，第一次再次变更即获得新版本。坏账须报错，避免覆盖尚未确认的条目。 */
export function readAssetChanges(value: string | undefined): AssetChange[] {
  if (value === undefined) return [];
  const entries: unknown = JSON.parse(value);
  if (!Array.isArray(entries)) throw new Error("设备附件变更记录损坏");
  return entries.map(entry => {
    if (typeof entry === "string") return { id: entry, version: "" };
    if (typeof entry?.id === "string" && typeof entry.version === "string") return { id: entry.id, version: entry.version };
    throw new Error("设备附件变更记录损坏");
  });
}

export function markAssetChange(current: AssetChange[], id: string): AssetChange[] {
  return [...current.filter(entry => entry.id !== id), { id, version: randomUuid() }];
}

export function remainingAssetChanges(current: AssetChange[], confirmed: AssetChange[]): AssetChange[] {
  const versions = new Map(confirmed.map(entry => [entry.id, entry.version]));
  return current.filter(entry => versions.get(entry.id) !== entry.version);
}

/** 仅设备本地的删除意图位于独立键，跨文件操作与 SQL 提交之间的崩溃窗口。 */
export function orphanIntentPrefix(space: AssetSpace): string {
  return "orphan_delete/" + space + "/";
}

export function orphanIntentKey(space: AssetSpace, id: string, filename: string): string {
  return orphanIntentPrefix(space) + id + "/" + filename;
}
