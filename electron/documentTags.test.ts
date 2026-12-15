import Database from "better-sqlite3";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DocumentTagsService } from "./documentTags.js";
import { QuickNoteTagLinksStore } from "./quickNoteTagLinksStore.js";

/**
 * 261105 P1：文档标签关系（小记库 tag_links/versions, target_kind='note'）单测。
 * 目录不在本服务（单一来源 = quick-notes 库 tags）；这里只测关系集合/版本/LWW/删除/合并/孤儿清理。
 */
const T1 = "2026-11-01T00:00:00.000Z";
const T2 = "2026-11-02T00:00:00.000Z";
const T3 = "2026-11-03T00:00:00.000Z";

describe("小记库中的文档标签关系", () => {
  let db: Database.Database;
  let documentTags: DocumentTagsService;
  let quick: QuickNoteTagLinksStore;

  beforeEach(() => {
    db = new Database(":memory:");
    quick = new QuickNoteTagLinksStore(db);
    documentTags = new DocumentTagsService(db);
  });
  afterEach(() => db.close());

  it("同库同 id 的两类关系各自合并与清空，同版本重放不覆盖", () => {
    const id = "same-target";
    db.exec("CREATE TABLE quick_notes (id TEXT PRIMARY KEY)");
    db.prepare("INSERT INTO quick_notes(id) VALUES(?)").run(id);
    const source = "t_aaaaaaaaaaaaaaaa";
    const destination = "t_bbbbbbbbbbbbbbbb";
    documentTags.setNoteTags(id, [source, destination], T1);
    quick.setForNote(id, [source], T1);
    expect(documentTags.mergeTag(source, destination, T2)).toBe(1);
    expect(documentTags.getDocumentTagIds(id)).toEqual([destination]);
    expect(quick.listFor(id)).toEqual([source]);
    expect(quick.replaceTag(source, destination, T2)).toEqual([id]);
    expect(quick.applyRemote(id, [source], T2, new Set())).toBe(false);
    expect(quick.listFor(id)).toEqual([destination]);

    expect(documentTags.applyRemote(id, [], T3)).toBe(true);
    expect(documentTags.getDocumentTagIds(id)).toEqual([]);
    expect(documentTags.tagsUpdatedAt(id)).toBe(T3);
    expect(documentTags.applyRemote(id, [source], T3)).toBe(false);
    expect(quick.listFor(id)).toEqual([destination]);
    expect(quick.tagsUpdatedAt(id)).toBe(T2);
  });

  it("整组替换 + 关系版本推进；保留传入顺序（本机视图）", () => {
    expect(documentTags.getDocumentTagIds("n1")).toEqual([]);
    expect(documentTags.setNoteTags("n1", ["t_aaaaaaaaaaaaaaaa", "t_bbbbbbbbbbbbbbbb"], T1)).toEqual(["t_aaaaaaaaaaaaaaaa", "t_bbbbbbbbbbbbbbbb"]);
    expect(documentTags.getDocumentTagIds("n1")).toEqual(["t_aaaaaaaaaaaaaaaa", "t_bbbbbbbbbbbbbbbb"]);
    expect(documentTags.tagsUpdatedAt("n1")).toBe(T1);
    expect(documentTags.setNoteTags("n1", ["t_bbbbbbbbbbbbbbbb", "t_aaaaaaaaaaaaaaaa"], T2)).toEqual(["t_bbbbbbbbbbbbbbbb", "t_aaaaaaaaaaaaaaaa"]);
    expect(documentTags.getDocumentTagIds("n1")).toEqual(["t_bbbbbbbbbbbbbbbb", "t_aaaaaaaaaaaaaaaa"]);
    expect(documentTags.listAll().get("n1")).toEqual(["t_bbbbbbbbbbbbbbbb", "t_aaaaaaaaaaaaaaaa"]);
    expect(documentTags.allTagsUpdatedAt().get("n1")).toBe(T2);
  });

  it("applyRemote LWW：版本旧不动；版本新 ⇒ 保留本机顺序、远端新增插最前（目录过滤交给 cleanupOrphans）", () => {
    documentTags.setNoteTags("n1", ["t_bbbbbbbbbbbbbbbb"], T2);
    expect(documentTags.applyRemote("n1", ["t_cccccccccccccccc"], T1)).toBe(false);
    expect(documentTags.getDocumentTagIds("n1")).toEqual(["t_bbbbbbbbbbbbbbbb"]);
    expect(documentTags.applyRemote("n1", ["t_3333333333333333", "t_cccccccccccccccc", "t_bbbbbbbbbbbbbbbb"], T3)).toBe(true);
    // 新增插最前（本机顺序保留）；目录不存在的 id 由后续 cleanupOrphans 收敛。
    expect(documentTags.getDocumentTagIds("n1")).toEqual(["t_3333333333333333", "t_cccccccccccccccc", "t_bbbbbbbbbbbbbbbb"]);
    expect(documentTags.tagsUpdatedAt("n1")).toBe(T3);
    expect(documentTags.cleanupOrphans(new Set(["t_bbbbbbbbbbbbbbbb", "t_cccccccccccccccc"]), "2026-11-05T00:00:00.000Z").links).toBe(1);
    expect(documentTags.getDocumentTagIds("n1")).toEqual(["t_cccccccccccccccc", "t_bbbbbbbbbbbbbbbb"]);
    expect(documentTags.applyRemote("n1", [], "2026-11-06T00:00:00.000Z")).toBe(true);
    expect(documentTags.getDocumentTagIds("n1")).toEqual([]);
  });

  it("删除标签：清该标签全部文档关系并推进受影响文档版本（删除可传播）", () => {
    documentTags.setNoteTags("n1", ["t_aaaaaaaaaaaaaaaa", "t_bbbbbbbbbbbbbbbb"], T1);
    expect(documentTags.removeTag("t_aaaaaaaaaaaaaaaa", T2)).toBe(1);
    expect(documentTags.getDocumentTagIds("n1")).toEqual(["t_bbbbbbbbbbbbbbbb"]);
    expect(documentTags.tagsUpdatedAt("n1")).toBe(T2);
    expect(documentTags.removeTag("t_missing")).toBe(0);
  });

  it("合并标签：源关系改指目标（去重、保留位置）并推进版本", () => {
    documentTags.setNoteTags("n1", ["t_aaaaaaaaaaaaaaaa", "t_bbbbbbbbbbbbbbbb"], T1);
    expect(documentTags.mergeTag("t_aaaaaaaaaaaaaaaa", "t_bbbbbbbbbbbbbbbb", T2)).toBe(1);
    expect(documentTags.getDocumentTagIds("n1")).toEqual(["t_bbbbbbbbbbbbbbbb"]);
    expect(documentTags.tagsUpdatedAt("n1")).toBe(T2);
  });

  it("启动自检：清理指向不存在标签的孤儿关系并推进版本（干净库零工作）", () => {
    documentTags.setNoteTags("n1", ["t_1111111111111111", "t_2222222222222222"], T1);
    documentTags.setNoteTags("n2", ["t_1111111111111111"], T1);
    expect(documentTags.cleanupOrphans(new Set(["t_1111111111111111"]), T2)).toEqual({ links: 1, tags: 1 });
    expect(documentTags.getDocumentTagIds("n1")).toEqual(["t_1111111111111111"]);
    expect(documentTags.tagsUpdatedAt("n1")).toBe(T2);
    expect(documentTags.getDocumentTagIds("n2")).toEqual(["t_1111111111111111"]);
    expect(documentTags.cleanupOrphans(new Set(["t_1111111111111111"]), T3)).toEqual({ links: 0, tags: 0 });
    expect(documentTags.tagsUpdatedAt("n2")).toBe(T1);
  });

  it("空目录保护：目录为空（降级/旧索引）时绝不清理现有关系，也不推进版本", () => {
    documentTags.setNoteTags("n1", ["t_1111111111111111"], T1);
    expect(documentTags.cleanupOrphans(new Set(), T2)).toEqual({ links: 0, tags: 0 });
    expect(documentTags.getDocumentTagIds("n1")).toEqual(["t_1111111111111111"]);
    expect(documentTags.tagsUpdatedAt("n1")).toBe(T1);
    // 真正的目录删除仍按传入的剩余集合清理（不是一刀切跳过所有清理）
    expect(documentTags.cleanupOrphans(new Set(["t_2222222222222222"]), T3)).toEqual({ links: 1, tags: 1 });
  });
});
