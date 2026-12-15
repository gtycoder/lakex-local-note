import path from "node:path";
import { describe, expect, it, vi } from "vitest";

vi.mock("sql.js/dist/sql-wasm.wasm?url", () => ({
  default: path.join(process.cwd(), "node_modules/sql.js/dist/sql-wasm.wasm"),
}));

import { applyMobileSchema } from "./schema.js";
import { recoverOrphanRemovals } from "./assetDirtyStore";
import { cleanAssets, type OrphanTarget } from "./orphanAssetCleanup";
import { listOrphanAssets } from "./orphanAssetRepository.js";
import { deleteDraftJournal, writeDraftJournal, writeNoteBody, writeQuickNoteBody } from "./noteBodies";
import { SqlJsAsyncDb, SqlJsDb } from "./sqliteDbWeb.js";

const image = "1797216425436_def67890.png";
const doc: OrphanTarget = { space: "lake", noteId: "doc", filename: image };
const quick: OrphanTarget = { ...doc, space: "quickNotes" };

async function fixture() {
  const db = new SqlJsAsyncDb(await SqlJsDb.open());
  await applyMobileSchema(db);
  await db.prepare("INSERT INTO notes(id,title,updated_at) VALUES('doc','Doc','now')").run();
  await deleteDraftJournal("doc");
  await writeNoteBody("doc", "doc", "<p>hello</p>");
  await writeQuickNoteBody("doc", JSON.stringify({ version: 3, text: "text", body: "<p>text</p>", images: [] }));
  const assets = new Map<string, Uint8Array>();
  async function add(target: OrphanTarget) {
    const key = (target.space === "quickNotes" ? "quick-notes/" : "") + target.noteId + "/" + target.filename;
    await db.prepare("INSERT INTO orphan_assets(space,note_id,filename,file_path,size,mime_type) VALUES(?,?,?,?,1,'image/png')")
      .run(target.space, target.noteId, target.filename, key);
    assets.set(key, new Uint8Array([1]));
  }
  await add(doc);
  await add(quick);
  const removeAssetFile = vi.fn(async (_key: string) => {});
  return { db, deps: { assets, removeAssetFile }, add };
}

describe("mobile orphan cleanup", () => {
  it("rechecks restored content, historical references and damaged history; keeps files on uncertainty", async () => {
    const { db, deps } = await fixture();
    await writeNoteBody("doc", "doc", '<img src="/doc/' + image + '">');
    expect((await cleanAssets(db, deps, [doc]))[0].status).toBe("protected");
    await writeNoteBody("doc", "doc", "<p></p>");
    await writeDraftJournal("doc", JSON.stringify({ noteId: "doc", content: image }));
    expect((await cleanAssets(db, deps, [doc]))[0].status).toBe("protected");
    await deleteDraftJournal("doc");
    await db.prepare("INSERT INTO note_history(note_id,file_path,content_hash,title,created_at,refs_json) VALUES('doc','h','hash','Doc','now',?)").run(JSON.stringify([image]));
    expect((await cleanAssets(db, deps, [doc]))[0].status).toBe("protected");
    await db.prepare("UPDATE note_history SET refs_json='broken'").run();
    expect((await cleanAssets(db, deps, [doc]))[0].status).toBe("failed");
    expect(deps.removeAssetFile).not.toHaveBeenCalled();
    expect(await listOrphanAssets(db)).toHaveLength(1);
  });

  it("protects an active quick-note draft, keeping lake and quick-note ledgers separate", async () => {
    const { db, deps } = await fixture();
    await db.prepare("INSERT INTO device_state VALUES('quick_note_draft_id','doc')").run();
    await writeDraftJournal("doc", JSON.stringify({ id: "doc", text: "", images: [{ filename: image }] }));
    const result = await cleanAssets(db, deps, [quick, doc]);
    expect(result.map(item => item.status)).toEqual(["protected", "deleted"]);
    expect(deps.removeAssetFile.mock.calls).toEqual([["doc/" + image]]);
    expect(await db.prepare("SELECT space FROM orphan_assets").all()).toEqual([{ space: "quickNotes" }]);
    expect(await db.prepare("SELECT value FROM device_state WHERE key='assets_dirty'").get()).toBeTruthy();
    expect(await db.prepare("SELECT value FROM device_state WHERE key='quick_assets_dirty'").get()).toBeUndefined();
  });

  it("only unregisters completed files and finishes a retry after a ledger write fails", async () => {
    const { db, deps, add } = await fixture();
    const other = { ...doc, filename: "other.png" };
    await add(other);
    deps.removeAssetFile.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error("disk error"));
    expect((await cleanAssets(db, deps, [doc, other])).map(item => item.status)).toEqual(["deleted", "failed"]);
    expect(await listOrphanAssets(db)).toMatchObject([{ filename: "other.png" }]);
    await db.exec("CREATE TRIGGER deny_dirty BEFORE UPDATE ON device_state WHEN NEW.key='assets_dirty' BEGIN SELECT RAISE(ABORT,'disk full'); END;");
    expect((await cleanAssets(db, deps, [other]))[0].status).toBe("failed");
    expect(await listOrphanAssets(db)).toHaveLength(1);
    await db.exec("DROP TRIGGER deny_dirty");
    expect((await cleanAssets(db, deps, [other]))[0].status).toBe("deleted");
    expect(await listOrphanAssets(db)).toHaveLength(0);
    await cleanAssets(db, deps, [other]);
    expect(deps.removeAssetFile.mock.calls).toHaveLength(4);
  });
});


it("重启后即使孤儿列表已重新对账，也能根据落盘意图结算缺失文件", async () => {
  const { db, deps } = await fixture();
  await db.exec("CREATE TRIGGER disk_full BEFORE INSERT ON device_state WHEN NEW.key='assets_dirty' BEGIN SELECT RAISE(ABORT,'full'); END;");
  expect((await cleanAssets(db, deps, [doc]))[0].status).toBe("failed");
  await db.exec("DROP TRIGGER disk_full");
  await db.prepare("DELETE FROM orphan_assets WHERE space='lake'").run();
  await recoverOrphanRemovals(db, "lake", async () => false);
  expect(await db.prepare("SELECT value FROM device_state WHERE key='assets_dirty'").get()).toBeTruthy();
  expect(await db.prepare("SELECT key FROM device_state WHERE key GLOB 'orphan_delete/*'").all()).toEqual([]);
  expect(deps.removeAssetFile).toHaveBeenCalledTimes(1);
});
