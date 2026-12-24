import path from "node:path";
import { describe, expect, it, vi } from "vitest";

vi.mock("sql.js/dist/sql-wasm.wasm?url", () => ({ default: path.join(process.cwd(), "node_modules/sql.js/dist/sql-wasm.wasm") }));

import { applyMobileSchema } from "./schema.js";
import { SqlJsAsyncDb, SqlJsDb } from "./sqliteDbWeb.js";
import { readQuickNote, saveQuickNote, saveQuickNoteContent } from "./quickNotesRepository.js";
import { readQuickNoteBody } from "./noteBodies.js";
import {
  cleanupQuickNoteHistory,
  createQuickNoteHistorySnapshot,
  deleteQuickNoteHistory,
  listQuickNoteHistory,
  readQuickNoteHistory,
  restoreQuickNoteHistory,
} from "./quickNoteHistoryRepository.js";

async function fresh(): Promise<SqlJsAsyncDb> {
  const db = new SqlJsAsyncDb(await SqlJsDb.open());
  await applyMobileSchema(db);
  return db;
}

describe("移动端小记历史快照（261224）", () => {
  it("同内容去重 + 列表/预览 + 30 天保护期", async () => {
    const db = await fresh();
    await saveQuickNote(db, "q1", "v1", []);
    const raw = (await readQuickNoteBody("q1"))!;
    const first = await createQuickNoteHistorySnapshot(db, "q1", raw, { protectedDays: 30 });
    expect(first).not.toBeNull();
    expect(await createQuickNoteHistorySnapshot(db, "q1", raw)).toBe(first);
    const list = await listQuickNoteHistory(db, "q1");
    expect(list).toHaveLength(1);
    expect(list[0].protectedUntil).not.toBeNull();
    await expect(db.prepare("INSERT INTO quick_note_history(note_id,file_path,content_hash,created_at) VALUES (?,?,?,?)").run("q1", "duplicate.body.gz", list[0].contentHash, new Date().toISOString())).rejects.toThrow();
    await db.prepare("UPDATE quick_note_history SET protected_until='2020-01-01T00:00:00.000Z' WHERE id=?").run(list[0].id);
    expect(await createQuickNoteHistorySnapshot(db, "q1", raw, { protectedDays: 30 })).toBe(first);
    expect(Date.parse((await listQuickNoteHistory(db, "q1"))[0].protectedUntil!)).toBeGreaterThan(Date.now() + 29 * 24 * 3600 * 1000);
    expect((await readQuickNoteHistory(db, list[0].id))?.text).toBe("v1");
  });

  it("cleanup 一次全表 SELECT（N+1 回归）", async () => {
    const db = await fresh();
    for (const id of ["q1", "q2"]) await saveQuickNote(db, id, "v1", []);
    for (const id of ["q1", "q2"]) await createQuickNoteHistorySnapshot(db, id, (await readQuickNoteBody(id))!);
    const spy = vi.spyOn(db, "prepare");
    await cleanupQuickNoteHistory(db, { maxSnapshots: 20, retentionDays: 30 });
    const selects = spy.mock.calls.filter((args) => String(args[0]).trim().startsWith("SELECT")).length;
    spy.mockRestore();
    expect(selects).toBe(1);
  });

  it("恢复 = 同一篇小记同 id 回滚，先留当前版本，恢复后标 local", async () => {
    const db = await fresh();
    await saveQuickNote(db, "q1", "v1", []);
    const snapshotId = (await createQuickNoteHistorySnapshot(db, "q1", (await readQuickNoteBody("q1"))!))!;
    await saveQuickNoteContent(db, "q1", { text: "v2", body: "<p>v2</p>", images: [] });
    await db.prepare("UPDATE quick_notes SET is_conflict=1 WHERE id=?").run("q1");
    expect(await restoreQuickNoteHistory(db, snapshotId)).toBe("q1");
    expect((await readQuickNote(db, "q1"))?.content.text).toBe("v1");
    expect(await db.prepare("SELECT is_conflict, is_dirty FROM quick_notes WHERE id=?").get("q1")).toEqual({ is_conflict: 0, is_dirty: 1 });
    const list = await listQuickNoteHistory(db, "q1");
    expect(list).toHaveLength(2);
    await deleteQuickNoteHistory(db, snapshotId);
    expect((await listQuickNoteHistory(db, "q1")).some((h) => h.id === snapshotId)).toBe(false);
  });

  it("已 purge/不存在的小记不可用历史快照复活（不经过 saveQuickNoteContent 的 INSERT）", async () => {
    const db = await fresh();
    await saveQuickNote(db, "q-gone", "v1", []);
    const snap = (await createQuickNoteHistorySnapshot(db, "q-gone", (await readQuickNoteBody("q-gone"))!))!;
    await db.prepare("DELETE FROM quick_notes WHERE id=?").run("q-gone");
    await expect(restoreQuickNoteHistory(db, snap)).rejects.toThrow(/小记不存在/);
    expect(await db.prepare("SELECT 1 AS one FROM quick_notes WHERE id=?").get("q-gone")).toBeUndefined();
  });

  it("保留策略与文档同口径：保护期内不删，到期后按设置清理", async () => {
    const db = await fresh();
    await saveQuickNote(db, "q1", "v1", []);
    const first = (await createQuickNoteHistorySnapshot(db, "q1", (await readQuickNoteBody("q1"))!, { protectedDays: 30 }))!;
    await saveQuickNoteContent(db, "q1", { text: "v2", body: "<p>v2</p>", images: [] });
    const second = (await createQuickNoteHistorySnapshot(db, "q1", (await readQuickNoteBody("q1"))!))!;
    expect((await cleanupQuickNoteHistory(db, { maxSnapshots: 1, retentionDays: 30 })).deleted).toBe(0);
    await db.prepare("UPDATE quick_note_history SET protected_until=NULL, created_at='2020-01-01T00:00:00.000Z' WHERE id=?").run(first);
    await db.prepare("UPDATE quick_note_history SET created_at='2020-01-02T00:00:00.000Z' WHERE id=?").run(second);
    expect((await cleanupQuickNoteHistory(db, { maxSnapshots: 1, retentionDays: 30 })).deleted).toBeGreaterThan(0);
    expect((await listQuickNoteHistory(db, "q1")).length).toBeLessThanOrEqual(1);
  });
});
