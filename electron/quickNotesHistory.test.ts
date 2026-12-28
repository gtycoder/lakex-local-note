import { beforeEach, describe, expect, it, vi } from "vitest";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { QuickNotesStore } from "./quickNotes.js";
import { cleanupQuickNoteHistory } from "./quickNotes/history.js";

const electronMock = vi.hoisted(() => ({ secrets: new Map<string, string>() }));
vi.mock("electron", () => ({
  safeStorage: {
    isEncryptionAvailable: () => true,
    encryptString: (value: string) => { const id = crypto.randomUUID(); electronMock.secrets.set(id, value); return Buffer.from(id); },
    decryptString: (value: Buffer) => electronMock.secrets.get(value.toString()) ?? "",
  },
  net: { fetch: vi.fn() },
}));

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
let root: string;
let quickNotes: QuickNotesStore;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "lake-quick-notes-history-test-"));
  quickNotes = new QuickNotesStore(root);
});

describe("小记历史快照（261224 冲突归档）", () => {
  it("同内容永久去重、列表/预览、30 天保护期", () => {
    const note = quickNotes.createQuickNote({ text: "v1", draftId: crypto.randomUUID(), stagedImageIds: [] });
    const first = quickNotes.archiveLocalToHistory(note.id);
    expect(first).not.toBeNull();
    expect(quickNotes.archiveLocalToHistory(note.id)).toBe(first);
    const list = quickNotes.listQuickNoteHistory(note.id);
    expect(list).toHaveLength(1);
    expect(list[0].id).toBe(Number(first));
    expect(list[0].contentHash).toBe(note.contentHash);
    expect(quickNotes.databaseHandle.prepare("SELECT name FROM sqlite_master WHERE type='index' AND name='uq_quick_note_history_hash'").get()).toBeTruthy();
    expect(() => quickNotes.databaseHandle.prepare("INSERT INTO quick_note_history(note_id,file_path,content_hash,created_at) VALUES (?,?,?,?)").run(note.id, "duplicate.body.gz", note.contentHash, new Date().toISOString())).toThrow();
    expect(list[0].protectedUntil).not.toBeNull();
    expect(Date.parse(list[0].protectedUntil!)).toBeGreaterThan(Date.now() + 29 * 24 * 3600 * 1000);
    // 重复冲突命中旧快照：保护期续到「本次冲突起 30 天」，不能沿用旧到期时间。
    quickNotes.databaseHandle.prepare("UPDATE quick_note_history SET protected_until='2020-01-01T00:00:00.000Z' WHERE id=?").run(list[0].id);
    expect(quickNotes.archiveLocalToHistory(note.id)).toBe(first);
    expect(Date.parse(quickNotes.listQuickNoteHistory(note.id)[0].protectedUntil!)).toBeGreaterThan(Date.now() + 29 * 24 * 3600 * 1000);
    expect(quickNotes.previewQuickNoteHistory(list[0].id)).toMatchObject({ text: "v1", contentHash: note.contentHash });
    expect(quickNotes.listQuickNoteTrash()).toHaveLength(0);
  });

  it("恢复 = 同篇同 id 回滚，先给当前版本留档，并标 dirty 等下次同步", () => {
    const note = quickNotes.createQuickNote({ text: "v1", draftId: crypto.randomUUID(), stagedImageIds: [] });
    const snapshotId = Number(quickNotes.archiveLocalToHistory(note.id));
    quickNotes.updateQuickNote(note.id, { text: "v2", draftId: crypto.randomUUID(), stagedImageIds: [] });
    expect(quickNotes.readQuickNote(note.id).content.text).toBe("v2");

    expect(quickNotes.restoreQuickNoteHistory(snapshotId)).toBe(note.id);
    const restored = quickNotes.readQuickNote(note.id);
    expect(restored.content.text).toBe("v1");
    expect(restored.syncState).toBe("local");
    // 恢复前自动把 v2 留档 ⇒ v1 原快照 + v2 备份快照
    const history = quickNotes.listQuickNoteHistory(note.id);
    expect(history).toHaveLength(2);
    expect(history.some((h) => h.contentHash === note.contentHash)).toBe(true);
    expect(history.map((h) => h.contentHash)).toContain(quickNotes.readQuickNote(note.id).contentHash);

    quickNotes.deleteQuickNoteHistory(snapshotId);
    expect(quickNotes.listQuickNoteHistory(note.id).map((h) => h.id)).not.toContain(snapshotId);
  });

  it("历史引用的资产不被小记孤儿清理；删掉快照后才回到孤儿账本", async () => {
    const draftId = crypto.randomUUID();
    const image = await quickNotes.stageImage(draftId, { bytes: [...PNG], filename: "history.png" });
    const note = quickNotes.createQuickNote({
      text: "有图",
      body: `<p class="ne-p"><card type="inline" name="image" value="data:${encodeURIComponent(JSON.stringify({ src: image.url }))}"></card></p>`,
      draftId,
      stagedImageIds: [image.id],
    });
    const stored = note.content.images[0].filename;
    const snapshotId = Number(quickNotes.archiveLocalToHistory(note.id));
    expect(quickNotes.listQuickNoteHistoryRefs(note.id).has(stored)).toBe(true);
    quickNotes.updateQuickNote(note.id, { text: "无图", body: "<p>无图</p>", draftId: crypto.randomUUID(), stagedImageIds: [], retainedImageIds: [note.content.images[0].id] });
    expect(quickNotes.listOrphanQuickAssets().map((o) => o.filename)).not.toContain(stored);
    quickNotes.deleteQuickNoteHistory(snapshotId);
    expect(quickNotes.listOrphanQuickAssets().map((o) => o.filename)).toContain(stored);
  });

  it("保留策略与文档同口径：保护期内不删，过期后按设置清理", () => {
    const note = quickNotes.createQuickNote({ text: "v1", draftId: crypto.randomUUID(), stagedImageIds: [] });
    const first = Number(quickNotes.archiveLocalToHistory(note.id));
    quickNotes.updateQuickNote(note.id, { text: "v2", draftId: crypto.randomUUID(), stagedImageIds: [] });
    const second = Number(quickNotes.archiveLocalToHistory(note.id));
    expect(quickNotes.cleanupQuickNoteHistory({ maxSnapshots: 1, retentionDays: 30 }).deletedSnapshots).toBe(0);
    quickNotes.databaseHandle.prepare("UPDATE quick_note_history SET protected_until=NULL, created_at='2020-01-01T00:00:00.000Z' WHERE id=?").run(first);
    quickNotes.databaseHandle.prepare("UPDATE quick_note_history SET protected_until=NULL, created_at='2020-01-02T00:00:00.000Z' WHERE id=?").run(second);
    const result = quickNotes.cleanupQuickNoteHistory({ maxSnapshots: 1, retentionDays: 30 });
    expect(result.deletedSnapshots).toBeGreaterThan(0);
    expect(quickNotes.listQuickNoteHistory(note.id).length).toBeLessThanOrEqual(1);
  });

  it("清理一次读全表，不再按 note 逐篇 SELECT（N+1 回归）", () => {
    const sqlLog: string[] = [];
    const db = {
      prepare: (sql: string) => { sqlLog.push(sql); return { all: () => [], run: () => ({ changes: 0 }) }; },
      transaction: (fn: () => void) => () => fn(),
    };
    const result = cleanupQuickNoteHistory({ db } as never, { maxSnapshots: 1, retentionDays: 30 });
    expect(result).toEqual({ deletedSnapshots: 0, freedBytes: 0 });
    expect(sqlLog.filter((sql) => sql.trim().startsWith("SELECT")).length).toBe(1);
  });

  it("彻底删除小记时连历史快照一起清掉", () => {
    const note = quickNotes.createQuickNote({ text: "要删", draftId: crypto.randomUUID(), stagedImageIds: [] });
    quickNotes.archiveLocalToHistory(note.id);
    expect(quickNotes.listQuickNoteHistory(note.id)).toHaveLength(1);
    quickNotes.deleteQuickNote(note.id);
    quickNotes.purgeQuickNote(note.id);
    expect(quickNotes.listQuickNoteHistory(note.id)).toHaveLength(0);
  });

  it("261228：删除历史快照立即重算 quick_orphan_assets；缺失行保留且可清理", async () => {
    const draftId = crypto.randomUUID();
    const image = await quickNotes.stageImage(draftId, { bytes: [...PNG], filename: "hist2.png" });
    const note = quickNotes.createQuickNote({
      text: "有图",
      body: '<p class="ne-p"><card type="inline" name="image" value="data:' + encodeURIComponent(JSON.stringify({ src: image.url })) + '"></card></p>',
      draftId,
      stagedImageIds: [image.id],
    });
    const filename = note.content.images[0].filename;
    const snapshotId = Number(quickNotes.archiveLocalToHistory(note.id));
    quickNotes.updateQuickNote(note.id, { text: "无图", body: "<p>无图</p>", draftId: crypto.randomUUID(), stagedImageIds: [], retainedImageIds: [note.content.images[0].id] });
    const countRows = () => (quickNotes.databaseHandle.prepare("SELECT COUNT(*) c FROM quick_orphan_assets WHERE note_id=? AND filename=?").get(note.id, filename) as { c: number }).c;
    expect(countRows()).toBe(0);
    quickNotes.deleteQuickNoteHistory(snapshotId);
    // 不调用 listOrphanQuickAssets（读时对账）：删除快照的路径必须已重算登记表
    expect(countRows()).toBe(1);
    const assetPath = path.join(root, "quick-notes", "assets", note.id, filename);
    expect(fs.existsSync(assetPath)).toBe(true);
    // 手动删磁盘文件 ⇒ 缺失行读时仍保留（fileMissing=true）并可清理
    fs.rmSync(assetPath);
    const listed = quickNotes.listOrphanQuickAssets().find((o) => o.noteId === note.id && o.filename === filename);
    expect(listed?.fileMissing).toBe(true);
    expect(quickNotes.cleanQuickAssets(note.id, [filename]).count).toBe(1);
    expect(countRows()).toBe(0);
  });
});
