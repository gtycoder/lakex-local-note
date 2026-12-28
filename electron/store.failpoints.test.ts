/**
 * 桌面 Store 写路径事务故障注入（261227）：真实 Store + 临时目录 + SQLite trigger RAISE(ABORT) / 可控 FS。
 *
 * 覆盖五条高风险写路径的关键步骤失败：
 *  1) 移动（moveTreeNode / moveTreeNodeOrdered）；
 *  2) 删除/移入回收站（deleteTreeNode 级联 + FTS）；
 *  3) 恢复（restoreTrashItem 级联 / 墓碑退役 / 日记分组补建）；
 *  4) 导入与新建文档落盘（createNoteInAtTopWithContent / importRemoteNote）；
 *  5) 日记与格式转换（openDiaryDate / convertDiaryNoteToQuickNote / convertQuickNoteToLake）。
 *
 * 每条失败路径都断言：无半成品行/文件、事务回滚、旧数据不丢、无幽灵元数据、幂等重试或后续恢复可继续。
 * 故障只存在于测试侧（trigger / spy），生产运行路径没有危险开关。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import Database from "better-sqlite3";
import { Store } from "./store.js";
import { QuickNotesStore } from "./quickNotes.js";
import { convertDiaryNoteToQuickNote } from "./diaryQuickNoteConversion.js";
import { convertQuickNoteToLake } from "./quickNoteConversion.js";
import { applyBatchNotesItems } from "./ipc/registerBatchNotes.js";

vi.mock("electron", () => ({
  safeStorage: {
    isEncryptionAvailable: () => false,
    encryptString: (value: string) => Buffer.from(value),
    decryptString: (buf: Buffer) => buf.toString(),
  },
  net: { fetch: vi.fn() },
}));

type RawDb = InstanceType<typeof Database>;
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");

let root: string;
let store: Store;
let quickNotes: QuickNotesStore;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "lake-store-failpoints-"));
  store = new Store(root);
  quickNotes = new QuickNotesStore(root);
});

afterEach(() => {
  try { store.close(); } catch { /* ignore */ }
  fs.rmSync(root, { recursive: true, force: true });
});

// ===== 故障注入工具（只在测试侧）=====
function mainPath(): string { return path.join(root, "metadata.sqlite3"); }
function quickPath(): string { return path.join(root, "quick-notes", "metadata.sqlite3"); }
function withMainDb<T>(fn: (db: RawDb) => T): T {
  const db = new Database(mainPath());
  try { return fn(db); } finally { db.close(); }
}
function withQuickDb<T>(fn: (db: RawDb) => T): T {
  const db = new Database(quickPath());
  try { return fn(db); } finally { db.close(); }
}
/** 在主库/小记库安装 failpoint trigger（SQLite RAISE(ABORT) 会中止当前语句并冒泡到外层事务）。 */
function arm(dbKind: "main" | "quick", sql: string): void {
  const run = (db: RawDb) => db.exec(sql);
  if (dbKind === "main") withMainDb(run); else withQuickDb(run);
}
function dropTrigger(dbKind: "main" | "quick", name: string): void {
  const run = (db: RawDb) => db.exec(`DROP TRIGGER IF EXISTS ${name}`);
  if (dbKind === "main") withMainDb(run); else withQuickDb(run);
}
/** 用 finally 保证 trigger 被摘除，避免污染后续重试与断言。 */
function withTrigger(dbKind: "main" | "quick", name: string, sql: string, fn: () => void): void {
  arm(dbKind, sql);
  try { fn(); } finally { dropTrigger(dbKind, name); }
}

function mainSnapshot(ids: string[]) {
  return withMainDb((db) => {
    const ph = ids.map(() => "?").join(",");
    return {
      tree: db.prepare(`SELECT id,parent_id,sort_order,title,note_file_id,icon,space,trashed_at,deleted_from_parent_id,deleted_at,updated_at,is_dirty,is_purged,cloud_deleted,restore_pending_at FROM tree_nodes WHERE id IN (${ph}) ORDER BY id`).all(...ids),
      notes: db.prepare(`SELECT id,title,parent_id,sort_order,updated_at,is_dirty,is_conflict,is_locked,locked_at,trashed_at,deleted_from_parent_id,deleted_at,is_purged,cloud_deleted,restore_pending_at,md_cache,text_cache,kind FROM notes WHERE id IN (${ph}) ORDER BY id`).all(...ids),
    };
  });
}

function snapshotAllMain() {
  return withMainDb((db) => ({
    tree: db.prepare("SELECT * FROM tree_nodes ORDER BY id").all(),
    notes: db.prepare("SELECT * FROM notes ORDER BY id").all(),
    deleted: db.prepare("SELECT * FROM deleted_notes ORDER BY id").all(),
    search: db.prepare("SELECT note_id,fts_rowid,title_hash,body_hash FROM search_index ORDER BY note_id").all(),
  }));
}

function searchIds(query: string): string[] { return store.searchNotes(query).map((item) => item.id); }

/** 递归列出 root 下所有文件（相对路径），用于「无半成品/无备份残留」的整树对拍。 */
function listFiles(relDir: string): string[] {
  const base = path.join(root, relDir);
  if (!fs.existsSync(base)) return [];
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else out.push(path.relative(root, full));
    }
  };
  const stat = fs.statSync(base);
  if (stat.isFile()) return [path.relative(root, base)];
  walk(base);
  return out.sort();
}
/** 原子写临时文件 / 备份目录 / staging 目录的残留扫描。 */
function leftovers(): string[] {
  return listFiles(".").filter((file) => /\.tmp-|\.previous-|\.staging-|\.backup-|\.bak-/.test(file));
}

function quickCounts() {
  return withQuickDb((db) => ({
    notes: (db.prepare("SELECT COUNT(*) AS c FROM quick_notes").get() as { c: number }).c,
    deleted: (db.prepare("SELECT COUNT(*) AS c FROM quick_note_deleted").get() as { c: number }).c,
    fileOps: (db.prepare("SELECT COUNT(*) AS c FROM quick_note_file_ops").get() as { c: number }).c,
    orphans: (db.prepare("SELECT COUNT(*) AS c FROM quick_orphan_assets").get() as { c: number }).c,
    conversions: (db.prepare("SELECT COUNT(*) AS c FROM quick_note_conversions").get() as { c: number }).c,
  }));
}
function quickConversions() {
  return withQuickDb((db) => db.prepare("SELECT source_quick_note_id,target_note_id,target_notebook_id,state FROM quick_note_conversions ORDER BY source_quick_note_id").all() as Array<{ source_quick_note_id: string; target_note_id: string; target_notebook_id: string; state: string }>);
}
const EMPTY_QUICK = { notes: 0, deleted: 0, fileOps: 0, orphans: 0, conversions: 0 };

function remoteNote(id: string, parentId: string, over: { title?: string; updatedAt?: string; sortOrder?: number } = {}) {
  return {
    id,
    title: over.title ?? "远端文档",
    parentId,
    sortOrder: over.sortOrder ?? 0,
    updatedAt: over.updatedAt ?? "2026-08-02T00:00:00.000Z",
    isConflict: false,
  };
}

/** 远端目录（folder/notebook）的 SyncFolder 形态测试夹具。 */
function folderOf(id: string, over: Partial<{ title: string; parentId: string | null; nodeType: "notebook" | "group"; updatedAt: string; trashedAt: string | null; sortOrder: number }> = {}) {
  return {
    id,
    title: over.title ?? "远端目录",
    parentId: over.parentId ?? null,
    sortOrder: over.sortOrder ?? 0,
    nodeType: over.nodeType ?? ("notebook" as const),
    icon: null,
    updatedAt: over.updatedAt ?? "2099-01-01T00:00:00.000Z",
    trashedAt: over.trashedAt ?? null,
    deletedFromParentId: null,
  };
}
/** notebook > group > 根文档 > 子文档 > 孙文档，另有旁观文档；子/孙带唯一正文关键词供 FTS 断言。 */
function buildNested() {
  const nb = store.createNotebook("级联根");
  const group = store.createGroup(nb.id, "分组");
  const docRoot = store.createNoteIn(group.id, "根文档");
  const child = store.createNoteIn(docRoot.id, "子文档");
  const grand = store.createNoteIn(child.id, "孙文档");
  const sibling = store.createNoteIn(nb.id, "旁观文档");
  store.saveNote(child.id, "子文档", "<p>子文档独有词甲</p>");
  store.saveNote(grand.id, "孙文档", "<p>孙文档独有词乙</p>");
  return { nb: nb.id, group: group.id, docRoot: docRoot.id, child: child.id, grand: grand.id, sibling: sibling.id };
}

// ===== 1) 移动 =====
describe("failpoint：移动写路径（tree_nodes + notes 两表）", () => {
  it("moveTreeNode：notes 更新失败 → 两表原样回滚，重试成功", () => {
    const nbA = store.createNotebook("移动源");
    const nbB = store.createNotebook("移动目标");
    const doc = store.createNoteIn(nbA.id, "被移动文档");
    const sameGroup = store.createNoteIn(nbA.id, "同父文档");
    const ids = [nbA.id, nbB.id, doc.id, sameGroup.id];
    const before = mainSnapshot(ids);
    withTrigger("main", "fp_move_notes",
      `CREATE TRIGGER fp_move_notes BEFORE UPDATE ON notes WHEN OLD.id='${doc.id}' BEGIN SELECT RAISE(ABORT,'failpoint:move-notes'); END;`,
      () => expect(() => store.moveTreeNode(doc.id, nbB.id, 4)).toThrow(/failpoint:move-notes/));
    expect(mainSnapshot(ids)).toEqual(before);
    const moved = store.moveTreeNode(doc.id, nbB.id, 4);
    expect(moved.parentId).toBe(nbB.id);
    const rows = withMainDb((db) => ({
      tree: db.prepare("SELECT parent_id,sort_order FROM tree_nodes WHERE id=?").get(doc.id),
      note: db.prepare("SELECT parent_id,sort_order FROM notes WHERE id=?").get(doc.id),
    }));
    expect(rows).toEqual({ tree: { parent_id: nbB.id, sort_order: 4 }, note: { parent_id: nbB.id, sort_order: 4 } });
  });

  it("moveTreeNodeOrdered：树排序循环中途失败 / notes 语句失败 → 整批回滚，重试成功", () => {
    const nbA = store.createNotebook("排序源");
    const nbB = store.createNotebook("排序目标");
    const a = store.createNoteIn(nbA.id, "A");
    const b = store.createNoteIn(nbA.id, "B");
    const c = store.createNoteIn(nbA.id, "C");
    const x = store.createNoteIn(nbB.id, "X");
    const y = store.createNoteIn(nbB.id, "Y");
    const ids = [a.id, b.id, c.id, x.id, y.id];
    const before = mainSnapshot(ids);
    const order = [x.id, c.id, y.id];
    // 失败点 1：排序循环写到第三个子节点（y）时触发 —— 此前 c/x 的 tree_nodes 更新必须一起回滚。
    withTrigger("main", "fp_order_tree",
      `CREATE TRIGGER fp_order_tree BEFORE UPDATE ON tree_nodes WHEN NEW.id='${y.id}' AND NEW.sort_order=2 AND NEW.parent_id='${nbB.id}' BEGIN SELECT RAISE(ABORT,'failpoint:move-order-tree'); END;`,
      () => expect(() => store.moveTreeNodeOrdered(c.id, nbB.id, order)).toThrow(/failpoint:move-order-tree/));
    expect(mainSnapshot(ids)).toEqual(before);
    // 失败点 2：所有 tree_nodes 更新完成后，notes 语句（含被移动文档）失败。
    withTrigger("main", "fp_order_notes",
      `CREATE TRIGGER fp_order_notes BEFORE UPDATE ON notes WHEN OLD.id='${c.id}' BEGIN SELECT RAISE(ABORT,'failpoint:move-order-notes'); END;`,
      () => expect(() => store.moveTreeNodeOrdered(c.id, nbB.id, order)).toThrow(/failpoint:move-order-notes/));
    expect(mainSnapshot(ids)).toEqual(before);
    // 去掉故障后幂等重试。
    store.moveTreeNodeOrdered(c.id, nbB.id, order);
    const rows = withMainDb((db) => ({
      tree: db.prepare("SELECT id,parent_id,sort_order FROM tree_nodes WHERE id IN (?,?,?) ORDER BY sort_order").all(...order),
      notes: db.prepare("SELECT id,parent_id,sort_order FROM notes WHERE id IN (?,?,?) ORDER BY sort_order").all(...order),
    }));
    expect(rows.tree).toEqual([
      { id: x.id, parent_id: nbB.id, sort_order: 0 },
      { id: c.id, parent_id: nbB.id, sort_order: 1 },
      { id: y.id, parent_id: nbB.id, sort_order: 2 },
    ]);
    expect(rows.notes).toEqual(rows.tree);
    const nbAChildren = withMainDb((db) => db.prepare("SELECT id,sort_order FROM tree_nodes WHERE parent_id=? ORDER BY sort_order").all(nbA.id));
    expect(nbAChildren).toEqual([{ id: a.id, sort_order: 0 }, { id: b.id, sort_order: 1 }]);
  });
});

// ===== 1b) 批量操作（单事务跨多条写）=====
describe("failpoint：批量移动 + 删除", () => {
  it("批次中途（第二条删除）失败 → 第一条已执行的移动一起回滚，重试整批成功", () => {
    const nbA = store.createNotebook("批量源");
    const nbB = store.createNotebook("批量目标");
    const docA = store.createNoteIn(nbA.id, "批量移动文档");
    const docB = store.createNoteIn(nbA.id, "批量删除文档");
    const ids = [nbA.id, nbB.id, docA.id, docB.id];
    const before = mainSnapshot(ids);
    const deps = {
      transaction: <T,>(database: "main" | "quickNotes", fn: () => T): T => database === "main"
        ? store.batchNotes.transaction(fn)
        : quickNotes.batchTransaction(fn),
      nextSortOrder: (parentId: string | null) => store.batchNotes.nextSortOrder(parentId),
      moveToEnd: (id: string, parentId: string | null, sortOrder: number) => { store.moveTreeNode(id, parentId, sortOrder); },
      trashNode: (id: string) => { store.deleteTreeNode(id); },
      trashQuickNote: (id: string) => { quickNotes.deleteQuickNote(id); },
      getNoteTagIds: () => [] as string[],
      setNoteTags: () => undefined,
    };
    const items = [
      { id: docA.id, action: "move" as const, space: "lake" as const, parentId: nbB.id, tagIds: [] },
      { id: docB.id, action: "trash" as const, space: "lake" as const, parentId: null, tagIds: [] },
    ];
    withTrigger("main", "fp_batch_trash",
      `CREATE TRIGGER fp_batch_trash BEFORE UPDATE ON notes WHEN OLD.id='${docB.id}' BEGIN SELECT RAISE(ABORT,'failpoint:batch-trash'); END;`,
      () => expect(() => applyBatchNotesItems(items, deps)).toThrow(/failpoint:batch-trash/));
    expect(mainSnapshot(ids)).toEqual(before);
    // 去掉故障后同一批重试：移动与删除都生效，且各自保持单条语义。
    applyBatchNotesItems(items, deps);
    const moved = withMainDb((db) => db.prepare("SELECT parent_id,sort_order,trashed_at FROM tree_nodes WHERE id=?").get(docA.id)) as { parent_id: string; sort_order: number; trashed_at: string | null };
    const trashed = withMainDb((db) => ({
      tree: db.prepare("SELECT parent_id,trashed_at FROM tree_nodes WHERE id=?").get(docB.id),
      note: db.prepare("SELECT parent_id,trashed_at FROM notes WHERE id=?").get(docB.id),
    })) as { tree: { parent_id: string; trashed_at: string | null }; note: { parent_id: string; trashed_at: string | null } };
    expect(moved).toEqual({ parent_id: nbB.id, sort_order: 0, trashed_at: null });
    expect(trashed.tree.parent_id).toBe("notebook-trash");
    expect(trashed.tree.trashed_at).toBeTruthy();
    expect(trashed.note.parent_id).toBe("notebook-trash");
    expect(trashed.note.trashed_at).toBeTruthy();
  });
});

// ===== 2) 删除 / 移入回收站级联 =====
describe("failpoint：删除 / 移入回收站级联", () => {
  it("级联 notes 更新失败 → 根/子树与 FTS 全部保持原样，重试删除与恢复都正常", () => {
    const f = buildNested();
    const ids = [f.nb, f.group, f.docRoot, f.child, f.grand, f.sibling];
    const before = snapshotAllMain();
    expect(searchIds("子文档独有词甲")).toContain(f.child);
    expect(searchIds("孙文档独有词乙")).toContain(f.grand);
    withTrigger("main", "fp_trash_notes",
      `CREATE TRIGGER fp_trash_notes BEFORE UPDATE ON notes WHEN OLD.id='${f.child}' BEGIN SELECT RAISE(ABORT,'failpoint:trash-notes'); END;`,
      () => expect(() => store.deleteTreeNode(f.group)).toThrow(/failpoint:trash-notes/));
    expect(snapshotAllMain()).toEqual(before);
    expect(searchIds("子文档独有词甲")).toContain(f.child);
    expect(searchIds("孙文档独有词乙")).toContain(f.grand);
    expect(store.trashRepository.list()).toEqual([]);
    // 去掉故障后删除成功：根进回收站、整棵子树标 trashed、FTS 移除；恢复后 FTS 回填。
    store.deleteTreeNode(f.group);
    const trashed = withMainDb((db) => db.prepare("SELECT id,trashed_at,parent_id FROM tree_nodes WHERE id IN (?,?,?,?) ORDER BY id").all(f.group, f.docRoot, f.child, f.grand)) as Array<{ id: string; trashed_at: string | null; parent_id: string | null }>;
    expect(trashed).toHaveLength(4);
    for (const row of trashed) expect(row.trashed_at, row.id + " 未进回收站").toBeTruthy();
    expect(searchIds("子文档独有词甲")).toEqual([]);
    expect(searchIds("孙文档独有词乙")).toEqual([]);
    store.trashLifecycle.restoreTrashItem(f.group);
    expect(searchIds("子文档独有词甲")).toContain(f.child);
    expect(searchIds("孙文档独有词乙")).toContain(f.grand);
    expect(mainSnapshot(ids).tree.every((row) => (row as { trashed_at: string | null }).trashed_at === null)).toBe(true);
  });

  it("FTS 账本删除（最后一步）失败 → 前面所有行更新与 FTS 删除一起回滚", () => {
    const f = buildNested();
    const before = snapshotAllMain();
    withTrigger("main", "fp_trash_fts",
      `CREATE TRIGGER fp_trash_fts BEFORE DELETE ON search_index WHEN OLD.note_id='${f.grand}' BEGIN SELECT RAISE(ABORT,'failpoint:trash-fts'); END;`,
      () => expect(() => store.deleteTreeNode(f.group)).toThrow(/failpoint:trash-fts/));
    expect(snapshotAllMain()).toEqual(before);
    expect(searchIds("孙文档独有词乙")).toContain(f.grand);
    expect(store.trashRepository.list()).toEqual([]);
    // 重试成功（幂等，不依赖任何残留状态）。
    store.deleteTreeNode(f.group);
    expect(searchIds("孙文档独有词乙")).toEqual([]);
    // 已删除后重复删除保持幂等，不改 parent/dfp。
    const once = mainSnapshot([f.group, f.child]);
    store.deleteTreeNode(f.child);
    expect(mainSnapshot([f.group, f.child])).toEqual(once);
  });

  it("先删子文档再删祖先：失败回滚不覆写已删子树的删除时刻，重试保持层级", () => {
    const f = buildNested();
    store.deleteTreeNode(f.child);
    const before = snapshotAllMain();
    withTrigger("main", "fp_trash_ancestor",
      `CREATE TRIGGER fp_trash_ancestor BEFORE UPDATE ON notes WHEN OLD.id='${f.docRoot}' BEGIN SELECT RAISE(ABORT,'failpoint:trash-ancestor'); END;`,
      () => expect(() => store.deleteTreeNode(f.group)).toThrow(/failpoint:trash-ancestor/));
    expect(snapshotAllMain()).toEqual(before);
    store.deleteTreeNode(f.group);
    const child = withMainDb((db) => db.prepare("SELECT parent_id,trashed_at,deleted_from_parent_id FROM tree_nodes WHERE id=?").get(f.child)) as { parent_id: string | null; trashed_at: string | null; deleted_from_parent_id: string | null };
    expect(child.parent_id).toBe("notebook-trash");
    expect(child.trashed_at).toBeTruthy();
    expect(child.deleted_from_parent_id).toBe(f.docRoot);
  });
});

// ===== 3) 恢复 =====
describe("failpoint：恢复（restoreTrashItem）", () => {
  it("子树 notes 级联恢复失败 → 整棵树仍在回收站、FTS 不半回填；重试恢复成功", () => {
    const f = buildNested();
    store.deleteTreeNode(f.group);
    const before = snapshotAllMain();
    expect(store.searchNotes("子文档独有词甲")).toEqual([]);
    withTrigger("main", "fp_restore_notes",
      `CREATE TRIGGER fp_restore_notes BEFORE UPDATE ON notes WHEN OLD.id='${f.child}' BEGIN SELECT RAISE(ABORT,'failpoint:restore-notes'); END;`,
      () => expect(() => store.trashLifecycle.restoreTrashItem(f.group)).toThrow(/failpoint:restore-notes/));
    expect(snapshotAllMain()).toEqual(before);
    expect(store.searchNotes("子文档独有词甲")).toEqual([]);
    expect(store.trashRepository.list().some((item) => item.id === f.group)).toBe(true);
    store.trashLifecycle.restoreTrashItem(f.group);
    expect(searchIds("子文档独有词甲")).toContain(f.child);
    expect(searchIds("孙文档独有词乙")).toContain(f.grand);
    const parents = withMainDb((db) => db.prepare("SELECT id,parent_id,trashed_at,deleted_from_parent_id FROM tree_nodes WHERE id IN (?,?,?,?)").all(f.group, f.docRoot, f.child, f.grand)) as Array<{ id: string; parent_id: string | null; trashed_at: string | null; deleted_from_parent_id: string | null }>;
    const byId = new Map(parents.map((row) => [row.id, row]));
    expect(byId.get(f.group)!.parent_id).toBe(f.nb);
    expect(byId.get(f.docRoot)!.parent_id).toBe(f.group);
    expect(byId.get(f.child)!.parent_id).toBe(f.docRoot);
    expect(byId.get(f.grand)!.parent_id).toBe(f.child);
    for (const row of parents) {
      expect(row.trashed_at).toBeNull();
      expect(row.deleted_from_parent_id).toBeNull();
    }
  });

  it("恢复收尾：退役墓碑 DELETE 失败 → 先前的恢复更新全部回滚（无半恢复状态）", () => {
    const f = buildNested();
    store.deleteTreeNode(f.group);
    // 模拟本地存在一条未结算墓碑：恢复事务必须把它退役，但只能与恢复一起提交。
    withMainDb((db) => db.prepare("INSERT INTO deleted_notes(id,title,parent_id,sort_order,updated_at,deleted_at,node_type,purged_at) VALUES(?,?,?,?,?,?,?,NULL)")
      .run(f.docRoot, "根文档", f.group, 0, "2026-08-01T00:00:00.000Z", "2026-08-03T00:00:00.000Z", "note"));
    const before = snapshotAllMain();
    withTrigger("main", "fp_restore_tombstone",
      `CREATE TRIGGER fp_restore_tombstone BEFORE DELETE ON deleted_notes WHEN OLD.id='${f.docRoot}' BEGIN SELECT RAISE(ABORT,'failpoint:restore-tombstone'); END;`,
      () => expect(() => store.trashLifecycle.restoreTrashItem(f.group)).toThrow(/failpoint:restore-tombstone/));
    expect(snapshotAllMain()).toEqual(before);
    expect(store.searchNotes("子文档独有词甲")).toEqual([]);
    store.trashLifecycle.restoreTrashItem(f.group);
    expect(snapshotAllMain().deleted).toEqual([]);
    expect(searchIds("子文档独有词甲")).toContain(f.child);
    expect(store.trashRepository.list()).toEqual([]);
  });

  it("恢复日记条目：补建月分组时失败 → 年/月分组都不残留，重试补建并回日记空间", () => {
    const opened = store.openDiaryDate("2026-11-09");
    const nodes = store.listTreeNodes();
    const year = nodes.find((node) => node.nodeType === "group" && node.title === "2026")!;
    const month = nodes.find((node) => node.nodeType === "group" && node.title === "11")!;
    expect(month.parentId).toBe(year.id);
    // 删除年分组 ⇒ 年/月/日记条目整棵进回收站（条目的 dfp 分别指向原分组）。
    store.deleteTreeNode(year.id);
    expect(store.trashRepository.list().some((item) => item.id === opened.noteId)).toBe(true);
    const before = snapshotAllMain();
    // 恢复需要按标题日期在事务内补建 年(2026) → 月(11)；让第二步（月分组 INSERT）失败。
    withTrigger("main", "fp_restore_diary_month",
      "CREATE TRIGGER fp_restore_diary_month BEFORE INSERT ON tree_nodes WHEN NEW.node_type='group' AND NEW.title='11' BEGIN SELECT RAISE(ABORT,'failpoint:restore-diary-month'); END;",
      () => expect(() => store.trashLifecycle.restoreTrashItem(opened.noteId)).toThrow(/failpoint:restore-diary-month/));
    expect(snapshotAllMain()).toEqual(before);
    expect(withMainDb((db) => db.prepare("SELECT COUNT(*) AS c FROM tree_nodes WHERE title='2026' AND node_type='group' AND parent_id=?").get(opened.notebookId))).toEqual({ c: 0 });
    const result = store.trashLifecycle.restoreTrashItem(opened.noteId);
    expect(result.fellBack).toBe(false);
    expect(result.parentId).not.toBeNull();
    const restored = withMainDb((db) => ({
      note: db.prepare("SELECT parent_id,trashed_at,deleted_from_parent_id FROM notes WHERE id=?").get(opened.noteId),
      month: db.prepare("SELECT id,parent_id,trashed_at FROM tree_nodes WHERE id=?").get(result.parentId),
      year: db.prepare("SELECT id,parent_id,trashed_at FROM tree_nodes WHERE id=(SELECT parent_id FROM tree_nodes WHERE id=?)").get(result.parentId),
    })) as {
      note: { parent_id: string; trashed_at: string | null };
      month: { id: string; parent_id: string; trashed_at: string | null };
      year: { id: string; parent_id: string; trashed_at: string | null };
    };
    expect(restored.note.trashed_at).toBeNull();
    expect(restored.note.parent_id).toBe(result.parentId);
    expect(restored.month.id).toBe(result.parentId);
    expect(restored.month.parent_id).toBe(restored.year.id); // month.parent = year
    expect(restored.month.trashed_at).toBeNull();
    expect(restored.year.parent_id).toBe(opened.notebookId);
    expect(restored.year.trashed_at).toBeNull();
  });
});

// ===== 4) 导入与新建文档落盘 =====
describe("failpoint：导入 / 新建文档（文件 + DB）", () => {
  function writeFixtureAssets(): { dir: string; a: string; b: string } {
    const dir = path.join(root, "fixture-src");
    fs.mkdirSync(dir, { recursive: true });
    const a = path.join(dir, "a.png");
    const b = path.join(dir, "b.pdf");
    fs.writeFileSync(a, "AAA");
    fs.writeFileSync(b, "BBB");
    return { dir, a, b };
  }

  it("createNoteInAtTopWithContent：notes/tree_nodes 插入失败 → 同级位移与正文/资源全部回滚，重试成功", () => {
    const nb = store.createNotebook("导入目标");
    const s1 = store.createNoteIn(nb.id, "旧文档一");
    const s2 = store.createNoteIn(nb.id, "旧文档二");
    const src = writeFixtureAssets();
    const ids = [nb.id, s1.id, s2.id];
    const before = mainSnapshot(ids);
    const filesBefore = listFiles(".");
    const assets = [{ filename: "a.png", sourcePath: src.a }, { filename: "b.pdf", sourcePath: src.b }];
    const targetId = "import-atomic-doc";
    // 失败点 A：notes INSERT（此时资源已复制、正文已写、同级位移语句已执行）。
    withTrigger("main", "fp_import_notes",
      `CREATE TRIGGER fp_import_notes BEFORE INSERT ON notes WHEN NEW.id='${targetId}' BEGIN SELECT RAISE(ABORT,'failpoint:import-notes'); END;`,
      () => expect(() => store.createNoteInAtTopWithContent(nb.id, "导入文档", "<p>导入正文</p>", assets, targetId)).toThrow(/failpoint:import-notes/));
    expect(mainSnapshot(ids)).toEqual(before);
    expect(store.hasNote(targetId)).toBe(false);
    expect(fs.existsSync(path.join(root, "notes", `${targetId}.lake`))).toBe(false);
    expect(fs.existsSync(path.join(root, "note-assets", targetId))).toBe(false);
    expect(listFiles(".")).toEqual(filesBefore);
    expect(searchIds("导入文档")).toEqual([]);
    // 失败点 B：tree_nodes INSERT（notes 行已插入，必须一并回滚）。
    const targetId2 = "import-atomic-doc-tree";
    withTrigger("main", "fp_import_tree",
      `CREATE TRIGGER fp_import_tree BEFORE INSERT ON tree_nodes WHEN NEW.id='${targetId2}' BEGIN SELECT RAISE(ABORT,'failpoint:import-tree'); END;`,
      () => expect(() => store.createNoteInAtTopWithContent(nb.id, "导入文档", "<p>导入正文</p>", assets, targetId2)).toThrow(/failpoint:import-tree/));
    expect(mainSnapshot(ids)).toEqual(before);
    expect(listFiles(".")).toEqual(filesBefore);
    expect(withMainDb((db) => db.prepare("SELECT COUNT(*) AS c FROM tree_nodes WHERE id=?").get(targetId2))).toEqual({ c: 0 });
    // 去掉故障后重试成功：顶部插入 + 同级后移 + 文件完整。
    const created = store.createNoteInAtTopWithContent(nb.id, "导入文档", "<p>导入正文</p>", assets, targetId);
    expect(created.id).toBe(targetId);
    expect(created.sortOrder).toBe(0);
    const rows = withMainDb((db) => ({
      tree: db.prepare("SELECT id,sort_order FROM tree_nodes WHERE parent_id=? ORDER BY sort_order").all(nb.id),
      notes: db.prepare("SELECT id,sort_order FROM notes WHERE parent_id=? ORDER BY sort_order").all(nb.id),
    }));
    expect(rows.tree).toEqual([{ id: targetId, sort_order: 0 }, { id: s1.id, sort_order: 1 }, { id: s2.id, sort_order: 2 }]);
    expect(rows.notes).toEqual(rows.tree);
    expect(fs.readFileSync(path.join(root, "notes", `${targetId}.lake`), "utf8")).toBe("<p>导入正文</p>");
    expect(fs.readFileSync(path.join(root, "note-assets", targetId, "a.png"), "utf8")).toBe("AAA");
    expect(fs.readFileSync(path.join(root, "note-assets", targetId, "b.pdf"), "utf8")).toBe("BBB");
    expect(searchIds("导入文档")).toContain(targetId);
    expect(leftovers()).toEqual([]);
  });

  it("createNoteInAtTopWithContent：复制第二个资源 rename 失败 → 无半成品行/文件/临时文件，重试成功", () => {
    const nb = store.createNotebook("导入FS目标");
    const s1 = store.createNoteIn(nb.id, "旧文档");
    const src = writeFixtureAssets();
    const targetId = "import-fs-doc";
    const before = mainSnapshot([nb.id, s1.id]);
    const filesBefore = listFiles(".");
    const assets = [{ filename: "a.png", sourcePath: src.a }, { filename: "b.pdf", sourcePath: src.b }];
    const originalRename = fs.renameSync;
    const spy = vi.spyOn(fs, "renameSync").mockImplementation(((from: fs.PathLike, to: fs.PathLike) => {
      if (String(to) === path.join(root, "note-assets", targetId, "b.pdf")) throw new Error("failpoint:asset-rename");
      return originalRename(from, to);
    }) as typeof fs.renameSync);
    try {
      expect(() => store.createNoteInAtTopWithContent(nb.id, "FS 失败", "<p>x</p>", assets, targetId)).toThrow(/failpoint:asset-rename/);
    } finally { spy.mockRestore(); }
    expect(mainSnapshot([nb.id, s1.id])).toEqual(before);
    expect(fs.existsSync(path.join(root, "note-assets", targetId))).toBe(false);
    expect(fs.existsSync(path.join(root, "notes", `${targetId}.lake`))).toBe(false);
    expect(listFiles(".")).toEqual(filesBefore);
    expect(leftovers()).toEqual([]);
    // 无故障重试（同 id）成功，旧文档未受影响。
    const created = store.createNoteInAtTopWithContent(nb.id, "FS 成功", "<p>ok</p>", assets, targetId);
    expect(created.id).toBe(targetId);
    expect(fs.readFileSync(path.join(root, "note-assets", targetId, "a.png"), "utf8")).toBe("AAA");
    expect(fs.readFileSync(path.join(root, "note-assets", targetId, "b.pdf"), "utf8")).toBe("BBB");
    expect(fs.readFileSync(path.join(root, "notes", `${targetId}.lake`), "utf8")).toBe("<p>ok</p>");
    // 顶部插入：旧文档整体后移一位，笔记本行不动。
    const afterTree = mainSnapshot([nb.id, s1.id]).tree as Array<{ id: string; sort_order: number }>;
    const beforeTree = before.tree as Array<{ id: string; sort_order: number }>;
    expect(afterTree.find((row) => row.id === s1.id)!.sort_order).toBe(beforeTree.find((row) => row.id === s1.id)!.sort_order + 1);
    expect(afterTree.find((row) => row.id === nb.id)!.sort_order).toBe(beforeTree.find((row) => row.id === nb.id)!.sort_order);
  });

  it("importRemoteNote：DB 第二条语句失败 → 旧正文/资源恢复、旧行与索引不变，重试成功", () => {
    const nb = store.createNotebook("远端导入目标");
    const id = "remote-atomic-1";
    const asset = "1234567890123_deadbeef.png";
    store.importRemoteNote(remoteNote(id, nb.id, { title: "远端一版" }), Buffer.from("<p>远端旧正文独有词</p>"), [{ filename: asset, bytes: Buffer.from("old-asset") }]);
    const ids = [id, nb.id];
    const before = mainSnapshot(ids);
    const filesBefore = listFiles(".");
    expect(searchIds("远端旧正文独有词")).toContain(id);
    withTrigger("main", "fp_remote_tree",
      `CREATE TRIGGER fp_remote_tree BEFORE UPDATE ON tree_nodes WHEN NEW.id='${id}' BEGIN SELECT RAISE(ABORT,'failpoint:import-tree'); END;`,
      () => expect(() => store.importRemoteNote(
        remoteNote(id, nb.id, { title: "远端二版", sortOrder: 2, updatedAt: "2026-08-03T00:00:00.000Z" }),
        Buffer.from("<p>远端新正文独有词</p>"),
        [{ filename: asset, bytes: Buffer.from("new-asset") }],
      )).toThrow(/failpoint:import-tree/));
    expect(mainSnapshot(ids)).toEqual(before);
    expect(listFiles(".")).toEqual(filesBefore);
    expect(leftovers()).toEqual([]);
    expect(fs.readFileSync(path.join(root, "notes", `${id}.lake`), "utf8")).toBe("<p>远端旧正文独有词</p>");
    expect(fs.readFileSync(path.join(root, "note-assets", id, asset), "utf8")).toBe("old-asset");
    expect(searchIds("远端旧正文独有词")).toContain(id);
    expect(searchIds("远端新正文独有词")).not.toContain(id);
    // 重试成功，旧内容被完整替换且无备份残留。
    store.importRemoteNote(
      remoteNote(id, nb.id, { title: "远端二版", sortOrder: 2, updatedAt: "2026-08-03T00:00:00.000Z" }),
      Buffer.from("<p>远端新正文独有词</p>"),
      [{ filename: asset, bytes: Buffer.from("new-asset") }],
    );
    expect(fs.readFileSync(path.join(root, "notes", `${id}.lake`), "utf8")).toBe("<p>远端新正文独有词</p>");
    expect(fs.readFileSync(path.join(root, "note-assets", id, asset), "utf8")).toBe("new-asset");
    // 261228：远端导入会重建派生缓存与 FTS（旧实现只补缺失 ⇒ 旧正文继续可搜）；这里同时钉导入原子性。
    expect(searchIds("远端旧正文独有词")).not.toContain(id);
    expect(searchIds("远端新正文独有词")).toContain(id);
    expect(withMainDb((db) => db.prepare("SELECT title FROM notes WHERE id=?").get(id))).toEqual({ title: "远端二版" });
    expect(leftovers()).toEqual([]);
  });

  it("importRemoteNote：旧正文已移入备份后 rename 失败 → 旧正文必须恢复，备份不残留（回归）", () => {
    const nb = store.createNotebook("远端覆盖目标");
    const id = "remote-fs-body";
    store.importRemoteNote(remoteNote(id, nb.id, { title: "一版" }), Buffer.from("<p>旧正文</p>"), []);
    const bodyPath = path.join(root, "notes", `${id}.lake`);
    const ids = [id, nb.id];
    const before = mainSnapshot(ids);
    const filesBefore = listFiles(".");
    const originalRename = fs.renameSync;
    let backedUp = 0;
    const spy = vi.spyOn(fs, "renameSync").mockImplementation(((from: fs.PathLike, to: fs.PathLike) => {
      if (String(from) === bodyPath) backedUp += 1;
      if (String(from).includes(`${id}.lake.tmp-`) && String(to) === bodyPath) throw new Error("failpoint:import-body-rename");
      return originalRename(from, to);
    }) as typeof fs.renameSync);
    try {
      expect(() => store.importRemoteNote(remoteNote(id, nb.id, { title: "二版", updatedAt: "2026-08-04T00:00:00.000Z" }), Buffer.from("<p>新正文</p>"), []))
        .toThrow(/failpoint:import-body-rename/);
    } finally { spy.mockRestore(); }
    expect(backedUp).toBe(1);
    expect(fs.existsSync(bodyPath)).toBe(true);
    expect(fs.readFileSync(bodyPath, "utf8")).toBe("<p>旧正文</p>");
    expect(listFiles(".")).toEqual(filesBefore);
    expect(leftovers()).toEqual([]);
    expect(mainSnapshot(ids)).toEqual(before);
    store.importRemoteNote(remoteNote(id, nb.id, { title: "二版", updatedAt: "2026-08-04T00:00:00.000Z" }), Buffer.from("<p>新正文</p>"), []);
    expect(fs.readFileSync(bodyPath, "utf8")).toBe("<p>新正文</p>");
    expect(leftovers()).toEqual([]);
  });

  it("importRemoteNote：旧资源已移入备份后 rename 失败 → 正文与旧资源一起恢复，备份/staging 不残留（回归）", () => {
    const nb = store.createNotebook("远端资源覆盖目标");
    const id = "remote-fs-asset";
    const asset = "1234567890123_deadbeef.png";
    const assetPath = path.join(root, "note-assets", id, asset);
    store.importRemoteNote(remoteNote(id, nb.id, { title: "一版" }), Buffer.from("<p>旧正文</p>"), [{ filename: asset, bytes: Buffer.from("old-asset") }]);
    const ids = [id, nb.id];
    const before = mainSnapshot(ids);
    const filesBefore = listFiles(".");
    const originalRename = fs.renameSync;
    const spy = vi.spyOn(fs, "renameSync").mockImplementation(((from: fs.PathLike, to: fs.PathLike) => {
      if (String(from).includes(".staging-") && String(to) === assetPath) throw new Error("failpoint:import-asset-rename");
      return originalRename(from, to);
    }) as typeof fs.renameSync);
    try {
      expect(() => store.importRemoteNote(
        remoteNote(id, nb.id, { title: "二版", updatedAt: "2026-08-05T00:00:00.000Z" }),
        Buffer.from("<p>新正文</p>"),
        [{ filename: asset, bytes: Buffer.from("new-asset") }],
      )).toThrow(/failpoint:import-asset-rename/);
    } finally { spy.mockRestore(); }
    expect(fs.readFileSync(path.join(root, "notes", `${id}.lake`), "utf8")).toBe("<p>旧正文</p>");
    expect(fs.readFileSync(assetPath, "utf8")).toBe("old-asset");
    expect(listFiles(".")).toEqual(filesBefore);
    expect(leftovers()).toEqual([]);
    expect(mainSnapshot(ids)).toEqual(before);
    // 无故障重试成功。
    store.importRemoteNote(
      remoteNote(id, nb.id, { title: "二版", updatedAt: "2026-08-05T00:00:00.000Z" }),
      Buffer.from("<p>新正文</p>"),
      [{ filename: asset, bytes: Buffer.from("new-asset") }],
    );
    expect(fs.readFileSync(path.join(root, "notes", `${id}.lake`), "utf8")).toBe("<p>新正文</p>");
    expect(fs.readFileSync(assetPath, "utf8")).toBe("new-asset");
    expect(leftovers()).toEqual([]);
  });

  it("importRemoteNote：未结算墓碑与导入同事务 —— 导入失败墓碑不丢，重试成功后退役", () => {
    const nb = store.createNotebook("墓碑目标");
    const id = "remote-tombstone-fail";
    const note = remoteNote(id, nb.id, { title: "远端复活", updatedAt: "2026-09-01T00:00:00.000Z" });
    // 模拟从云端学到的未结算墓碑（purged_at NULL；syncReconciliation.rememberDeleted 的实际写入形态）。
    store.rememberDeleted(note, "2026-08-10T00:00:00.000Z");
    const beforeDeleted = withMainDb((db) => db.prepare("SELECT * FROM deleted_notes ORDER BY id").all());
    expect(beforeDeleted).toHaveLength(1);
    expect(store.isPurgedNoteId(id)).toBe(true);
    // 失败点 A：DB 第二条语句（tree_nodes upsert）失败 → 导入事务回滚，墓碑退役也必须回滚。
    withTrigger("main", "fp_import_tombstone",
      `CREATE TRIGGER fp_import_tombstone BEFORE INSERT ON tree_nodes WHEN NEW.id='${id}' BEGIN SELECT RAISE(ABORT,'failpoint:import-tombstone'); END;`,
      () => expect(() => store.importRemoteNote(note, Buffer.from("<p>墓碑失败回滚</p>"), [])).toThrow(/failpoint:import-tombstone/));
    expect(store.isPurgedNoteId(id)).toBe(true);
    expect(withMainDb((db) => db.prepare("SELECT * FROM deleted_notes ORDER BY id").all())).toEqual(beforeDeleted);
    expect(store.hasNote(id)).toBe(false);
    expect(store.listNotesForSync().some((item) => item.id === id)).toBe(false);
    expect(leftovers()).toEqual([]);
    // 失败点 B：资源校验失败（还在 DB 事务之前）→ 同样不得提前退役墓碑。
    expect(() => store.importRemoteNote(note, Buffer.from("<p>x</p>"), [{ filename: "../escape.png", bytes: Buffer.from("x") }])).toThrow(/无效的资源文件名/);
    expect(store.isPurgedNoteId(id)).toBe(true);
    expect(withMainDb((db) => db.prepare("SELECT * FROM deleted_notes ORDER BY id").all())).toEqual(beforeDeleted);
    // 去掉故障重试成功：墓碑随导入事务一起退役（仅 purged_at IS NULL 的行）。
    store.importRemoteNote(note, Buffer.from("<p>墓碑失败回滚</p>"), []);
    expect(store.hasNote(id)).toBe(true);
    expect(store.isPurgedNoteId(id)).toBe(false);
    expect(withMainDb((db) => db.prepare("SELECT COUNT(*) AS c FROM deleted_notes WHERE id=?").get(id))).toEqual({ c: 0 });
    expect(store.listNotesForSync().some((item) => item.id === id)).toBe(true);
  });

  it("importRemoteNote：已结算（purged_at 非空）的墓碑不随远端 active 导入退役", () => {
    const nb = store.createNotebook("已结算墓碑目标");
    const id = "remote-purged-tombstone";
    withMainDb((db) => db.prepare("INSERT INTO deleted_notes(id,title,parent_id,sort_order,updated_at,deleted_at,node_type,purged_at) VALUES(?,?,?,?,?,?,?,?)")
      .run(id, "已彻底删除", nb.id, 0, "2026-08-01T00:00:00.000Z", "2026-08-02T00:00:00.000Z", "note", "2026-08-03T00:00:00.000Z"));
    store.importRemoteNote(remoteNote(id, nb.id), Buffer.from("<p>远端新副本</p>"), []);
    expect(store.hasNote(id)).toBe(true);
    expect(withMainDb((db) => db.prepare("SELECT purged_at FROM deleted_notes WHERE id=?").get(id))).toEqual({ purged_at: "2026-08-03T00:00:00.000Z" });
  });
});

// ===== 4b) 目录同步镜像（folder 墓碑） =====
describe("failpoint：目录同步镜像（folder 墓碑与事务）", () => {
  it("importRemoteFolder 新目录插入失败 → folder 墓碑保留，重试成功后退役", () => {
    const nb = store.createNotebook("待复原目录");
    // 真实流程构造「已结算」folder 墓碑：purge 写 purged_at，同步侧结算后清空 purged_at（永久保护）。
    store.deleteTreeNode(nb.id);
    store.trashLifecycle.purgeTrashItem(nb.id);
    store.markPurgeSynced(nb.id);
    const beforeDeleted = withMainDb((db) => db.prepare("SELECT * FROM deleted_notes WHERE id=?").all(nb.id));
    expect(beforeDeleted).toHaveLength(1);
    expect((beforeDeleted[0] as { purged_at: string | null; node_type: string }).purged_at).toBeNull();
    expect((beforeDeleted[0] as { node_type: string }).node_type).toBe("folder");
    expect(store.syncState.isFolderPurged(nb.id)).toBe(true);
    expect(store.hasTreeNode(nb.id)).toBe(false);
    const restored = folderOf(nb.id, { title: "待复原目录", updatedAt: new Date(Date.now() + 60_000).toISOString() });
    withTrigger("main", "fp_folder_insert",
      `CREATE TRIGGER fp_folder_insert BEFORE INSERT ON tree_nodes WHEN NEW.id='${nb.id}' BEGIN SELECT RAISE(ABORT,'failpoint:folder-insert'); END;`,
      () => expect(() => store.importRemoteFolder(restored)).toThrow(/failpoint:folder-insert/));
    expect(withMainDb((db) => db.prepare("SELECT * FROM deleted_notes WHERE id=?").all(nb.id))).toEqual(beforeDeleted);
    expect(store.syncState.isFolderPurged(nb.id)).toBe(true);
    expect(store.hasTreeNode(nb.id)).toBe(false);
    expect(store.listFoldersForSync().some((item) => item.id === nb.id)).toBe(false);
    // 去故障重试成功：目录落库 + 墓碑退役。
    store.importRemoteFolder(restored);
    expect(store.hasTreeNode(nb.id)).toBe(true);
    expect(store.syncState.isFolderPurged(nb.id)).toBe(false);
    expect(withMainDb((db) => db.prepare("SELECT COUNT(*) AS c FROM deleted_notes WHERE id=?").get(nb.id))).toEqual({ c: 0 });
    expect(store.listFoldersForSync().some((item) => item.id === nb.id && item.title === "待复原目录")).toBe(true);
  });

  it("importRemoteFolder 已有目录更新失败 → 墓碑与旧目录行都不变，重试成功", () => {
    const nb = store.createNotebook("已有目录");
    withMainDb((db) => db.prepare("INSERT INTO deleted_notes(id,title,parent_id,sort_order,updated_at,deleted_at,node_type,purged_at) VALUES(?,?,?,?,?,?,?,NULL)")
      .run(nb.id, "已有目录", null, 0, "2026-08-01T00:00:00.000Z", "2026-08-02T00:00:00.000Z", "folder"));
    const beforeTree = mainSnapshot([nb.id]);
    const beforeDeleted = withMainDb((db) => db.prepare("SELECT * FROM deleted_notes ORDER BY id").all());
    expect(store.syncState.isFolderPurged(nb.id)).toBe(true);
    const updated = folderOf(nb.id, { title: "远端改名目录", updatedAt: "2099-01-02T00:00:00.000Z" });
    withTrigger("main", "fp_folder_update",
      `CREATE TRIGGER fp_folder_update BEFORE UPDATE ON tree_nodes WHEN NEW.id='${nb.id}' BEGIN SELECT RAISE(ABORT,'failpoint:folder-update'); END;`,
      () => expect(() => store.importRemoteFolder(updated)).toThrow(/failpoint:folder-update/));
    expect(mainSnapshot([nb.id])).toEqual(beforeTree);
    expect(withMainDb((db) => db.prepare("SELECT * FROM deleted_notes ORDER BY id").all())).toEqual(beforeDeleted);
    expect(store.syncState.isFolderPurged(nb.id)).toBe(true);
    store.importRemoteFolder(updated);
    expect(store.syncState.isFolderPurged(nb.id)).toBe(false);
    expect(store.listFoldersForSync().find((item) => item.id === nb.id)?.title).toBe("远端改名目录");
    expect(withMainDb((db) => db.prepare("SELECT COUNT(*) AS c FROM deleted_notes WHERE id=?").get(nb.id))).toEqual({ c: 0 });
  });

  it("applyRemoteFolderMeta 元数据更新失败 → 墓碑与旧元数据保留，重试成功", () => {
    const nb = store.createNotebook("元数据目录");
    withMainDb((db) => db.prepare("INSERT INTO deleted_notes(id,title,parent_id,sort_order,updated_at,deleted_at,node_type,purged_at) VALUES(?,?,?,?,?,?,?,NULL)")
      .run(nb.id, "元数据目录", null, 0, "2026-08-01T00:00:00.000Z", "2026-08-02T00:00:00.000Z", "folder"));
    const beforeTree = mainSnapshot([nb.id]);
    const beforeDeleted = withMainDb((db) => db.prepare("SELECT * FROM deleted_notes ORDER BY id").all());
    const updated = folderOf(nb.id, { title: "元数据新标题", updatedAt: "2099-01-03T00:00:00.000Z" });
    withTrigger("main", "fp_folder_meta",
      `CREATE TRIGGER fp_folder_meta BEFORE UPDATE ON tree_nodes WHEN NEW.id='${nb.id}' BEGIN SELECT RAISE(ABORT,'failpoint:folder-meta'); END;`,
      () => expect(() => store.applyRemoteFolderMeta(updated)).toThrow(/failpoint:folder-meta/));
    expect(mainSnapshot([nb.id])).toEqual(beforeTree);
    expect(withMainDb((db) => db.prepare("SELECT * FROM deleted_notes ORDER BY id").all())).toEqual(beforeDeleted);
    expect(store.syncState.isFolderPurged(nb.id)).toBe(true);
    store.applyRemoteFolderMeta(updated);
    expect(store.syncState.isFolderPurged(nb.id)).toBe(false);
    const row = store.listFoldersForSync().find((item) => item.id === nb.id)!;
    expect(row.title).toBe("元数据新标题");
    expect(row.updatedAt).toBe("2099-01-03T00:00:00.000Z");
    expect(withMainDb((db) => db.prepare("SELECT COUNT(*) AS c FROM deleted_notes WHERE id=?").get(nb.id))).toEqual({ c: 0 });
  });

  it("applyRemoteFolderMeta 新目录（委托 importRemoteFolder）失败也保留墓碑", () => {
    const nb = store.createNotebook("待复原元数据目录");
    store.deleteTreeNode(nb.id);
    store.trashLifecycle.purgeTrashItem(nb.id);
    store.markPurgeSynced(nb.id);
    const beforeDeleted = withMainDb((db) => db.prepare("SELECT * FROM deleted_notes WHERE id=?").all(nb.id));
    const restored = folderOf(nb.id, { title: "待复原元数据目录", updatedAt: new Date(Date.now() + 60_000).toISOString() });
    withTrigger("main", "fp_folder_meta_insert",
      `CREATE TRIGGER fp_folder_meta_insert BEFORE INSERT ON tree_nodes WHEN NEW.id='${nb.id}' BEGIN SELECT RAISE(ABORT,'failpoint:folder-meta-insert'); END;`,
      () => expect(() => store.applyRemoteFolderMeta(restored)).toThrow(/failpoint:folder-meta-insert/));
    expect(withMainDb((db) => db.prepare("SELECT * FROM deleted_notes WHERE id=?").all(nb.id))).toEqual(beforeDeleted);
    expect(store.syncState.isFolderPurged(nb.id)).toBe(true);
    expect(store.hasTreeNode(nb.id)).toBe(false);
    store.applyRemoteFolderMeta(restored);
    expect(store.hasTreeNode(nb.id)).toBe(true);
    expect(store.syncState.isFolderPurged(nb.id)).toBe(false);
  });

  it("已结算（purged_at 非空）folder 墓碑不随 active 目录落库退役", () => {
    const nb = store.createNotebook("未结算S3目录");
    store.deleteTreeNode(nb.id);
    store.trashLifecycle.purgeTrashItem(nb.id);
    const beforePurged = withMainDb((db) => db.prepare("SELECT id,node_type,purged_at FROM deleted_notes WHERE id=?").get(nb.id)) as { id: string; node_type: string; purged_at: string | null };
    expect(beforePurged.purged_at).toBeTruthy();
    store.importRemoteFolder(folderOf(nb.id, { title: "未结算S3目录", updatedAt: new Date(Date.now() + 60_000).toISOString() }));
    expect(store.hasTreeNode(nb.id)).toBe(true);
    expect(withMainDb((db) => db.prepare("SELECT id,node_type,purged_at FROM deleted_notes WHERE id=?").get(nb.id))).toEqual(beforePurged);
    expect(store.syncState.isFolderPurged(nb.id)).toBe(true);
    expect(store.syncState.listPurgedNotesForSync().some((item) => item.id === nb.id)).toBe(true);
  });
});
// ===== 5) 日记与格式转换 =====
describe("failpoint：日记与格式转换", () => {
  it("openDiaryDate：文档写入失败 → 日记本/年组/月组/正文一起回滚；已有日记新增月份失败不残留空分组", () => {
    const filesBefore = listFiles(".");
    const before = snapshotAllMain();
    withTrigger("main", "fp_diary_notes",
      "CREATE TRIGGER fp_diary_notes BEFORE INSERT ON notes BEGIN SELECT RAISE(ABORT,'failpoint:diary-note'); END;",
      () => expect(() => store.openDiaryDate("2026-11-09")).toThrow(/failpoint:diary-note/));
    expect(snapshotAllMain()).toEqual(before);
    expect(withMainDb((db) => db.prepare("SELECT COUNT(*) AS c FROM tree_nodes WHERE space='diary' OR title IN ('2026','11')").get())).toEqual({ c: 0 });
    expect(listFiles(".")).toEqual(filesBefore);
    const opened = store.openDiaryDate("2026-11-09");
    expect(opened.created).toBe(true);
    expect(store.hasNote(opened.noteId)).toBe(true);
    expect(listFiles("notes")).toContain(`notes/${opened.noteId}.lake`);
    // 已有日记本：新建 12 月分组 + 文档；让月分组 INSERT 失败。
    const beforeSecond = snapshotAllMain();
    const filesBeforeSecond = listFiles(".");
    withTrigger("main", "fp_diary_month",
      "CREATE TRIGGER fp_diary_month BEFORE INSERT ON tree_nodes WHEN NEW.node_type='group' AND NEW.title='12' BEGIN SELECT RAISE(ABORT,'failpoint:diary-month'); END;",
      () => expect(() => store.openDiaryDate("2026-12-01")).toThrow(/failpoint:diary-month/));
    expect(snapshotAllMain()).toEqual(beforeSecond);
    expect(listFiles(".")).toEqual(filesBeforeSecond);
    expect(leftovers()).toEqual([]);
    const second = store.openDiaryDate("2026-12-01");
    expect(second.created).toBe(true);
    expect(withMainDb((db) => db.prepare("SELECT COUNT(*) AS c FROM tree_nodes WHERE node_type='group' AND title='12'").get())).toEqual({ c: 1 });
    expect(withMainDb((db) => db.prepare("SELECT parent_id FROM notes WHERE id=?").get(second.noteId))).toEqual({ parent_id: expect.any(String) });
  });

  it("convertDiaryNoteToQuickNote：最终软删失败 → 日记原样保留，刚创建的小记/文件/journal 全部清除，重试成功", () => {
    const opened = store.openDiaryDate("2026-11-10");
    store.saveNote(opened.noteId, "2026-11-10", "<p>日记转换独有词</p>");
    const beforeMain = snapshotAllMain();
    const beforeQuickFiles = listFiles("quick-notes");
    expect(searchIds("日记转换独有词")).toContain(opened.noteId);
    withTrigger("main", "fp_diary_softdelete",
      `CREATE TRIGGER fp_diary_softdelete BEFORE UPDATE ON tree_nodes WHEN OLD.id='${opened.noteId}' BEGIN SELECT RAISE(ABORT,'failpoint:diary-softdelete'); END;`,
      () => expect(() => convertDiaryNoteToQuickNote(quickNotes, store, opened.noteId)).toThrow(/failpoint:diary-softdelete/));
    expect(snapshotAllMain()).toEqual(beforeMain);
    expect(listFiles("quick-notes")).toEqual(beforeQuickFiles);
    expect(quickCounts()).toEqual(EMPTY_QUICK);
    expect(quickNotes.listQuickNotes()).toEqual([]);
    expect(quickNotes.listQuickNoteTrash()).toEqual([]);
    expect(quickNotes.listDeletedForSync()).toEqual([]);
    expect(searchIds("日记转换独有词")).toContain(opened.noteId);
    const result = convertDiaryNoteToQuickNote(quickNotes, store, opened.noteId);
    expect(quickNotes.readQuickNote(result.quickNoteId).content.text).toContain("日记转换独有词");
    expect(quickNotes.countQuickNotes()).toBe(1);
    expect(store.trashRepository.list().some((item) => item.id === opened.noteId)).toBe(true);
    expect(searchIds("日记转换独有词")).not.toContain(opened.noteId);
    expect(fs.readFileSync(path.join(root, "notes", `${opened.noteId}.lake`), "utf8")).toBe("<p>日记转换独有词</p>");
  });

  it("convertDiaryNoteToQuickNote：小记 promote（文件 rename）失败 → 无半成品小记，日记原样保留，重试成功", () => {
    const opened = store.openDiaryDate("2026-11-11");
    store.saveNote(opened.noteId, "2026-11-11", "<p>promote失败原文</p>");
    const beforeMain = snapshotAllMain();
    const beforeQuickFiles = listFiles("quick-notes");
    const originalRename = fs.renameSync;
    const spy = vi.spyOn(fs, "renameSync").mockImplementation(((from: fs.PathLike, to: fs.PathLike) => {
      if (String(from).includes("local_convert-") && String(from).endsWith("content.qnote")) throw new Error("failpoint:quick-promote");
      return originalRename(from, to);
    }) as typeof fs.renameSync);
    try {
      expect(() => convertDiaryNoteToQuickNote(quickNotes, store, opened.noteId)).toThrow(/failpoint:quick-promote/);
    } finally { spy.mockRestore(); }
    expect(snapshotAllMain()).toEqual(beforeMain);
    expect(quickCounts()).toEqual(EMPTY_QUICK);
    expect(quickNotes.listQuickNotes()).toEqual([]);
    expect(listFiles("quick-notes")).toEqual(beforeQuickFiles);
    expect(listFiles("quick-notes/staging")).toEqual([]);
    expect(listFiles("quick-notes/items")).toEqual([]);
    expect(listFiles("quick-notes/assets")).toEqual([]);
    expect(store.trashRepository.list()).toEqual([]);
    // 去掉 FS 故障后重试成功。
    const result = convertDiaryNoteToQuickNote(quickNotes, store, opened.noteId);
    expect(quickNotes.readQuickNote(result.quickNoteId).content.body).toContain("promote失败原文");
    expect(quickNotes.countQuickNotes()).toBe(1);
    expect(store.trashRepository.list().some((item) => item.id === opened.noteId)).toBe(true);
  });

  it("convertQuickNoteToLake：notes 插入失败 → 目标文件/行全部回收，journal 保持 prepared，恢复清理后可重试", async () => {
    const draftId = crypto.randomUUID();
    const image = await quickNotes.stageImage(draftId, { bytes: [...PNG], filename: "conv.png" });
    const source = quickNotes.createQuickNote({ text: "小记转文档正文", draftId, stagedImageIds: [image.id] });
    const notebookId = store.createNotebook("小记转换目标").id;
    const beforeMain = snapshotAllMain();
    const beforeFiles = listFiles(".");
    withTrigger("main", "fp_q2l_notes",
      "CREATE TRIGGER fp_q2l_notes BEFORE INSERT ON notes BEGIN SELECT RAISE(ABORT,'failpoint:q2l-notes'); END;",
      () => expect(() => convertQuickNoteToLake(quickNotes, store, source.id, notebookId)).toThrow(/failpoint:q2l-notes/));
    expect(snapshotAllMain()).toEqual(beforeMain);
    expect(listFiles(".")).toEqual(beforeFiles);
    expect(quickNotes.listQuickNotes().map((item) => item.id)).toContain(source.id);
    expect(quickConversions()).toHaveLength(1);
    expect(quickConversions()[0]!.state).toBe("prepared");
    expect(quickNotes.countQuickNotes()).toBe(1);
    // 启动恢复：目标不存在 ⇒ 调用清理未登记目标文件 + 删除 prepared journal，源小记保留。
    const cleanup = vi.fn((noteId: string) => store.removeUntrackedNoteArtifacts(noteId));
    quickNotes.recoverConversions((noteId) => store.hasNote(noteId), cleanup);
    expect(cleanup).toHaveBeenCalledTimes(1);
    expect(quickConversions()).toEqual([]);
    expect(quickNotes.listQuickNotes().map((item) => item.id)).toContain(source.id);
    // 故障移除后重试成功。
    const target = convertQuickNoteToLake(quickNotes, store, source.id, notebookId);
    expect(store.hasNote(target.id)).toBe(true);
    expect(store.readNote(target.id).content).toContain("小记转文档正文");
    expect(fs.existsSync(path.join(root, "note-assets", target.id, image.filename))).toBe(true);
    expect(quickNotes.listQuickNotes().map((item) => item.id)).not.toContain(source.id);
    expect(quickConversions()).toHaveLength(1);
    expect(quickConversions()[0]!.state).toBe("source_deleted_waiting_sync");
    expect(quickNotes.listDeletedForSync().map((item) => item.id)).not.toContain(source.id);
    quickNotes.markTargetNotesSynced(new Set([target.id]));
    expect(quickConversions()[0]!.state).toBe("complete");
    expect(quickNotes.listDeletedForSync().map((item) => item.id)).toContain(source.id);
    expect(leftovers()).toEqual([]);
  });

  it("convertQuickNoteToLake：tree_nodes 插入失败 → notes 行与文件一并回滚，重试成功", async () => {
    const draftId = crypto.randomUUID();
    const image = await quickNotes.stageImage(draftId, { bytes: [...PNG], filename: "conv2.png" });
    const source = quickNotes.createQuickNote({ text: "小记转文档树失败", draftId, stagedImageIds: [image.id] });
    const notebookId = store.createNotebook("小记转换树目标").id;
    const beforeMain = snapshotAllMain();
    const beforeFiles = listFiles(".");
    withTrigger("main", "fp_q2l_tree",
      "CREATE TRIGGER fp_q2l_tree BEFORE INSERT ON tree_nodes WHEN NEW.node_type='note' BEGIN SELECT RAISE(ABORT,'failpoint:q2l-tree'); END;",
      () => expect(() => convertQuickNoteToLake(quickNotes, store, source.id, notebookId)).toThrow(/failpoint:q2l-tree/));
    expect(snapshotAllMain()).toEqual(beforeMain);
    expect(listFiles(".")).toEqual(beforeFiles);
    expect(quickConversions()).toHaveLength(1);
    expect(quickConversions()[0]!.state).toBe("prepared");
    const cleanup = vi.fn((noteId: string) => store.removeUntrackedNoteArtifacts(noteId));
    quickNotes.recoverConversions((noteId) => store.hasNote(noteId), cleanup);
    expect(cleanup).toHaveBeenCalledTimes(1);
    expect(quickConversions()).toEqual([]);
    const target = convertQuickNoteToLake(quickNotes, store, source.id, notebookId);
    expect(store.hasNote(target.id)).toBe(true);
    expect(store.readNote(target.id).content).toContain("小记转文档树失败");
    expect(fs.existsSync(path.join(root, "note-assets", target.id, image.filename))).toBe(true);
    expect(leftovers()).toEqual([]);
  });

  it("convertQuickNoteToLake：目标已建但 journal 推进失败 → 重启恢复完成转换（不重复建文档，不丢源）", async () => {
    const draftId = crypto.randomUUID();
    const image = await quickNotes.stageImage(draftId, { bytes: [...PNG], filename: "conv3.png" });
    const source = quickNotes.createQuickNote({ text: "小记转文档journal失败", draftId, stagedImageIds: [image.id] });
    const notebookId = store.createNotebook("小记转换恢复目标").id;
    withTrigger("quick", "fp_q2l_mark",
      `CREATE TRIGGER fp_q2l_mark BEFORE UPDATE ON quick_note_conversions WHEN OLD.source_quick_note_id='${source.id}' AND OLD.state='prepared' BEGIN SELECT RAISE(ABORT,'failpoint:q2l-mark'); END;`,
      () => expect(() => convertQuickNoteToLake(quickNotes, store, source.id, notebookId)).toThrow(/failpoint:q2l-mark/));
    const conversionTargets = () => store.listTreeNodes().filter((node) => node.nodeType === "note" && node.title.startsWith("未命名文档（"));
    const targets = conversionTargets();
    expect(targets).toHaveLength(1);
    const targetId = targets[0]!.id;
    expect(store.readNote(targetId).content).toContain("小记转文档journal失败");
    expect(fs.existsSync(path.join(root, "note-assets", targetId, image.filename))).toBe(true);
    expect(quickNotes.listQuickNotes().map((item) => item.id)).toContain(source.id);
    expect(quickConversions()).toHaveLength(1);
    expect(quickConversions()[0]!.state).toBe("prepared");
    // 故障移除后重启恢复：目标存在 ⇒ target_created → finalize（删除源小记并写转换墓碑）。
    const cleanup = vi.fn();
    quickNotes.recoverConversions((noteId) => store.hasNote(noteId), cleanup);
    expect(cleanup).not.toHaveBeenCalled();
    expect(conversionTargets()).toHaveLength(1);
    expect(store.hasNote(targetId)).toBe(true);
    expect(store.readNote(targetId).content).toContain("小记转文档journal失败");
    expect(quickNotes.listQuickNotes().map((item) => item.id)).not.toContain(source.id);
    expect(quickNotes.listQuickNoteTrash().map((item) => item.id)).not.toContain(source.id);
    expect(quickConversions()).toHaveLength(1);
    expect(quickConversions()[0]!.state).toBe("source_deleted_waiting_sync");
    expect(quickNotes.listDeletedForSync().map((item) => item.id)).not.toContain(source.id);
    quickNotes.markTargetNotesSynced(new Set([targetId]));
    expect(quickConversions()[0]!.state).toBe("complete");
    expect(quickNotes.listDeletedForSync().map((item) => item.id)).toContain(source.id);
    expect(leftovers()).toEqual([]);
  });

  it("convertQuickNoteToLake：目标已建但 journal 推进失败 → 同会话直接重试复用同一目标，不重复建文档", async () => {
    const draftId = crypto.randomUUID();
    const image = await quickNotes.stageImage(draftId, { bytes: [...PNG], filename: "retry-idempotent.png" });
    const source = quickNotes.createQuickNote({ text: "同会话重试不重复", draftId, stagedImageIds: [image.id] });
    const notebookId = store.createNotebook("同会话重试目标").id;
    withTrigger("quick", "fp_retry_mark",
      `CREATE TRIGGER fp_retry_mark BEFORE UPDATE ON quick_note_conversions WHEN OLD.source_quick_note_id='${source.id}' AND OLD.state='prepared' BEGIN SELECT RAISE(ABORT,'failpoint:retry-mark'); END;`,
      () => expect(() => convertQuickNoteToLake(quickNotes, store, source.id, notebookId)).toThrow(/failpoint:retry-mark/));
    const conversionTargets = () => store.listTreeNodes().filter((node) => node.nodeType === "note" && node.title.startsWith("未命名文档（"));
    expect(conversionTargets()).toHaveLength(1);
    const firstTargetId = conversionTargets()[0]!.id;
    expect(quickNotes.listQuickNotes().map((item) => item.id)).toContain(source.id);
    expect(quickConversions()).toHaveLength(1);
    expect(quickConversions()[0]!.state).toBe("prepared");
    // 不跑 recoverConversions、不重启：同会话直接重试，必须复用已落成的目标而不是再建一篇。
    const retried = convertQuickNoteToLake(quickNotes, store, source.id, notebookId);
    expect(retried.id).toBe(firstTargetId);
    expect(conversionTargets()).toHaveLength(1);
    expect(store.hasNote(firstTargetId)).toBe(true);
    expect(store.readNote(firstTargetId).content).toContain("同会话重试不重复");
    expect(fs.existsSync(path.join(root, "note-assets", firstTargetId, image.filename))).toBe(true);
    expect(quickNotes.listQuickNotes().map((item) => item.id)).not.toContain(source.id);
    expect(quickConversions()).toHaveLength(1);
    expect(quickConversions()[0]).toMatchObject({ source_quick_note_id: source.id, target_note_id: firstTargetId, state: "source_deleted_waiting_sync" });
    expect(leftovers()).toEqual([]);
  });

  it("convertQuickNoteToLake：源已删但 journal 收尾更新失败 → 同会话重试推进 journal，不重复建文档、转换墓碑不丢", async () => {
    const draftId = crypto.randomUUID();
    const image = await quickNotes.stageImage(draftId, { bytes: [...PNG], filename: "retry-finalize.png" });
    const source = quickNotes.createQuickNote({ text: "收尾失败重试", draftId, stagedImageIds: [image.id] });
    const notebookId = store.createNotebook("收尾失败目标").id;
    withTrigger("quick", "fp_retry_finalize",
      "CREATE TRIGGER fp_retry_finalize BEFORE UPDATE ON quick_note_conversions WHEN OLD.state='target_created' AND NEW.state='source_deleted_waiting_sync' BEGIN SELECT RAISE(ABORT,'failpoint:retry-finalize'); END;",
      () => expect(() => convertQuickNoteToLake(quickNotes, store, source.id, notebookId)).toThrow(/failpoint:retry-finalize/));
    const conversionTargets = () => store.listTreeNodes().filter((node) => node.nodeType === "note" && node.title.startsWith("未命名文档（"));
    expect(conversionTargets()).toHaveLength(1);
    const targetId = conversionTargets()[0]!.id;
    expect(store.hasNote(targetId)).toBe(true);
    // 源小记已删并写入转换墓碑，仅 journal 状态停在上一步。
    expect(quickNotes.listQuickNotes().map((item) => item.id)).not.toContain(source.id);
    expect(quickConversions()[0]!.state).toBe("target_created");
    expect(withQuickDb((db) => db.prepare("SELECT conversion_target_note_id,ready_to_sync FROM quick_note_deleted WHERE id=?").get(source.id)))
      .toEqual({ conversion_target_note_id: targetId, ready_to_sync: 0 });
    // 同会话重试：复用目标文档并把 journal 推进到待同步状态（不新建第二篇）。
    const retried = convertQuickNoteToLake(quickNotes, store, source.id, notebookId);
    expect(retried.id).toBe(targetId);
    expect(conversionTargets()).toHaveLength(1);
    expect(store.readNote(targetId).content).toContain("收尾失败重试");
    expect(quickConversions()).toMatchObject([{ source_quick_note_id: source.id, target_note_id: targetId, state: "source_deleted_waiting_sync" }]);
    quickNotes.markTargetNotesSynced(new Set([targetId]));
    expect(quickConversions()[0]!.state).toBe("complete");
    expect(quickNotes.listDeletedForSync().map((item) => item.id)).toContain(source.id);
    expect(leftovers()).toEqual([]);
  });
});
