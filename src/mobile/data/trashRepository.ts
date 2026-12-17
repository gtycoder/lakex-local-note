import { sqlParameterBatches } from "../../core/sqlParameterBatch.js";
import { executeBatchInTransaction, type MobileBatchStatement, type MobileDb } from "./dbPortTypes";
import { deleteNoteBodies, deleteHistorySnapshot } from "./noteBodies.js";
import { removeNoteAssetsDirFs } from "../native/assetFs";
import { FALLBACK_NOTEBOOK_ID, FALLBACK_NOTEBOOK_TITLE, TRASH_NOTEBOOK_ID } from "../../core/syncDecisions.js";
import { isTrashExpired, trashParentOf } from "../../core/trashPolicy.js";
import { DIARY_FOLDER_SPACE, normalizeFolderSpace } from "../../core/diary.js";

/**
 * 日记本本身不可删除（261113 用户裁决，AGENTS §3#25②；与桌面 `trashLifecycle.assertNotDiaryNotebook` 同口径）：
 * 只拦**日记本节点**（node_type='notebook' + space='diary'）。
 * 日记条目与年/月分组照常可删 —— 那是软删进回收站、可恢复（「删除这篇日记」是既有能力，别误伤）。
 */
async function isDiaryNotebookRow(d: MobileDb, id: string): Promise<boolean> {
  const row = await d.prepare("SELECT node_type, space FROM folders WHERE id=?").get(id) as
    { node_type?: string; space?: string | null } | undefined;
  return !!row && row.node_type === "notebook" && normalizeFolderSpace(row.space) === DIARY_FOLDER_SPACE;
}

async function assertNotDiaryNotebook(d: MobileDb, id: string, action: string): Promise<void> {
  if (await isDiaryNotebookRow(d, id)) {
    throw new Error("日记本是固定特殊笔记本，不能" + action + "；只允许把里面的单篇日记转成文档移出: " + id);
  }
}

import { appendTrashSearchDeletes, loadTrashSubtree, trashSubtree } from "./trashSubtree.js";

/** 软删树项（note/folder 都级联整棵子树）。
 *  **返回子树里被软删的 note id 列表**（261114 task-8）：删除入口据此关闭已打开标签，
 *  不依赖 UI 当前树是否加载全（首页入口只有全库快照、工作区只有当前笔记本子树）。 */
export async function trashTreeItem(d: MobileDb, id: string, kind: "folder" | "note"): Promise<string[]> {
  return await d.transaction(async () => {
    if (kind === "folder") await assertNotDiaryNotebook(d, id, "删除");
    return await trashSubtree(d, id, new Date().toISOString(), kind);
  });
}

/** 总回收站行：cloudDeleted = 远端已彻底删除、本机仅保留副本（「云端已删除 · 仅本地」）。 */
export interface MobileTrashTreeItem {
  id: string;
  title: string;
  kind: "folder" | "note";
  parentId: string | null;
  nodeType?: "notebook" | "group";
  deletedAt: string | null;
  cloudDeleted: boolean;
  /** 261110：来源是日记本（回收站行打「日记」徽标；判据 = 原始父链，不看标题）。 */
  fromDiary?: boolean;
}

export async function listTrashTree(d: MobileDb): Promise<MobileTrashTreeItem[]> {
  type TreeRow = { id: string; title: string; parent_id: string | null; deleted_from_parent_id: string | null; trashed_at: string | null; cloud_deleted: number };
  type FolderRow = TreeRow & { node_type: string; space: string | null };
  const folders = await d.prepare("SELECT id,title,parent_id,deleted_from_parent_id,trashed_at,cloud_deleted,node_type,space FROM folders WHERE id!=?").all(TRASH_NOTEBOOK_ID) as FolderRow[];
  const notes = await d.prepare("SELECT id,title,parent_id,deleted_from_parent_id,trashed_at,cloud_deleted FROM notes").all() as TreeRow[];
  const byId = new Map([...folders, ...notes].map((row) => [row.id, row]));
  const diary = new Set(folders.filter((row) => row.node_type === "notebook" && row.space === DIARY_FOLDER_SPACE).map((row) => row.id));
  const parentOf = (row: TreeRow) => trashParentOf(row.parent_id, row.deleted_from_parent_id);
  const diaryOrigins = new Map<string, boolean>();
  const isDiaryOrigin = (id: string): boolean => {
    let current: string | null = id;
    const path = new Set<string>();
    while (current && !path.has(current) && !diary.has(current) && !diaryOrigins.has(current)) {
      path.add(current);
      const parent = byId.get(current);
      current = parent ? parentOf(parent) : null;
    }
    const fromDiary = !!current && (diary.has(current) || diaryOrigins.get(current) === true);
    for (const ancestor of path) diaryOrigins.set(ancestor, fromDiary);
    return fromDiary;
  };
  const toItem = (row: TreeRow, kind: MobileTrashTreeItem["kind"]): MobileTrashTreeItem => ({
    id: row.id, title: row.title, kind, parentId: parentOf(row), deletedAt: row.trashed_at,
    cloudDeleted: row.cloud_deleted === 1, fromDiary: isDiaryOrigin(row.id),
  });
  return [
    ...folders.filter((row) => row.trashed_at && !diary.has(row.id)).map((row) => ({
      ...toItem(row, "folder"), nodeType: row.node_type === "notebook" ? "notebook" as const : "group" as const,
    })),
    ...notes.filter((row) => row.trashed_at).map((row) => toItem(row, "note")),
  ].sort((a, b) => (b.deletedAt ?? "").localeCompare(a.deletedAt ?? ""));
}

/**
 * 恢复目标父必须「存在且不在回收站」，否则回落兜底笔记本（对齐桌面 trashLifecycle.restoreTrashItem：130–149）。
 * 261027 conformance 抓到：只 COALESCE(deleted_from_parent_id,parent_id) 会把文档挂到已删目录上 ⇒
 * 活跃文档父级悬空、树里不可见。没有活跃笔记本时懒建「未分类」（与 syncDbPort.defaultNotebookId 同口径）。
 */
/** 261110：沿「原始父链」找到来源是否日记本（只认 space=diary 的笔记本，**不看标题**）。 */
async function resolveDiaryOriginNotebook(d: MobileDb, start: string | null): Promise<string | null> {
  let current = start;
  const seen = new Set<string>();
  while (current && !seen.has(current)) {
    seen.add(current);
    const row = await d.prepare(
      "SELECT node_type, space, parent_id, deleted_from_parent_id FROM folders WHERE id=?",
    ).get(current) as { node_type: string; space: string | null; parent_id: string | null; deleted_from_parent_id: string | null } | undefined;
    if (!row) return null;
    if (row.node_type === "notebook" && row.space === "diary") return current;
    current = row.deleted_from_parent_id ?? row.parent_id;
  }
  return null;
}

/** 261110：恢复日记条目时按标题日期把 年/月 分组补回来（已存在则复用）——"原路返回"。 */
async function ensureDiaryRestoreGroup(d: MobileDb, notebookId: string, title: string): Promise<string> {
  const matched = /^(\d{4})-(\d{2})-\d{2}$/.exec(title.trim());
  if (!matched) return notebookId;
  const findGroup = async (parentId: string, groupTitle: string): Promise<string | null> => {
    const row = await d.prepare(
      "SELECT id FROM folders WHERE parent_id=? AND node_type='group' AND title=? AND trashed_at IS NULL ORDER BY sort_order LIMIT 1",
    ).get(parentId, groupTitle) as { id?: string } | undefined;
    return row?.id ?? null;
  };
  const createGroup = async (parentId: string, groupTitle: string): Promise<string> => {
    const id = "group-" + globalThis.crypto.randomUUID();
    const now = new Date().toISOString();
    const max = await d.prepare("SELECT COALESCE(MAX(sort_order), -1) + 1 AS next FROM folders WHERE parent_id=?").get(parentId) as { next?: number } | undefined;
    await d.prepare(
      "INSERT INTO folders (id,title,parent_id,sort_order,node_type,icon,updated_at,is_dirty) VALUES (?,?,?,?,'group',NULL,?,1)",
    ).run(id, groupTitle, parentId, max?.next ?? 0, now);
    return id;
  };
  const yearId = (await findGroup(notebookId, matched[1])) ?? (await createGroup(notebookId, matched[1]));
  return (await findGroup(yearId, matched[2])) ?? (await createGroup(yearId, matched[2]));
}

async function resolveRestoreParent(
  d: MobileDb,
  preferred: string | null,
  title = "",
): Promise<{ parentId: string | null; fellBack: boolean }> {
  // fellBack = 原位置不可用、回落默认笔记本/「未分类」（261124 桌面事故同口径：恢复必须能如实报落点，不许静默换家）。
  // 日记条目原路返回日记空间不算回落。
  // 261112 task-55 防御性归一（不写数据迁移）：历史损坏行可能把回收站容器 id 当普通父存在（旧 staged 路径）。
  // 读到它一律按「无原父」处理 ⇒ 回落日记本/兜底笔记本，绝不让恢复卡在不存在的目录上。
  if (preferred === TRASH_NOTEBOOK_ID) preferred = null;
  if (preferred) {
    const parent = await d.prepare("SELECT id FROM folders WHERE id=? AND trashed_at IS NULL").get(preferred) as { id?: string } | undefined;
    if (parent?.id) return { parentId: preferred, fellBack: false };
    // G2：移动端 note 也可作父节点（文档下建子文档/子分组）⇒ 原父是**活跃文档**时也必须原样回原位，
    // 否则恢复子文档/子分组会被错误落到首个笔记本根（树结构断裂）。
    const parentNote = await d.prepare("SELECT id FROM notes WHERE id=? AND trashed_at IS NULL").get(preferred) as { id?: string } | undefined;
    if (parentNote?.id) return { parentId: preferred, fellBack: false };
  }
  // 261110：原位置不可用时，**日记条目必须先回日记本**（否则会落进默认笔记本 = 文档空间）。
  const diaryNotebookId = await resolveDiaryOriginNotebook(d, preferred);
  if (diaryNotebookId) {
    const diary = await d.prepare("SELECT id FROM folders WHERE id=? AND node_type='notebook' AND trashed_at IS NULL").get(diaryNotebookId) as { id?: string } | undefined;
    // 原路返回：按标题日期补建 年/月 分组；标题非日期时回日记本根。
    if (diary?.id) return { parentId: await ensureDiaryRestoreGroup(d, diary.id, title), fellBack: false };
  }
  const notebook = await d.prepare(
    "SELECT id FROM folders WHERE node_type='notebook' AND trashed_at IS NULL AND COALESCE(space,'')<>? AND id<>? ORDER BY (id=?) DESC,sort_order,id LIMIT 1",
  ).get(DIARY_FOLDER_SPACE, TRASH_NOTEBOOK_ID, FALLBACK_NOTEBOOK_ID) as { id?: string } | undefined;
  if (notebook?.id) return { parentId: notebook.id, fellBack: true };
  const id = FALLBACK_NOTEBOOK_ID;
  if (await d.prepare("SELECT 1 FROM folders WHERE id=?").get(id)) {
    throw new Error("请先恢复「未分类」笔记本，或新建一个普通笔记本");
  }
  await d.prepare(
    "INSERT INTO folders (id,title,parent_id,sort_order,node_type,icon,updated_at,is_dirty) VALUES (?,?,NULL,0,'notebook',NULL,?,1)"
  ).run(id, FALLBACK_NOTEBOOK_TITLE, new Date().toISOString());
  return { parentId: id, fellBack: true };
}

/** 落点标题（父可能是笔记本/分组/文档）；查不到给空串，UI 自行兜底文案。 */
async function restoreLandingTitle(d: MobileDb, parentId: string | null): Promise<string> {
  if (!parentId) return "";
  const folder = await d.prepare("SELECT title FROM folders WHERE id=?").get(parentId) as { title?: string } | undefined;
  if (folder) return folder.title ?? "";
  const note = await d.prepare("SELECT title FROM notes WHERE id=?").get(parentId) as { title?: string } | undefined;
  return note?.title ?? "";
}

export async function restoreTreeItem(
  d: MobileDb,
  id: string,
  kind: "folder" | "note",
  downloadAssets: (noteIds: string[]) => Promise<void>,
): Promise<{ parentTitle: string; fellBack: boolean }> {
  const restored = await d.transaction(async () => {
    const rows = await loadTrashSubtree(d, id);
    const root = rows.find((row) => row.id === id && row.kind === kind);
    if (!root?.trashed_at) throw new Error("条目已不在回收站");

    const folderIds = rows.filter((row) => row.kind === "folder" && row.trashed_at).map((row) => row.id);
    const noteIds = rows.filter((row) => row.kind === "note" && row.trashed_at).map((row) => row.id);
    const originalParent = trashParentOf(root.parent_id, root.deleted_from_parent_id);
    const landing = root.node_type === "notebook"
      ? { parentId: null, fellBack: false }
      : await resolveRestoreParent(d, originalParent, root.title);
    const now = new Date().toISOString();
    const restoreOperation = globalThis.crypto.randomUUID();
    const statements: MobileBatchStatement[] = [];
    for (const fid of folderIds) {
      statements.push({
        statement: "UPDATE folders SET parent_id=CASE WHEN id=? THEN ? ELSE COALESCE(deleted_from_parent_id,parent_id) END, trashed_at=NULL, updated_at=?, restore_pending_at=?, is_dirty=1, deleted_from_parent_id=NULL, cloud_deleted=0 WHERE id=?",
        values: [id, landing.parentId, now, restoreOperation, fid],
      });
    }
    for (const nid of noteIds) {
      statements.push({
        statement: "UPDATE notes SET parent_id=CASE WHEN id=? THEN ? ELSE COALESCE(deleted_from_parent_id,parent_id) END, trashed_at=NULL, restore_pending_at=?, is_dirty=1, updated_at=?, deleted_from_parent_id=NULL, cloud_deleted=0 WHERE id=?",
        values: [id, landing.parentId, restoreOperation, now, nid],
      });
    }
    await executeBatchInTransaction(d, statements);
    return { parentTitle: await restoreLandingTitle(d, landing.parentId), fellBack: landing.fellBack, noteIds };
  });
  await downloadAssets(restored.noteIds);
  return { parentTitle: restored.parentTitle, fellBack: restored.fellBack };
}

/** 自动过期守卫（回收站自动清理专用；手动「彻底删除」不传，行为不变）。 */
export interface PurgeTreeItemOptions {
  /**
   * 只在该行**此刻仍位于回收站**、且删除时刻早于该 ISO 时刻时才执行（否则什么都不做，返回 false）。
   *
   * 为什么必须带守卫：自动过期的候选列表是**事务外**读的（bridge.listTrashTree），期间用户可能
   * 刚点了「恢复」。purge 与 restore 同在写域串行 ⇒ 进事务后按最新 trashed_at 重判一次，
   * 就能保证「用户恢复赢、绝不删刚恢复的条目」（后台动作不得越过用户的显式撤销）。
   */
  expiredBefore?: string;
  expectedDeletedAt?: string | null;
  localOnly?: boolean;
  cloudDeletedOnly?: boolean;
  allowedIds?: ReadonlySet<string>;
  allowedScopeIds?: ReadonlySet<string>;
}

/**
 * 彻底删除回收站条目（含子树）。
 * - `purged=true` = 本次写了墓碑并物理删行（文件清理在事务外，失败只告警）；
 * - `purged=false` = 守卫不满足（非回收站行 / 已被恢复 / 未到期 / 行不存在 / kind 不符）；
 * - `noteIds` = 本次被物理删除的 note id（供 UI 关闭可能仍打开的标签，261114 task-8 G3）。
 *
 * **守卫（G5）**：只有**回收站行**能被彻底删除（kind 以 DB 行派生，防 bridge 被误用物理删活跃文档）；
 * 另有 expiredBefore 自动过期守卫（事务内按最新 trashed_at 重判，不越过用户恢复）。
 */
export interface PurgeTreeItemResult {
  purged: boolean;
  noteIds: string[];
}

export async function purgeTreeItem(
  d: MobileDb,
  id: string,
  kind: "folder" | "note",
  options: PurgeTreeItemOptions = {},
): Promise<PurgeTreeItemResult> {
  /** 事务外删除的正文/历史文件（事务内只删 DB 行；文件删除幂等、失败不阻断）。 */
  const purgedNoteIds: string[] = [];
  const historyFiles: string[] = [];
  const purged = await d.transaction(async () => {
    const rows = await loadTrashSubtree(d, id);
    const root = rows.find((row) => row.id === id && row.kind === kind);
    if (!root?.trashed_at) return false;
    if (options.expectedDeletedAt !== undefined && options.expectedDeletedAt !== root.trashed_at) return false;
    if (options.expiredBefore && !isTrashExpired(root.trashed_at, options.expiredBefore)) return false;
    if (rows.some((row) => row.node_type === "notebook" && normalizeFolderSpace(row.space) === DIARY_FOLDER_SPACE)) return false;
    if (rows.some((row) => !row.trashed_at || (options.cloudDeletedOnly && row.cloud_deleted !== 1)
      || (options.allowedIds && !options.allowedIds.has(row.id))
      || (options.allowedScopeIds && !options.allowedScopeIds.has(row.id)))) return false;

    const now = new Date().toISOString();
    const statements: MobileBatchStatement[] = [];
    for (const row of rows) {
      if (!options.localOnly) statements.push({
        statement: "INSERT OR REPLACE INTO deleted_notes (id,title,parent_id,sort_order,updated_at,deleted_at,node_type,purged_at) VALUES (?,?,?,?,?,?,?,?)",
        values: [row.id, row.title, row.parent_id, row.sort_order, row.updated_at, now, row.kind, now],
      });
      if (row.kind === "note") purgedNoteIds.push(row.id);
    }
    const folderIds = rows.filter((row) => row.kind === "folder").map((row) => row.id);
    for (const batch of sqlParameterBatches(folderIds)) {
      statements.push({ statement: "DELETE FROM folders WHERE id IN (" + batch.map(() => "?").join(",") + ")", values: batch });
    }
    for (const batch of sqlParameterBatches(purgedNoteIds)) {
      const placeholders = batch.map(() => "?").join(",");
      const histories = await d.prepare(`SELECT file_path FROM note_history WHERE note_id IN (${placeholders})`).all(...batch) as Array<{ file_path: string }>;
      for (const history of histories) historyFiles.push(history.file_path);
      statements.push(
        { statement: `DELETE FROM notes WHERE id IN (${placeholders})`, values: batch },
        { statement: `DELETE FROM note_history WHERE note_id IN (${placeholders})`, values: batch },
        { statement: `DELETE FROM orphan_assets WHERE space='lake' AND note_id IN (${placeholders})`, values: batch },
      );
    }
    await appendTrashSearchDeletes(d, statements, purgedNoteIds);
    await executeBatchInTransaction(d, statements);
    return true;
  });
  // 守卫不满足（非回收站行/已恢复/未到期/kind 不符）⇒ 一行未动，也**不删文件**（用户恢复的条目必须完整）。
  if (!purged) return { purged: false, noteIds: [] };
  // 文件删除放在事务外：失败只留孤儿文件，不影响"已彻底删除"的 DB 判定。
  for (const noteId of purgedNoteIds) {
    await deleteNoteBodies(noteId).catch(() => undefined);
    // MOB-06（261027 审计）：彻底删除必须连附件目录一起清（note-assets/{noteId}/）。
    // 旧实现只删正文/历史 ⇒ 图片/附件以明文留在应用私有目录，与「彻底删除 = 零痕迹」不符。
    // 子节点由上面收集的 purgedNoteIds 覆盖；失败只告警（墓碑已写、索引已清，残留只是孤儿资源）。
    await removeNoteAssetsDirFs(noteId).catch((error) => {
      console.warn("[trash] 彻底删除附件目录失败（残留为孤儿资源，可在资源管理清理）", noteId, error);
    });
  }
  for (const filePath of historyFiles) await deleteHistorySnapshot(filePath).catch(() => undefined);
  return { purged: true, noteIds: purgedNoteIds };
}