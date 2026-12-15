import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import Database from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OrphanLifecycle } from "./orphanLifecycle.js";
import type { AssetRepository } from "./assetRepository.js";

/**
 * 261214「云端已删除·仅本地」与「清理即发布」的设备侧护栏：
 *  - 标记只落在**已存在的孤儿行**上；引用回来（detectOrphans 正向对账）⇒ 行消失 ⇒ 标记自动消失；
 *  - 清理孤儿 ⇒ 写 assets_dirty（下一轮同步重发声明）；
 *  - 标记只影响「声明/上传」，不删本地文件（文件由用户清理动作处理）。
 */
let root = "";
let db: Database.Database;
let lifecycle: OrphanLifecycle;

const refs = { current: new Set<string>(), history: new Set<string>() };
const fakeRepo = {
  getProtectedRefs: () => new Set<string>([...refs.current, ...refs.history]),
  getCurrentContentRefs: () => new Set<string>(refs.current),
  getHistoryRefs: () => new Set<string>(refs.history),
  listNoteIdsWithHistory: () => [] as string[],
} as unknown as AssetRepository;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "lakex-orphan-"));
  db = new Database(":memory:");
  db.exec("CREATE TABLE orphan_assets (id INTEGER PRIMARY KEY AUTOINCREMENT, note_id TEXT NOT NULL, filename TEXT NOT NULL, file_path TEXT NOT NULL, size INTEGER NOT NULL, mime_type TEXT NOT NULL, detected_at TEXT NOT NULL DEFAULT (datetime('now')), cloud_deleted_at TEXT)");
  db.exec("CREATE TABLE device_state (key TEXT PRIMARY KEY, value TEXT)");
  refs.current = new Set(); refs.history = new Set();
  lifecycle = new OrphanLifecycle({
    db: db as never,
    root,
    noteAssetsDirFor: (id) => path.join(root, "note-assets", id),
    assetRepository: fakeRepo,
  });
});

afterEach(() => { db.close(); fs.rmSync(root, { recursive: true, force: true }); });

function addFile(noteId: string, filename: string, body: string) {
  const dir = path.join(root, "note-assets", noteId);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, filename), body);
  db.prepare("INSERT INTO orphan_assets(note_id,filename,file_path,size,mime_type) VALUES(?,?,?,?,?)")
    .run(noteId, filename, "note-assets/" + noteId + "/" + filename, body.length, "image/png");
}

describe("261214 资产「云端已删除·仅本地」", () => {
  it("标记只落在已有孤儿行；listCloudDeletedAssets 只返回被标记的", () => {
    addFile("n1", "1797216425436_abc12345.png", "AAA");
    addFile("n1", "1797216425436_def67890.png", "BBB");
    lifecycle.markAssetsCloudDeleted("n1", ["1797216425436_abc12345.png", "not-orphan.png"]);
    expect(lifecycle.listCloudDeletedAssets("n1")).toEqual(["1797216425436_abc12345.png"]);
  });

  it("引用回来（孤儿行被撤）⇒ 标记随行消失（= 恢复上传的入口）", () => {
    addFile("n1", "1797216425436_abc12345.png", "AAA");
    lifecycle.markAssetsCloudDeleted("n1", ["1797216425436_abc12345.png"]);
    // detectOrphans：正文引用了 a.png ⇒ 撤登记（行消失）
    refs.current = new Set(["1797216425436_abc12345.png"]);
    lifecycle.detectOrphans("n1", '<p><card value="http://127.0.0.1:19876/n1/1797216425436_abc12345.png"></card></p>');
    expect(lifecycle.listCloudDeletedAssets("n1")).toEqual([]);
    expect(fs.existsSync(path.join(root, "note-assets", "n1", "1797216425436_abc12345.png"))).toBe(true);
  });

  it("清理孤儿 ⇒ 删文件 + 写 assets_dirty（下一轮重发声明），标记不受影响", () => {
    addFile("n1", "1797216425436_abc12345.png", "AAA");
    addFile("n1", "1797216425436_def67890.png", "BBB");
    lifecycle.markAssetsCloudDeleted("n1", ["1797216425436_abc12345.png"]);
    const r = lifecycle.cleanNoteOrphans("n1", ["1797216425436_def67890.png"]);
    expect(r.count).toBe(1);
    expect(lifecycle.listAssetChanges().map(entry => entry.id)).toContain("n1");
    expect(fs.existsSync(path.join(root, "note-assets", "n1", "1797216425436_def67890.png"))).toBe(false);
    // 标记不因清理别的文件而丢；被清理的文件行消失（本地私有副本由用户动作删除）
    expect(lifecycle.listCloudDeletedAssets("n1")).toEqual(["1797216425436_abc12345.png"]);
    lifecycle.confirmAssetChanges(lifecycle.listAssetChanges());
    expect(lifecycle.listAssetChanges().map(entry => entry.id)).toEqual([]);
  });
});
it("全局清理只读一次同一文档的保护集，旧轮确认不会覆盖新清理", () => {
  for (let i = 0; i < 300; i++) addFile("n1", i + ".png", "x");
  const read = vi.spyOn(fakeRepo, "getProtectedRefs");
  try {
    expect(lifecycle.cleanOrphanAssets()).toMatchObject({ count: 300, freedBytes: 300 });
    expect(read).toHaveBeenCalledTimes(1);
    const first = lifecycle.listAssetChanges();
    expect(first.map(item => item.id)).toEqual(["n1"]);
    addFile("n1", "later.png", "x");
    lifecycle.cleanOrphanAssets();
    lifecycle.confirmAssetChanges(first);
    expect(lifecycle.listAssetChanges()[0].version).not.toBe(first[0].version);
  } finally { read.mockRestore(); }
});

it("文件已删而数据库写入失败，重启后的读取能恢复拥有者标记", () => {
  addFile("n1", "a.png", "x");
  db.exec("CREATE TRIGGER disk_full BEFORE INSERT ON device_state WHEN NEW.key='assets_dirty' BEGIN SELECT RAISE(ABORT,'full'); END");
  expect(() => lifecycle.cleanOrphanAssets()).toThrow("full");
  expect(fs.existsSync(path.join(root, "note-assets/n1/a.png"))).toBe(false);
  db.exec("DROP TRIGGER disk_full");
  db.prepare("DELETE FROM orphan_assets").run(); // 模拟重启后列表先做过对账
  expect(lifecycle.listAssetChanges().map(entry => entry.id)).toEqual(["n1"]);
  expect(db.prepare("SELECT key FROM device_state WHERE key GLOB 'orphan_delete/*'").all()).toEqual([]);
});
