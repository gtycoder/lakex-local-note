/**
 * 移动端 SQLite 查询计划基线（261227）：5k 文档 / 1 万附件规模下的目录 / 搜索 / 回收站关键查询。
 *
 * 移动端在测试里跑 sql.js（Web 预览/测试同一套 schema → 原生以同一 SQL 与索引定义建库）。
 * 搜索的 notes_fts 在 sql.js 里不可建（无 FTS5 模块），所以搜索计划只由桌面端（better-sqlite3 含 FTS5）覆盖；
 * 移动端这里覆盖目录 / 活跃列表 / 回收站的关键查询计划（各自可测层次）。
 * 只断言 EXPLAIN QUERY PLAN 的访问路径，不设任何墙钟门限；SQL 来自真实仓库方法（包装 prepare 捕获，
 * 不另抄一份 SQL）。索引来自 applyMobileSchema（与原生同一份 DDL）。
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { applyMobileSchema } from "./schema";
import { SqlJsAsyncDb, SqlJsDb } from "./sqliteDbWeb";
import { listNotebookTree } from "./notebookTreeRepository";
import { listNotes } from "./noteRepository";
import { listTrashTree } from "./trashRepository";
import type { MobileDb } from "./dbPortTypes";

const DOCS = 5000;
const ATTACHMENTS = 10000;
const T0 = "2026-01-01T00:00:00.000Z";

interface Captured { sql: string; params: unknown[] }

async function explainCaptured(
  raw: SqlJsDb,
  asyncDb: SqlJsAsyncDb,
  run: (probe: MobileDb) => Promise<unknown>,
  pick: (sql: string) => boolean,
): Promise<{ sql: string; plan: string[] }> {
  const captured: Captured[] = [];
  const probe = new Proxy(asyncDb, {
    get(target, prop, receiver) {
      if (prop === "prepare") {
        return (sql: string) => {
          const statement = target.prepare(sql);
          if (!pick(sql)) return statement;
          const record: Captured = { sql, params: [] };
          captured.push(record);
          return new Proxy(statement, {
            get(stmt, key, recv) {
              if (key === "all" || key === "get" || key === "run") {
                return (...params: unknown[]) => {
                  record.params = params;
                  return (Reflect.get(stmt, key, recv) as (...args: unknown[]) => unknown).apply(stmt, params);
                };
              }
              const value = Reflect.get(stmt, key, recv);
              return typeof value === "function" ? value.bind(stmt) : value;
            },
          });
        };
      }
      const value = Reflect.get(target, prop, receiver);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
  await run(probe as MobileDb);
  expect(captured.length, "未捕获到查询 SQL").toBeGreaterThan(0);
  const { sql, params } = captured[0]!;
  const plan = raw.prepare("EXPLAIN QUERY PLAN " + sql).all(...params) as Array<{ detail: string }>;
  return { sql, plan: plan.map((row) => String(row.detail)) };
}

describe("移动端 SQLite 查询计划基线（5k 文档 / 1 万附件）", () => {
  let raw: SqlJsDb;
  let db: SqlJsAsyncDb;

  beforeAll(async () => {
    raw = await SqlJsDb.open();
    db = new SqlJsAsyncDb(raw);
    await applyMobileSchema(db);
    raw.transaction(() => {
      raw.prepare("INSERT INTO folders(id,title,parent_id,sort_order,node_type,icon,updated_at,is_dirty,is_purged,cloud_deleted,space) VALUES(?,?,?,?,?,?,?,?,?,?,?)")
        .run("nb-1", "基线笔记本", null, 0, "notebook", null, T0, 0, 0, 0, null);
      const note = raw.prepare("INSERT INTO notes(id,title,parent_id,sort_order,updated_at,created_at,content_hash,is_dirty,is_purged,is_conflict,doc_kind) VALUES(?,?,?,?,?,?,?,?,?,?,?)");
      for (let i = 0; i < DOCS; i += 1) {
        note.run("doc-" + i, i === 1234 ? "基线检索词目标" : "文档 " + i, "nb-1", i, T0, T0, "hash-" + i, 0, 0, 0, "doc");
      }
      // 回收站行：直接标 trashed_at（与移动端软删后的行形态一致）。
      for (let i = 0; i < 120; i += 1) {
        raw.prepare("UPDATE notes SET trashed_at=?, deleted_from_parent_id='nb-1' WHERE id=?").run(T0, "doc-" + i);
      }
      const orphan = raw.prepare("INSERT INTO orphan_assets(note_id,filename,file_path,size,mime_type,space) VALUES(?,?,?,?,?,?)");
      for (let i = 0; i < ATTACHMENTS; i += 1) {
        orphan.run("doc-" + (i % DOCS), "attachment-" + i + ".png", "note-assets/doc-" + (i % DOCS) + "/attachment-" + i + ".png", 1024 + i, "image/png", "lake");
      }
    });
  }, 120_000);

  afterAll(async () => {
    await db?.close();
  });

  it("目录：listNotebookTree 的递归 CTE 使用活跃父子索引", async () => {
    const { plan, sql } = await explainCaptured(raw, db, (probe) => listNotebookTree(probe, "nb-1"), (s) => s.includes("WITH RECURSIVE subtree"));
    const trace = plan.join("\n");
    expect(sql).toContain("WITH RECURSIVE subtree");
    expect(plan[0], trace).toBe("COMPOUND QUERY");
    // 基线（261227，sql.js = SQLite 3.54）：笔记本子树锚点与 notes 外层分支都使用活跃 (parent_id, sort_order) 部分索引。
    expect(plan, trace).toContain("SEARCH folders USING INDEX idx_folders_active_parent_sort (parent_id=?)");
    expect(plan, trace).toContain("SEARCH notes USING INDEX idx_notes_active_parent_sort (parent_id=?)");
    // 递归步骤里的 notes 分支当前按 idx_notes_active_updated 有序扫描（基线记录；不声称已优化）。
    expect(plan, trace).toContain("SCAN notes USING INDEX idx_notes_active_updated");
  });

  it("列表：listNotes 活跃文档列表走部分索引 idx_notes_active_updated", async () => {
    const { plan } = await explainCaptured(raw, db, (probe) => listNotes(probe), (s) => s.includes("FROM notes") && s.includes("ORDER BY updated_at DESC"));
    // 基线：活跃文档列表整表按 idx_notes_active_updated 有序扫描（没有墙钟门限，只看访问路径）。
    expect(plan[0], plan.join("\n")).toBe("SCAN notes USING INDEX idx_notes_active_updated");
  });

  it("回收站：listTrashTree 的列表查询计划", async () => {
    const { plan } = await explainCaptured(raw, db, (probe) => listTrashTree(probe), (s) => s.includes("FROM notes") && !s.includes("WHERE") && !s.includes("JOIN"));
    // 基线：listTrashTree 目前把全库 notes 取回 JS 过滤，计划为 NOTES 全表扫描（记录现状，不是时间门限）。
    expect(plan[0], plan.join("\n")).toBe("SCAN notes");
  });
});
