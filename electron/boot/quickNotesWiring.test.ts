import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import Database from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openQuickNotesWorkspace } from "./quickNotesWiring.js";
import { isQuickNotesUnavailableStore, QuickNotesStore } from "../quickNotes.js";
import { assertQuickNotesSyncAvailable, setQuickNotesAvailability } from "../quickNotesAvailability.js";
import { Store } from "../store.js";

vi.mock("../logger.js", async () => {
  const { createSilentLoggerScopes } = await import("../../src/core/logger.js");
  return { log: createSilentLoggerScopes() };
});

describe("桌面启动时的小记库标签所有权", () => {
  let root: string;
  let store: Store;
  let quickNotes: QuickNotesStore | undefined;

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "lake-tag-owner-"));
    store = new Store(root);
    store.bootstrap();
  });

  afterEach(() => {
    if (quickNotes && !isQuickNotesUnavailableStore(quickNotes)) quickNotes.databaseHandle.close();
    quickNotes = undefined;
    store.close();
    setQuickNotesAvailability({ mode: "ok" });
    fs.rmSync(root, { recursive: true, force: true });
  });

  it("新主库不创建标签表，历史主库有同名表时也只读取小记库", () => {
    const main = new Database(store.databasePath);
    try {
      expect(main.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'tag_%'").all()).toEqual([]);
      const seed = new QuickNotesStore(root);
      const current = seed.tagService.create("现行");
      const old = seed.tagService.create("旧快照");
      seed.documentTags.setNoteTags("doc", [current.id], "2026-11-06T00:00:00.000Z");
      seed.databaseHandle.close();

      main.exec(`
        CREATE TABLE tag_links(target_kind TEXT, target_id TEXT, tag_id TEXT, position INTEGER);
        CREATE TABLE tag_link_versions(target_kind TEXT, target_id TEXT, links_updated_at TEXT);
      `);
      main.prepare("INSERT INTO tag_links VALUES('note','doc',?,0)").run(old.id);
      main.prepare("INSERT INTO tag_link_versions VALUES('note','doc','2026-11-07T00:00:00.000Z')").run();

      const registerQuickNotesForV3 = vi.fn();
      quickNotes = openQuickNotesWorkspace({ workspaceRoot: () => root, store, registerQuickNotesForV3 });
      expect(registerQuickNotesForV3).toHaveBeenCalledWith(quickNotes);
      expect(quickNotes.documentTags.getDocumentTagIds("doc")).toEqual([current.id]);
      expect(quickNotes.documentTags.tagsUpdatedAt("doc")).toBe("2026-11-06T00:00:00.000Z");
    } finally {
      main.close();
    }
  });

  it("小记库无法打开时暂停同步，文档读写和复制照常工作", () => {
    const quickRoot = path.join(root, "quick-notes");
    fs.mkdirSync(quickRoot);
    fs.writeFileSync(path.join(quickRoot, "metadata.sqlite3"), "invalid sqlite database");
    const registerQuickNotesForV3 = vi.fn();

    quickNotes = openQuickNotesWorkspace({ workspaceRoot: () => root, store, registerQuickNotesForV3 });
    expect(isQuickNotesUnavailableStore(quickNotes)).toBe(true);
    expect(registerQuickNotesForV3).not.toHaveBeenCalled();
    expect(() => assertQuickNotesSyncAvailable()).toThrow("已暂停同步");
    expect(() => quickNotes!.documentTags.listAll()).toThrow("小记库不可用");

    const note = store.createNoteIn(store.defaultNotebookId(), "故障期间新建");
    const copy = store.duplicateNote(note.id);
    expect(store.readNote(copy.id).id).toBe(copy.id);
  });
});
