import { describe, expect, it } from "vitest";
import { loadTrashSubtree, trashSubtree } from "./trashSubtree";
import { SqlJsAsyncDb, SqlJsDb } from "./sqliteDbWeb.js";
import { applyMobileSchema } from "./schema.js";
import { TRASH_SUBTREE_SCENARIOS } from "../../core/trashSubtreeScenarios.js";

describe("shared trash subtree scenarios", () => {
  for (const scenario of TRASH_SUBTREE_SCENARIOS) {
    it(scenario.title, async () => {
      const db = new SqlJsAsyncDb(await SqlJsDb.open());
      try {
        await applyMobileSchema(db);
        const folders = db.prepare("INSERT OR REPLACE INTO folders(id,title,parent_id,deleted_from_parent_id,trashed_at,updated_at,sort_order,node_type) VALUES(?,?,?,?,?,?,0,'group')");
        const notes = db.prepare("INSERT OR REPLACE INTO notes(id,title,parent_id,deleted_from_parent_id,trashed_at,updated_at,sort_order) VALUES(?,?,?,?,?,?,0)");
        for (const row of scenario.nodes) {
          const insert = row.kind === "folder" ? folders : notes;
          await insert.run(row.id, row.id, row.parent_id, row.deleted_from_parent_id ?? null, row.trashed_at ?? null, "2026-12-17T00:00:00Z");
        }
        const rows = await loadTrashSubtree(db, scenario.rootId);
        expect(rows.filter((row) => row.kind === "folder").map((row) => row.id).sort()).toEqual([...scenario.expect.folderIds].sort());
        expect(rows.filter((row) => row.kind === "note").map((row) => row.id).sort()).toEqual([...scenario.expect.noteIds].sort());
        expect(rows.map((row) => row.id).sort()).toEqual([...scenario.expect.allIds].sort());
      } finally { await db.close(); }
    });
  }
  it("small subtree edits stay scoped in a library of 5,000 documents and 10,000 asset records", async () => {
    const db = new SqlJsAsyncDb(await SqlJsDb.open());
    try {
      await applyMobileSchema(db);
      await db.prepare(`
        WITH RECURSIVE sequence(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM sequence WHERE i<5000)
        INSERT INTO notes(id,title,parent_id,sort_order,updated_at)
        SELECT 'scale-' || i, 'Doc ' || i, CASE WHEN i=2 THEN 'scale-1' ELSE 'notebook-personal' END,
          i, '2026-12-17T00:00:00Z' FROM sequence
      `).run();
      await db.prepare(`
        INSERT INTO orphan_assets(note_id,filename,file_path,size,mime_type)
        SELECT id, 'a.png', id || '/a.png', 1, 'image/png' FROM notes WHERE id LIKE 'scale-%'
        UNION ALL SELECT id, 'b.png', id || '/b.png', 1, 'image/png' FROM notes WHERE id LIKE 'scale-%'
      `).run();
      expect((await loadTrashSubtree(db, "scale-1")).map((row) => row.id).sort()).toEqual(["scale-1", "scale-2"]);
      await db.transaction(async () => trashSubtree(db, "scale-1"));
      expect(await db.prepare("SELECT COUNT(*) AS count FROM notes WHERE trashed_at IS NOT NULL").get()).toEqual({ count: 2 });
      expect(await db.prepare("SELECT COUNT(*) AS count FROM orphan_assets").get()).toEqual({ count: 10_000 });
    } finally { await db.close(); }
  });

});
