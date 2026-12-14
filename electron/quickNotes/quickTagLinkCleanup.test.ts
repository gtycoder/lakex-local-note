import Database from "better-sqlite3";
import { describe, expect, it } from "vitest";
import { cleanupQuickTagLinks } from "./tagLinks.js";

/** 261214：小记关系收敛（tagIds ∉ tags[] 的悬空 id 必须被清掉，且空目录保护不误删）。 */
function makeDb(): Database.Database {
  const db = new Database(":memory:");
  db.exec(`
    CREATE TABLE tag_links (target_kind TEXT NOT NULL, target_id TEXT NOT NULL, tag_id TEXT NOT NULL, position INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(target_kind, target_id, tag_id));
    CREATE TABLE tag_link_versions (target_kind TEXT NOT NULL, target_id TEXT NOT NULL, links_updated_at TEXT NOT NULL, PRIMARY KEY(target_kind, target_id));
  `);
  return db;
}
const deps = (db: Database.Database) => ({ db } as never);

describe("cleanupQuickTagLinks", () => {
  it("清掉指向不存在标签的关系并推进关系版本", () => {
    const db = makeDb();
    db.prepare("INSERT INTO tag_links VALUES('quickNote','q1','t1',0)").run();
    db.prepare("INSERT INTO tag_links VALUES('quickNote','q1','t_gone',1)").run();
    const r = cleanupQuickTagLinks(deps(db), new Set(["t1"]), "2026-12-14T00:00:00.000Z");
    expect(r).toEqual({ links: 1, tags: 1 });
    expect(db.prepare("SELECT tag_id FROM tag_links WHERE target_kind='quickNote'").all()).toEqual([{ tag_id: "t1" }]);
    expect(db.prepare("SELECT links_updated_at FROM tag_link_versions WHERE target_kind='quickNote' AND target_id='q1'").get()).toEqual({ links_updated_at: "2026-12-14T00:00:00.000Z" });
    db.close();
  });

  it("目录为空（未加载/降级）时跳过清理，不误删全部关系", () => {
    const db = makeDb();
    db.prepare("INSERT INTO tag_links VALUES('quickNote','q1','t1',0)").run();
    expect(cleanupQuickTagLinks(deps(db), new Set())).toEqual({ links: 0, tags: 0 });
    expect(db.prepare("SELECT COUNT(*) AS n FROM tag_links").get()).toEqual({ n: 1 });
    db.close();
  });
});
