/**
 * SQLite 查询计划基线（261227）：5k 文档 / 1 万附件规模下的目录 / 搜索 / 回收站关键查询。
 *
 * 只断言查询计划（EXPLAIN QUERY PLAN）的结构，不设任何墙钟时间门限：计划里的
 * SEARCH ... USING INDEX / SCAN 结构在 SQLite 版本内稳定，能直接拦住「新增查询漏索引」或
 * 「索引被删 → 退化成大树表全表扫描」。索引来自真实 schema（Store.bootstrap），
 * SQL 来自真实仓库方法（捕获 prepare 的语句，避免测试里另抄一份 SQL 漂移）。
 */
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import type Database from "better-sqlite3";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Store } from "./store.js";
import { TRASH_NOTEBOOK_ID } from "../src/core/syncDecisions.js";

const DOCS = 5000;
const ATTACHMENTS = 10000;
const TRASH_ROOTS = 120;
const WORKSPACE = "default";
const T0 = "2026-01-01T00:00:00.000Z";

type RawDb = Database.Database;

function explain(db: RawDb, sql: string, params: readonly unknown[]): string[] {
  return (db.prepare("EXPLAIN QUERY PLAN " + sql).all(...(params as never[])) as Array<{ detail: string }>).map((row) => row.detail);
}

/** 捕获一次仓库方法执行中 prepare 的 SQL 与实际绑定参数（不改变执行结果），再对同一条 SQL 跑 EXPLAIN QUERY PLAN。 */
function explainCaptured(db: RawDb, run: () => void, pick: (sql: string) => boolean): { sql: string; plan: string[] } {
  const original = db.prepare.bind(db);
  const captured: Array<{ sql: string; params: unknown[] }> = [];
  (db as unknown as { prepare: (sql: string) => unknown }).prepare = (sql: string) => {
    const statement = original(sql);
    if (!pick(sql)) return statement;
    const record = { sql, params: [] as unknown[] };
    captured.push(record);
    return new Proxy(statement, {
      get(target, prop, receiver) {
        if (prop === "all" || prop === "get" || prop === "run" || prop === "iterate") {
          return (...params: unknown[]) => {
            record.params = params;
            return (target as unknown as Record<string | symbol, (...args: unknown[]) => unknown>)[prop](...params);
          };
        }
        const value = Reflect.get(target, prop, receiver);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
  };
  try {
    run();
  } finally {
    (db as unknown as { prepare: RawDb["prepare"] }).prepare = original;
  }
  expect(captured.length).toBeGreaterThan(0);
  const { sql, params } = captured[0]!;
  return { sql, plan: explain(db, sql, params) };
}

describe("SQLite 查询计划基线（5k 文档 / 1 万附件）", () => {
  let store: Store;
  let db: RawDb;
  let root = "";
  let notebookId = "";

  beforeAll(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), "lake-query-plan-"));
    store = new Store(root);
    store.bootstrap();
    db = (store as unknown as { db: RawDb }).db;
    notebookId = (db.prepare("SELECT id FROM tree_nodes WHERE node_type='notebook' AND parent_id IS NULL AND id != ? LIMIT 1").get(TRASH_NOTEBOOK_ID) as { id: string }).id;

    const insertNode = db.prepare(
      "INSERT INTO tree_nodes(id,workspace_id,parent_id,node_type,title,note_file_id,sort_order,created_at,updated_at,deleted_at,trashed_at,deleted_from_parent_id,is_dirty) VALUES(?,?,?,?,?,?,?,?,?,NULL,?,?,0)",
    );
    const insertNote = db.prepare(
      "INSERT INTO notes(id,title,parent_id,sort_order,updated_at,kind,text_cache,trashed_at,deleted_from_parent_id,is_dirty) VALUES(?,?,?,?,?,'doc',?,?,?,0)",
    );
    const insertOrphan = db.prepare(
      "INSERT INTO orphan_assets(note_id,filename,file_path,size,mime_type) VALUES(?,?,?,?,?)",
    );
    const seed = db.transaction(() => {
      for (let i = 0; i < DOCS; i += 1) {
        const id = "doc-" + i;
        const title = i === 1234 ? "基线检索词目标" : "文档 " + i;
        const body = i === 1234 ? "这里含有基线索关键内容 needle alpha" : "正文 " + i + " 通用内容 lake";
        insertNode.run(id, WORKSPACE, notebookId, "note", title, id, i, T0, T0, null, null);
        insertNote.run(id, title, notebookId, i, T0, body, null, null);
      }
      // 回收站：根节点 parent=回收站笔记本；子节点保留原父（仅 trashed_at 标记），与真实删目录一致。
      for (let i = 0; i < TRASH_ROOTS; i += 1) {
        const id = "trash-" + i;
        insertNode.run(id, WORKSPACE, TRASH_NOTEBOOK_ID, "note", "回收站 " + i, id, i, T0, T0, T0, notebookId);
        insertNote.run(id, "回收站 " + i, TRASH_NOTEBOOK_ID, i, T0, "回收站内容", T0, notebookId);
      }
      const parentTrash = "trash-0";
      for (let i = 0; i < 20; i += 1) {
        const id = "trash-child-" + i;
        insertNode.run(id, WORKSPACE, parentTrash, "note", "回收站子文档 " + i, id, 1000 + i, T0, T0, T0, notebookId);
        insertNote.run(id, "回收站子文档 " + i, parentTrash, 1000 + i, T0, "回收站子内容", T0, notebookId);
      }
      // 1 万附件元数据（桌面附件正文在文件系统；SQLite 侧以 orphan_assets 表计规模）。
      for (let i = 0; i < ATTACHMENTS; i += 1) {
        insertOrphan.run("doc-" + (i % DOCS), "attachment-" + i + ".png", "note-assets/doc-" + (i % DOCS) + "/attachment-" + i + ".png", 1024 + i, "image/png");
      }
    });
    seed();
    (store as unknown as { searchRepository: { rebuild(): void } }).searchRepository.rebuild();
  }, 120_000);

  afterAll(async () => {
    try { db?.close(); } catch { /* 已关闭 */ }
    if (root) { try { await fs.rm(root, { recursive: true, force: true }); } catch { /* ignore */ } }
  });

  it("目录：listTreeNodes（排除回收站子树）走 tree_nodes 索引，不整表扫 tree_nodes", () => {
    const { plan } = explainCaptured(db, () => { store.listTreeNodes(); }, (sql) => sql.includes("FROM tree_nodes t") && sql.includes("trash_ids") && sql.includes("workspace_id"));
    expect(plan.length).toBeGreaterThan(0);
    const trace = plan.join("\n");
    // 基线（261227，SQLite 经 better-sqlite3 13.x）：主查询按下标 idx_tree_nodes_parent 定位活跃树；
    // notes 走主键 LEFT JOIN；回收站子树 CTE 的递归步骤当前为 SCAN t（本测试只固化计划，不声称已优化）。
    expect(plan[0], trace).toBe("SEARCH t USING INDEX idx_tree_nodes_parent (workspace_id=?)");
    expect(plan, trace).toContain("SEARCH n USING INDEX sqlite_autoindex_notes_1 (id=?) LEFT-JOIN");
    expect(plan, trace).toContain("SEARCH tree_nodes USING COVERING INDEX sqlite_autoindex_tree_nodes_1 (id=?)");
    expect(plan.filter((line) => line === "SCAN t")).toHaveLength(1);
  });

  it("搜索：SearchRepository.search 走 notes_fts 索引并命中目标", () => {
    const repository = (store as unknown as { searchRepository: { search(q: string, limit?: number): Array<{ id: string }> } }).searchRepository;
    const { plan } = explainCaptured(db, () => { repository.search("needle", 30); }, (sql) => sql.includes("notes_fts MATCH"));
    const trace = plan.join("\n");
    expect(plan[0], trace).toBe("SCAN notes_fts VIRTUAL TABLE INDEX 0:M2");
    expect(plan, trace).toContain("SEARCH si USING INDEX idx_search_index_rowid (fts_rowid=?)");
    expect(plan, trace).toContain("SEARCH t USING INDEX idx_tree_nodes_note_file (note_file_id=?)");
    expect(plan, trace).toContain("SEARCH n USING INDEX sqlite_autoindex_notes_1 (id=?) LEFT-JOIN");
    expect(repository.search("needle", 30).some((row) => row.id === "doc-1234")).toBe(true);
  });

  it("回收站：TrashRepository.list 的递归 CTE 使用 tree_nodes 索引", () => {
    const { plan } = explainCaptured(db, () => { store.trashRepository.list(); }, (sql) => sql.includes("trash_tree"));
    const trace = plan.join("\n");
    expect(plan[0], trace).toBe("CO-ROUTINE trash_tree");
    // 锚点与递归步骤都使用回收站父链的部分索引 idx_tree_trash_parent（不是全表扫）。
    expect(plan.filter((line) => line === "SEARCH t USING INDEX idx_tree_trash_parent (parent_id=?)"), trace).toHaveLength(1);
    expect(plan.filter((line) => line === "SEARCH c USING INDEX idx_tree_trash_parent (parent_id=?)"), trace).toHaveLength(1);
    const rows = store.trashRepository.list();
    expect(rows.length).toBe(TRASH_ROOTS + 20);
  });
});
