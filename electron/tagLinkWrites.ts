import type { DbLike } from "./dbLike.js";

type TagTargetKind = "note" | "quickNote";

/** 调用方持有事务，关系替换与版本更新由同一个业务动作提交。 */
export function replaceTagLinks(db: DbLike, kind: TagTargetKind, targetId: string, tagIds: readonly string[]): void {
  db.prepare("DELETE FROM tag_links WHERE target_kind=? AND target_id=?").run(kind, targetId);
  const insert = db.prepare("INSERT OR IGNORE INTO tag_links(target_kind, target_id, tag_id, position) VALUES(?,?,?,?)");
  tagIds.forEach((tagId, position) => insert.run(kind, targetId, tagId, position));
}

export function writeTagLinkVersion(db: DbLike, kind: TagTargetKind, targetId: string, updatedAt: string): void {
  db.prepare(
    "INSERT INTO tag_link_versions(target_kind,target_id,links_updated_at) VALUES(?,?,?) ON CONFLICT(target_kind,target_id) DO UPDATE SET links_updated_at=excluded.links_updated_at",
  ).run(kind, targetId, updatedAt);
}
