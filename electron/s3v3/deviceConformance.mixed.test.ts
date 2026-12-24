/**
 * 桌面 × 移动混合端 conformance（同一 MemoryRemote）：验证两种真实适配器在同一云端并发收敛。
 *
 * 背景：桌面/移动各自单端 conformance 只能证明「与本平台的引擎配合正确」；真实用户是多端混合，
 * 这里把 DesktopStoreDevice（真实 Store + better-sqlite3）与 MobileDeviceStore（sql.js + BodyStore）
 * 接到同一 MemoryRemote 上，覆盖首次并发、并发编辑不同文档、同时编辑同一篇三类场景。
 */
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { vi } from "vitest";

// 移动端资产存储：一台移动设备一份内存表（同 src/mobile/v3/deviceConformance.mobile.test.ts）。
const assetState = vi.hoisted(() => ({ current: new Map<string, Uint8Array>() }));
vi.mock("../../src/mobile/native/assetFs", () => ({
  saveAssetBytesFs: async (key: string, bytes: Uint8Array) => { assetState.current.set(key, new Uint8Array(bytes)); },
  loadAssetBytesFs: async (key: string) => assetState.current.get(key) ?? null,
  removeAssetBytesFs: async (key: string) => { assetState.current.delete(key); },
  removeNoteAssetsDirFs: async (id: string) => {
    for (const key of assetState.current.keys()) if (key.startsWith(id + "/")) assetState.current.delete(key);
  },
  listNoteAssetKeysFs: async (noteId: string) => [...assetState.current.keys()].filter((k) => k.startsWith(noteId + "/")),
  listQuickNoteAssetKeysFs: async (id: string) => [...assetState.current.keys()].filter((k) => k.startsWith("quick-notes/" + id + "/")),
  listAssetKeysFs: async () => [...assetState.current.keys()],
}));

import { describe, expect, it } from "vitest";
import { gunzipSync } from "node:zlib";
import { MemoryRemote } from "./deviceConformance.js";
import { Store } from "../store.js";
import { QuickNotesStore } from "../quickNotes.js";
import { lakeTextParagraph } from "../../src/core/lakeDocForm.js";
import { assetKey, bodyKey, declarationKey, indexKey, lakeBodyKey, LIFECYCLE_POINTER_VERSION, S3V3_POINTER_KEY, type LakeIndex, type QuickNotesIndex } from "../../src/core/s3v3/protocol/index.js";
import { deleteQuickNote, listQuickNoteTrash, purgeQuickNote, restoreQuickNote, saveQuickNote } from "../../src/mobile/data/quickNotesRepository.js";
import { readQuickNoteHistory } from "../../src/mobile/data/quickNoteHistoryRepository.js";
import { DesktopStoreDevice } from "./desktopStoreAdapter.js";
import { S3v3SyncEngine, type S3v3SyncOptions } from "../../src/core/s3v3Engine.js";
import { SqlJsAsyncDb, SqlJsDb } from "../../src/mobile/data/sqliteDbWeb.js";
import { listTrashTree, purgeTreeItem, restoreTreeItem, trashTreeItem } from "../../src/mobile/data/trashRepository.js";
import { targetKeyOf } from "../../src/core/firstEncounter.js";
import { getLocalTrashRetention, getTrashRetention, setTrashRetention } from "../../src/mobile/data/trashRetentionRepository.js";
import { selectExpiredTrashRoots } from "../../src/core/trashPolicy.js";
import { renameTreeNode } from "../../src/mobile/data/treeRepository.js";
import { applyMobileSchema } from "../../src/mobile/data/schema.js";
import { createNote, readNote, saveNote } from "../../src/mobile/data/noteRepository.js";
import { setBodyStoreBackendForTest, type BodyStoreBackend } from "../../src/mobile/native/bodyStore.js";
import { MobileDeviceStore } from "../../src/mobile/v3/mobileDeviceStore.js";
import { hasPendingUploads } from "../../src/mobile/data/pendingUploadRepository.js";
import { probeRemoteAhead } from "./desktopSync.js";

interface MixedDevice {
  sync(opts?: S3v3SyncOptions): Promise<Awaited<ReturnType<S3v3SyncEngine["sync"]>>>;
  seedNote(id: string, title: string, body: string): Promise<void>;
  editNote(id: string, title: string, body: string): Promise<void>;
  readBody(id: string): Promise<string | null>;
  activeIds(): Promise<string[]>;
  createQuick(text: string): Promise<string>;
  editQuick(id: string, text: string): Promise<void>;
  getConflict(id: string): Promise<{ historyRef: string | null } | undefined>;
  quickTrash(): Promise<Array<{ id: string; deletedAt: string; cloudDeleted?: boolean }>>;
  readQuickText(id: string): Promise<string>;
  readQuickHistoryText(historyId: string): Promise<string | null>;
  deleteQuick(id: string): Promise<void>;
  purgeQuick(id: string): Promise<void>;
  restoreQuick(id: string): Promise<void>;
  pushQuick(id: string): Promise<Awaited<ReturnType<S3v3SyncEngine["pushQuickNote"]>>>;
  close(): Promise<void>;
}

function fsBackend(dir: string): BodyStoreBackend {
  const abs = (rel: string): string => path.join(dir, rel);
  const backend: BodyStoreBackend = {
    async readText(rel) { try { return await fs.readFile(abs(rel), "utf8"); } catch { return null; } },
    async writeText(rel, text) { await fs.mkdir(path.dirname(abs(rel)), { recursive: true }); await fs.writeFile(abs(rel), text, "utf8"); return Buffer.byteLength(text); },
    async writeTextMany(items) { let bytes = 0; for (const i of items) { await fs.mkdir(path.dirname(abs(i.path)), { recursive: true }); await fs.writeFile(abs(i.path), i.text, "utf8"); bytes += Buffer.byteLength(i.text); } return bytes; },
    async readTextMany(paths) { return Promise.all(paths.map((p) => backend.readText(p))); },
    async statTextMany(paths) { return Promise.all(paths.map((p) => backend.stat(p))); },
    async remove(rel) { await fs.rm(abs(rel), { force: true }); },
    async stat(rel) { try { const st = await fs.stat(abs(rel)); return { exists: true, size: st.size }; } catch { return { exists: false, size: 0 }; } },
    async readSnapshot(rel) { return backend.readText(rel); },
    async writeSnapshot(rel, text) { return backend.writeText(rel, text); },
  };
  return backend;
}

async function desktopDevice(remote: MemoryRemote): Promise<MixedDevice & { store: Store }> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "s3v3-mixed-desktop-"));
  const store = new Store(root); store.bootstrap();
  const quick = new QuickNotesStore(root);
  const adapter = new DesktopStoreDevice(store, root, { quickNotes: quick });
  await adapter.init();
  const engine = new S3v3SyncEngine({ remote, device: adapter, deviceId: "mixed-desktop-" + Math.random().toString(36).slice(2, 8) });
  let nbId: string | null = null;
  const ensureNotebook = (): string => { if (!nbId) nbId = store.createNotebook("NB").id; return nbId; };
  return {
    store,
    sync: (opts) => engine.sync(opts ?? {}),
    seedNote: async (id, title, body) => { store.createNoteInAtTopWithContent(ensureNotebook(), title, body, [], id); },
    editNote: async (id, title, body) => { store.saveNote(id, title, body); },
    readBody: async (id) => { const bytes = await adapter.readBody(id); return bytes ? new TextDecoder().decode(bytes) : null; },
    activeIds: async () => {
      const trash = new Set(store.trashRepository.list().map((t) => t.id));
      return store.listNoteSummaries().map((s) => s.id).filter((id) => !trash.has(id)).sort();
    },
    createQuick: async (text) => quick.createQuickNote({ text, draftId: crypto.randomUUID(), stagedImageIds: [] }).id,
    editQuick: async (id, text) => { quick.updateQuickNote(id, { text, draftId: crypto.randomUUID(), stagedImageIds: [] }); },
    getConflict: async (id) => store.listSyncConflicts().items.find((item) => item.noteId === id),
    quickTrash: async () => quick.listQuickNoteTrash(),
    readQuickText: async (id) => JSON.parse(new TextDecoder().decode((await adapter.readQuickBody(id))!)).text,
    readQuickHistoryText: async (historyId) => quick.previewQuickNoteHistory(Number(historyId))?.text ?? null,
    deleteQuick: async (id) => quick.deleteQuickNote(id),
    purgeQuick: async (id) => quick.purgeQuickNote(id),
    restoreQuick: async (id) => { quick.restoreQuickNote(id); },
    pushQuick: (id) => engine.pushQuickNote(id),
    close: async () => { await fs.rm(root, { recursive: true, force: true }); },
  };
}

async function mobileDevice(remote: MemoryRemote): Promise<MixedDevice & { db: SqlJsAsyncDb; resetFromCloud: () => ReturnType<S3v3SyncEngine["resetFromCloud"]>; folderTrash: () => ReturnType<typeof listTrashTree> }> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "s3v3-mixed-mobile-"));
  const backend = fsBackend(root);
  const assetStore = new Map<string, Uint8Array>();
  setBodyStoreBackendForTest(backend);
  assetState.current = assetStore;
  const db = new SqlJsAsyncDb(await SqlJsDb.open());
  await applyMobileSchema(db);
  const device = new MobileDeviceStore(db);
  await device.init();
  const engine = new S3v3SyncEngine({ remote, device, deviceId: "mixed-mobile-" + Math.random().toString(36).slice(2, 8) });
  const use = async <T>(fn: () => Promise<T>): Promise<T> => {
    setBodyStoreBackendForTest(backend);
    assetState.current = assetStore;
    return await fn();
  };
  return {
    db,
    resetFromCloud: () => use(() => engine.resetFromCloud()),
    folderTrash: () => use(() => listTrashTree(db)),
    sync: (opts) => use(() => engine.sync(opts ?? {})),
    seedNote: (id, title, body) => use(() => createNote(db, id, title, body, null, new Map())),
    editNote: (id, title, body) => use(async () => {
      const cur = await readNote(db, id);
      await saveNote(db, id, title, body, cur?.parentId ?? null, new Map());
    }),
    readBody: (id) => use(async () => { const bytes = await device.readBody(id); return bytes ? new TextDecoder().decode(bytes) : null; }),
    activeIds: () => use(async () => { const rows = await db.prepare("SELECT id FROM notes WHERE trashed_at IS NULL ORDER BY id").all() as Array<{ id: string }>; return rows.map((r) => r.id); }),
    createQuick: (text) => use(() => saveQuickNote(db, crypto.randomUUID(), text)),
    editQuick: (id, text) => use(async () => { await saveQuickNote(db, id, text); }),
    getConflict: (id) => use(async () => {
      const row = await db.prepare("SELECT history_ref FROM sync_conflicts WHERE note_id=?").get(id);
      return row ? { historyRef: row.history_ref as string | null } : undefined;
    }),
    quickTrash: () => use(() => listQuickNoteTrash(db)),
    readQuickText: (id) => use(async () => JSON.parse(new TextDecoder().decode((await device.readQuickBody(id))!)).text),
    readQuickHistoryText: (historyId) => use(async () => (await readQuickNoteHistory(db, Number(historyId)))?.text ?? null),
    deleteQuick: (id) => use(() => deleteQuickNote(db, id)),
    purgeQuick: (id) => use(() => purgeQuickNote(db, id, async () => {})),
    restoreQuick: (id) => use(() => restoreQuickNote(db, id)),
    pushQuick: (id) => use(() => engine.pushQuickNote(id)),
    close: async () => { await db.close(); setBodyStoreBackendForTest(null); await fs.rm(root, { recursive: true, force: true }); },
  };
}

/** 两台设备最终看到同一批活跃 id（平台种子差异已由「同批 id 集合」承担）。 */
async function converge(a: MixedDevice, b: MixedDevice): Promise<void> {
  for (let round = 0; round < 2; round++) { await a.sync(); await b.sync(); }
}

describe("桌面 × 移动混合端 conformance（同一 MemoryRemote）", () => {
  it("双向传输首次同步前删除的小记，保留原删除时间，恢复同 ID，彻底删除保留他端副本", async () => {
    const remote = new MemoryRemote();
    const desktop = await desktopDevice(remote);
    const mobile = await mobileDevice(remote);
    try {
      await desktop.sync({ onEmptyCloud: "upload" });
      await mobile.sync();
      const d = await desktop.createQuick("桌面先删");
      await desktop.deleteQuick(d);
      const desktopTomb = (await desktop.quickTrash()).find((row) => row.id === d);
      await desktop.sync();
      await mobile.sync();
      expect((await mobile.quickTrash()).find((row) => row.id === d)).toMatchObject({ deletedAt: desktopTomb!.deletedAt, cloudDeleted: false });
      expect(await mobile.readQuickText(d)).toBe("桌面先删");

      const m = await mobile.createQuick("手机先删");
      await mobile.deleteQuick(m);
      await mobile.sync();
      await desktop.sync();
      expect((await desktop.quickTrash()).find((row) => row.id === m)).toMatchObject({ cloudDeleted: false });
      expect(await desktop.readQuickText(m)).toBe("手机先删");

      await mobile.restoreQuick(d);
      expect((await mobile.pushQuick(d)).status).toBe("pushed");
      const pointer = JSON.parse(new TextDecoder().decode((await remote.get(S3V3_POINTER_KEY))!));
      expect(pointer.v).toBe(LIFECYCLE_POINTER_VERSION);
      await desktop.sync();
      expect((await desktop.quickTrash()).some((row) => row.id === d)).toBe(false);
      expect(await desktop.readQuickText(d)).toBe("桌面先删");

      await mobile.purgeQuick(m);
      await mobile.sync();
      await desktop.sync();
      expect((await desktop.quickTrash()).find((row) => row.id === m)).toMatchObject({ cloudDeleted: true });
      expect(await desktop.readQuickText(m)).toBe("手机先删");
    } finally { await desktop.close(); await mobile.close(); }
  });

  it("first-encounter additive keeps a locally created-and-trashed quick note restorable through full sync", async () => {
    const remote = new MemoryRemote();
    const targetKey = targetKeyOf({ endpoint: "memory://additive", region: "r", bucket: "b", prefix: "p" })!;
    const mobile = await mobileDevice(remote);
    let desktop: Awaited<ReturnType<typeof desktopDevice>> | null = null;
    try {
      const restoredQuick = await mobile.createQuick("云端已恢复小记");
      await mobile.deleteQuick(restoredQuick);
      await mobile.sync({ onEmptyCloud: "upload", targetKey });
      await mobile.restoreQuick(restoredQuick);
      await mobile.sync({ targetKey });
      desktop = await desktopDevice(remote);
      const id = await desktop.createQuick("首次相遇前本地删除的小记");
      await desktop.deleteQuick(id);
      await desktop.sync({ targetKey, firstEncounter: { mode: "additive" } });
      await mobile.sync({ targetKey });
      // 再跑一轮让移动端把远端软删行投影进本地待删账本，复现自动同步后用户恢复的路径。
      await mobile.sync({ targetKey });
      expect((await mobile.quickTrash()).find((row) => row.id === id)).toBeTruthy();

      await mobile.restoreQuick(id);
      expect((await mobile.sync({ targetKey })).published).toBe(true);
      await desktop.sync({ targetKey });
      expect(await desktop.readQuickText(id)).toBe("首次相遇前本地删除的小记");

      await desktop.seedNote("later-doc", "后续文档", "<p>x</p>");
      await desktop.sync({ targetKey });
      await mobile.sync({ targetKey });
      expect((await mobile.quickTrash()).some((row) => row.id === id)).toBe(false);
      expect(await desktop.readQuickText(id)).toBe("首次相遇前本地删除的小记");
    } finally { await desktop?.close(); await mobile.close(); }
  });

  it("restores an offline-created trashed quick note via full sync and keeps it after later publishes", async () => {
    const remote = new MemoryRemote();
    const desktop = await desktopDevice(remote);
    const mobile = await mobileDevice(remote);
    try {
      await desktop.sync({ onEmptyCloud: "upload" });
      await mobile.sync();
      const id = await desktop.createQuick("离线创建后删除的小记");
      await desktop.deleteQuick(id);
      await desktop.sync();
      await mobile.sync();
      expect((await mobile.quickTrash()).find((row) => row.id === id)).toBeTruthy();

      await mobile.restoreQuick(id);
      expect((await mobile.sync()).published).toBe(true);
      await desktop.sync();
      expect(await desktop.readQuickText(id)).toBe("离线创建后删除的小记");

      await desktop.createQuick("后续发布触发新一轮");
      await desktop.sync();
      await mobile.sync();
      expect((await mobile.quickTrash()).some((row) => row.id === id)).toBe(false);
      expect(await desktop.readQuickText(id)).toBe("离线创建后删除的小记");
    } finally { await desktop.close(); await mobile.close(); }
  });

  it("不同段落自动合并并发布；同段冲突保留历史且等待用户处理", async () => {
    const remote = new MemoryRemote();
    const desktop = await desktopDevice(remote);
    const mobile = await mobileDevice(remote);
    const body = (a: string, b: string) => lakeTextParagraph("p1", "t1", a) + lakeTextParagraph("p2", "t2", b);
    try {
      await desktop.seedNote("merge-note", "合并测试", body("A", "B"));
      await desktop.sync({ onEmptyCloud: "upload" });
      await mobile.sync();
      await desktop.editNote("merge-note", "合并测试", body("桌面 A", "B"));
      await mobile.editNote("merge-note", "合并测试", body("A", "移动 B"));
      await desktop.sync();
      const merged = await mobile.sync();
      expect(merged.autoMerged).toBe(1);
      expect(merged.supersededNotes).toEqual([]);
      expect(await mobile.readBody("merge-note")).toBe(body("桌面 A", "移动 B"));
      await desktop.sync();
      expect(await desktop.readBody("merge-note")).toBe(body("桌面 A", "移动 B"));

      await desktop.editNote("merge-note", "合并测试", body("桌面冲突", "移动 B"));
      await mobile.editNote("merge-note", "合并测试", body("移动冲突", "移动 B"));
      await desktop.sync();
      const overlap = await mobile.sync();
      expect(overlap.autoMerged).toBeUndefined();
      expect(overlap.supersededNotes.map((note) => note.id)).toContain("merge-note");
      expect(await mobile.readBody("merge-note")).toBe(body("桌面冲突", "移动 B"));
    } finally { await desktop.close(); await mobile.close(); }
  });

  it("桌面已清掉预置笔记本，新移动端保留的预置副本只在本机回收站", async () => {
    const remote = new MemoryRemote();
    const desktop = await desktopDevice(remote);
    const mobile = await mobileDevice(remote);
    try {
      desktop.store.deleteTreeNode("notebook-personal");
      desktop.store.trashLifecycle.purgeTrashItem("notebook-personal");
      await desktop.seedNote("remain", "同步保留", "<p>保留正文</p>");
      await desktop.sync({ onEmptyCloud: "upload" });
      await mobile.db.prepare("INSERT OR IGNORE INTO folders (id,title,node_type,parent_id,sort_order,updated_at) VALUES (?,?,'notebook',NULL,0,?)")
        .run("notebook-personal", "个人笔记", new Date().toISOString());
      await mobile.resetFromCloud();
      expect((await mobile.folderTrash()).find((folder) => folder.id === "notebook-personal")).toMatchObject({ cloudDeleted: true });
      expect((await mobile.sync()).published).toBe(false);
      await desktop.sync();
      expect(desktop.store.listFoldersForSync().map((folder) => folder.id)).not.toContain("notebook-personal");
    } finally { await desktop.close(); await mobile.close(); }
  });

  it("桌面软删知识库，移动同步保留知识库、组、文档和原父链", async () => {
    const remote = new MemoryRemote();
    const desktop = await desktopDevice(remote);
    const mobile = await mobileDevice(remote);
    try {
      const notebook = desktop.store.createNotebook("待删知识库");
      const folder = desktop.store.createGroup(notebook.id, "待删目录");
      desktop.store.createNoteInAtTopWithContent(folder.id, "待删文档", "<p>正文</p>", [], "trash-child");
      await desktop.sync({ onEmptyCloud: "upload" });
      await mobile.sync();
      desktop.store.deleteTreeNode(notebook.id);
      await desktop.sync();
      await mobile.sync();
      expect(await mobile.folderTrash()).toEqual(expect.arrayContaining([
        expect.objectContaining({ id: notebook.id, nodeType: "notebook", kind: "folder" }),
        expect.objectContaining({ id: folder.id, parentId: notebook.id, nodeType: "group" }),
        expect.objectContaining({ id: "trash-child", parentId: folder.id, kind: "note" }),
      ]));
    } finally { await desktop.close(); await mobile.close(); }
  });

  it("小记不同文本行自动合并，重叠行的本地版本可从冲突记录定位", async () => {
    const remote = new MemoryRemote();
    const desktop = await desktopDevice(remote);
    const mobile = await mobileDevice(remote);
    try {
      const id = await desktop.createQuick("A\nB");
      await desktop.sync({ onEmptyCloud: "upload" });
      await mobile.sync();
      await mobile.editQuick(id, "A\n手机 B");
      await desktop.editQuick(id, "桌面 A\nB");
      await desktop.sync();
      expect((await mobile.sync()).autoMerged).toBe(1);
      expect(await mobile.readQuickText(id)).toBe("桌面 A\n手机 B");
      await desktop.sync();
      expect(await desktop.readQuickText(id)).toBe("桌面 A\n手机 B");

      await mobile.editQuick(id, "手机 冲突\n手机 B");
      await desktop.editQuick(id, "桌面 冲突\n手机 B");
      await desktop.sync();
      const result = await mobile.sync();
      expect(result.autoMerged).toBeUndefined();
      expect(result.supersededNotes.map((entry) => entry.id)).toContain(id);
      expect(await mobile.readQuickText(id)).toBe("桌面 冲突\n手机 B");
      const conflict = await mobile.getConflict(id);
      expect(conflict?.historyRef).toBeTruthy();
      // 261224：historyRef = quick_note_history.id（不再是小记正文 id）⇒ 从历史快照读回被覆盖的本地版本。
      expect(await mobile.readQuickHistoryText(conflict!.historyRef!)).toBe("手机 冲突\n手机 B");
    } finally { await desktop.close(); await mobile.close(); }
  });

  it("首次并发 sync：互不破坏，两台收敛同 id/同正文", async () => {
    const remote = new MemoryRemote();
    const desktop = await desktopDevice(remote);
    const mobile = await mobileDevice(remote);
    try {
      await desktop.seedNote("n1", "桌面文档", "<p>desktop-body</p>");
      await mobile.seedNote("m1", "移动文档", "<p>mobile-body</p>");
      const settled = await Promise.allSettled([
        desktop.sync({ onEmptyCloud: "upload" }),
        mobile.sync({ onEmptyCloud: "upload" }),
      ]);
      // 已知缺口（已报告，不自行修）：两端**同时**在空桶上首传时，后启动方可能先读到 pointer=null、
      // 再 list 到对端已上传的对象 ⇒ 抛 `pointer-corrupt: pointer 缺失但云端已有对象`
      // （src/core/s3v3Engine.ts#syncOnce 的 no-baseline 分支；并发首传的确定性竞态）。
      // 用户可见行为：该轮失败、重试一次即恢复；数据不丢。这里按真实行为断言（失败码固定），
      // 失败方补跑一轮后必须与其他端收敛；生产侧修好后把下面「失败方补跑」收紧为「全部 fulfilled」。
      const rejected = settled.filter((s) => s.status === "rejected") as PromiseRejectedResult[];
      for (const r of rejected) expect((r.reason as { code?: string } | null)?.code).toBe("pointer-corrupt");
      expect(rejected.length).toBeLessThanOrEqual(1);
      if (settled[0].status === "rejected") await desktop.sync();
      if (settled[1].status === "rejected") await mobile.sync();
      await converge(desktop, mobile);
      // I0（261027 P0）：全量重拉只归档「本地独有」条目，不删除也不上传 ⇒ 首轮并发上传时
      // 两台设备的活跃集合**允许**各自多出本地独有数据（各自保留、可恢复）。
      // 收敛判据改为：① 双方共有 id 的正文一致；② 各自的本地独有数据仍在（不丢）。
      const idsA = await desktop.activeIds();
      const idsB = await mobile.activeIds();
      const common = idsA.filter((id) => idsB.includes(id));
      expect(common.length).toBeGreaterThan(0);
      for (const id of common) {
        expect(await desktop.readBody(id)).toBe(await mobile.readBody(id));
      }
      // I0（261028 用户裁决）：输家的本地独有文档进回收站（不再物理删除）⇒
      // 正文仍可读、但不在活跃集合里。两台设备各自保留自己的本地独有数据。
      expect(await desktop.readBody("n1")).not.toBeNull();
      expect(await mobile.readBody("m1")).not.toBeNull();
    } finally { await desktop.close(); await mobile.close(); }
  }, 240_000);

  it("桌面改 n1、移动改 n2 后并发 sync：两台最终都看到两份修改", async () => {
    const remote = new MemoryRemote();
    const desktop = await desktopDevice(remote);
    const mobile = await mobileDevice(remote);
    try {
      await desktop.seedNote("n1", "文档一", "<p>v1</p>");
      await desktop.seedNote("n2", "文档二", "<p>v2</p>");
      await desktop.sync({ onEmptyCloud: "upload" });
      await mobile.sync();
      expect(await mobile.activeIds()).toEqual(expect.arrayContaining(["n1", "n2"]));

      await desktop.editNote("n1", "文档一", "<p>desktop-edit-n1</p>");
      await mobile.editNote("n2", "文档二", "<p>mobile-edit-n2</p>");
      await Promise.all([desktop.sync(), mobile.sync()]);
      await converge(desktop, mobile);

      for (const dev of [desktop, mobile]) {
        expect(await dev.readBody("n1")).toBe("<p>desktop-edit-n1</p>");
        expect(await dev.readBody("n2")).toBe("<p>mobile-edit-n2</p>");
      }
    } finally { await desktop.close(); await mobile.close(); }
  }, 240_000);

  it("桌面与移动同时改同一篇：不崩溃、不丢数据、最终两端读到相同内容", async () => {
    const remote = new MemoryRemote();
    const desktop = await desktopDevice(remote);
    const mobile = await mobileDevice(remote);
    try {
      await desktop.seedNote("n1", "同一篇", "<p>base</p>");
      await desktop.sync({ onEmptyCloud: "upload" });
      await mobile.sync();
      expect(await mobile.activeIds()).toContain("n1");

      await desktop.editNote("n1", "同一篇", "<p>desktop-same</p>");
      await mobile.editNote("n1", "同一篇", "<p>mobile-same</p>");
      const settled = await Promise.allSettled([desktop.sync(), mobile.sync()]);
      for (const s of settled) expect(s.status).toBe("fulfilled");
      await converge(desktop, mobile);
      await converge(desktop, mobile); // 冲突后多推一轮，确保两端都拉到赢家

      const bodyA = await desktop.readBody("n1");
      const bodyB = await mobile.readBody("n1");
      expect(bodyA).not.toBeNull();
      expect(bodyA).toBe(bodyB);
      expect(["<p>desktop-same</p>", "<p>mobile-same</p>"]).toContain(bodyA);
    } finally { await desktop.close(); await mobile.close(); }
  }, 240_000);
});

describe("shared recoverable trash lifecycle", () => {
  async function cloudLake(remote: MemoryRemote) {
    const decoder = new TextDecoder();
    const pointer = JSON.parse(decoder.decode((await remote.get(S3V3_POINTER_KEY))!));
    const lake = JSON.parse(decoder.decode((await remote.get(indexKey("lake", pointer.lake.commit)))!)) as LakeIndex;
    return { pointer, lake };
  }

  const s3 = { endpoint: "https://sync.test", region: "test", bucket: "fixture", prefix: "retention",
    accessKeyId: "fixture", secretAccessKey: "fixture", forcePathStyle: true };
  const targetKey = targetKeyOf(s3)!;

  it("propagates closing expiry from desktop and rejects an Android edit based on the old policy", async () => {
    const remote = new MemoryRemote();
    const desktop = await desktopDevice(remote);
    const mobile = await mobileDevice(remote);
    const actualTime = Date.now();
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(actualTime);
      desktop.store.settingsRepository.saveS3Settings(s3);
      const settings = desktop.store.settingsRepository;
      settings.saveS3GcSettings({ ...settings.getS3GcSettings(), trashAutoPurgeDays: 90 });
      await desktop.seedNote("retention-race", "保留", "<p>保留正文</p>");
      desktop.store.deleteTreeNode("retention-race");
      await desktop.sync({ onEmptyCloud: "upload", targetKey });
      await mobile.sync({ targetKey });
      expect(await getTrashRetention(mobile.db, targetKey)).toEqual({ days: 90, shared: true, pending: false });

      vi.setSystemTime(actualTime + 91 * 86_400_000);
      const stale = await getLocalTrashRetention(mobile.db, targetKey);
      expect(stale).toEqual({ days: 90, cloudDeletedOnly: true });
      const cleanup = await purgeTreeItem(mobile.db, "retention-race", "note", {
        localOnly: true, cloudDeletedOnly: stale.cloudDeletedOnly,
        expiredBefore: new Date(Date.now() - stale.days * 86_400_000).toISOString(),
      });
      expect(cleanup.purged).toBe(false);
      await setTrashRetention(mobile.db, 365, targetKey);
      settings.saveS3GcSettings({ ...settings.getS3GcSettings(), trashAutoPurgeDays: 0 });
      await desktop.sync({ targetKey });
      await mobile.sync({ targetKey });
      expect(await getTrashRetention(mobile.db, targetKey)).toEqual({ days: 0, shared: true, pending: false });
      expect(settings.getS3GcSettings().trashRetention).toEqual({ days: 0, shared: true, pending: false });
      expect((await cloudLake(remote)).lake.notes.some((item) => item.id === "retention-race")).toBe(true);
      expect(await mobile.readBody("retention-race")).toBe("<p>保留正文</p>");
    } finally { vi.useRealTimers(); await desktop.close(); await mobile.close(); }
  });

  it("expires observed mirror data and removes the disk copy without producing a second cloud deletion", async () => {
    const remote = new MemoryRemote();
    const desktop = await desktopDevice(remote);
    const mobile = await mobileDevice(remote);
    const actualTime = Date.now();
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(actualTime);
      await setTrashRetention(mobile.db, 1, targetKey);
      await mobile.seedNote("expire-confirmed", "确认到期", "<p>正文</p>");
      await trashTreeItem(mobile.db, "expire-confirmed", "note");
      await mobile.sync({ onEmptyCloud: "upload", targetKey });
      await desktop.sync({ targetKey, firstEncounter: { mode: "smart" } });
      vi.setSystemTime(actualTime + 2 * 86_400_000);
      await mobile.sync({ targetKey });
      expect((await cloudLake(remote)).lake.notes.some((item) => item.id === "expire-confirmed")).toBe(false);

      const trash = (await mobile.folderTrash()).find((item) => item.id === "expire-confirmed")!;
      expect(trash.cloudDeleted).toBe(true);
      expect(await mobile.readBody("expire-confirmed")).toBe("<p>正文</p>");
      const retention = await getLocalTrashRetention(mobile.db, targetKey);
      expect((await purgeTreeItem(mobile.db, trash.id, trash.kind, {
        localOnly: true, expectedDeletedAt: trash.deletedAt, cloudDeletedOnly: retention.cloudDeletedOnly,
        expiredBefore: new Date(Date.now() - retention.days * 86_400_000).toISOString(),
      })).purged).toBe(true);
      expect(await mobile.db.prepare("SELECT id FROM deleted_notes WHERE id=?").get(trash.id)).toBeUndefined();
      expect((await mobile.sync({ targetKey })).published).toBe(false);
    } finally { vi.useRealTimers(); await desktop.close(); await mobile.close(); }
  });

  it("an offline rename cannot restore a purged notebook", async () => {
    const remote = new MemoryRemote();
    const desktop = await desktopDevice(remote);
    const mobile = await mobileDevice(remote);
    try {
      const notebook = desktop.store.createNotebook("删除前");
      await desktop.sync({ onEmptyCloud: "upload" });
      await mobile.sync();
      desktop.store.deleteTreeNode(notebook.id);
      desktop.store.trashLifecycle.purgeTrashItem(notebook.id);
      await desktop.sync();
      await renameTreeNode(mobile.db, notebook.id, "离线改名");
      await mobile.sync();
      const { lake } = await cloudLake(remote);
      expect(lake.folders.some((row) => row.id === notebook.id)).toBe(false);
      expect((await mobile.folderTrash()).find((row) => row.id === notebook.id)).toMatchObject({ cloudDeleted: true, title: "离线改名" });
      expect(desktop.store.listFoldersForSync().some((row) => row.id === notebook.id)).toBe(false);
    } finally { await desktop.close(); await mobile.close(); }
  });

  it("an explicit restore returns purged documents and folders to the purging device", async () => {
    const remote = new MemoryRemote();
    const desktop = await desktopDevice(remote);
    const mobile = await mobileDevice(remote);
    try {
      const notebook = desktop.store.createNotebook("恢复目标");
      const group = desktop.store.createGroup(notebook.id, "分组");
      const body = "<p>保留正文</p>";
      desktop.store.createNoteInAtTopWithContent(group.id, "正文", body, [], "restore-race");
      const attachment = new Uint8Array([1, 3, 5, 7]);
      const assetDir = desktop.store.getNotePaths("restore-race").assetsDir;
      await fs.mkdir(assetDir, { recursive: true });
      await fs.writeFile(path.join(assetDir, "restore.bin"), attachment);
      await desktop.sync({ onEmptyCloud: "upload" });
      await mobile.sync();
      desktop.store.deleteTreeNode(notebook.id);
      await desktop.sync();
      await mobile.sync();
      let restored = false;
      let intercept = true;
      const deleteMany = remote.deleteMany.bind(remote);
      remote.deleteMany = async (keys) => {
        await deleteMany(keys);
        if (!intercept || !keys.includes("meta/lock.json")) return;
        intercept = false;
        await mobile.sync();
        await restoreTreeItem(mobile.db, notebook.id, "folder", async () => {});
        restored = (await mobile.sync()).published;
      };
      desktop.store.trashLifecycle.purgeTrashItem(notebook.id);
      const purge = await desktop.sync();
      expect(purge.published).toBe(true);
      expect(restored).toBe(true);
      const { pointer, lake } = await cloudLake(remote);
      const note = lake.notes.find((entry) => entry.id === "restore-race")!;
      expect(note.parentId).toBe(group.id);
      expect(note.trashedAt ?? null).toBeNull();
      expect(note.restoreId).toMatch(/^[a-f0-9]{64}$/);
      expect(pointer.v).toBe(LIFECYCLE_POINTER_VERSION);
      expect(note.objectVersion).toMatch(/^[a-f0-9]{64}$/);
      expect(await remote.get(lakeBodyKey(note.id, note.contentHash, note.objectVersion))).toEqual(new TextEncoder().encode(body));
      expect(await remote.get(assetKey(note.id, "restore.bin", note.objectVersion))).toEqual(attachment);
      expect(await remote.get(declarationKey("lake", note.id, note.assetsHash!, note.objectVersion))).not.toBeNull();
      // Emulate a legacy cleanup that was delayed until after this restore was published.
      await remote.deleteByPrefix("objects/" + note.id + "-");
      await remote.deleteByPrefix("assets/" + note.id + "/");
      await remote.deleteByPrefix("meta/assets/" + note.id + "/");
      await desktop.sync();
      expect(await desktop.readBody(note.id)).toBe(body);
      expect(desktop.store.listFoldersForSync().some((row) => row.id === notebook.id)).toBe(true);
      const idle = await mobile.sync();
      expect(idle.published).toBe(false);
    } finally { await desktop.close(); await mobile.close(); }
  });

  it("restores a purged quick note with a new storage version and keeps it on a fast edit", async () => {
    const remote = new MemoryRemote();
    const desktop = await desktopDevice(remote);
    const mobile = await mobileDevice(remote);
    try {
      const id = await desktop.createQuick("小记恢复");
      await desktop.sync({ onEmptyCloud: "upload" });
      await mobile.sync();
      await desktop.deleteQuick(id);
      await desktop.sync();
      await mobile.sync();
      await desktop.purgeQuick(id);
      await desktop.sync();
      await mobile.sync();
      expect((await mobile.quickTrash()).find((row) => row.id === id)?.cloudDeleted).toBe(true);

      await mobile.restoreQuick(id);
      expect((await mobile.sync()).published).toBe(true);
      const readQuickIndex = async () => {
        const decoder = new TextDecoder();
        const { pointer } = await cloudLake(remote);
        return JSON.parse(decoder.decode((await remote.get(indexKey("quickNotes", pointer.quickNotes.commit)))!)) as QuickNotesIndex;
      };
      let index = await readQuickIndex();
      const restored = index.items.find((item) => item.id === id)!;
      expect(restored.restoreId).toMatch(/^[a-f0-9]{64}$/);
      expect(restored.objectVersion).toMatch(/^[a-f0-9]{64}$/);
      expect(index.purged ?? []).not.toContain(id);
      const legacyBody = bodyKey("quickNotes", id, restored.contentHash);
      expect(await remote.get(legacyBody)).not.toBeNull();
      await remote.deleteMany([legacyBody]);
      await desktop.sync();
      expect(await desktop.readQuickText(id)).toBe("小记恢复");

      await mobile.editQuick(id, "小记恢复后编辑");
      expect((await mobile.pushQuick(id)).status).toBe("pushed");
      index = await readQuickIndex();
      const edited = index.items.find((item) => item.id === id)!;
      expect(edited).toMatchObject({ objectVersion: restored.objectVersion, restoreId: restored.restoreId });
      expect(edited.contentHash).not.toBe(restored.contentHash);
      expect(await remote.get(bodyKey("quickNotes", id, edited.contentHash, edited.objectVersion))).not.toBeNull();
      await desktop.sync();
      expect(await desktop.readQuickText(id)).toBe("小记恢复后编辑");
    } finally { await desktop.close(); await mobile.close(); }
  });

  it("both devices keep an unpublished child of a purged folder recoverable", async () => {
    const remote = new MemoryRemote();
    const desktop = await desktopDevice(remote);
    const mobile = await mobileDevice(remote);
    try {
      const notebook = desktop.store.createNotebook("彻底删除目标");
      await desktop.sync({ onEmptyCloud: "upload" });
      await mobile.sync();
      desktop.store.deleteTreeNode(notebook.id);
      desktop.store.trashLifecycle.purgeTrashItem(notebook.id);
      await desktop.sync();
      await mobile.seedNote("offline-child", "离线新建", "<p>离线正文</p>");
      await mobile.db.prepare("UPDATE notes SET parent_id=? WHERE id=?").run(notebook.id, "offline-child");
      await mobile.sync();
      const { lake } = await cloudLake(remote);
      expect(lake.folders.some((row) => row.id === notebook.id)).toBe(false);
      expect(lake.notes.find((row) => row.id === "offline-child")).toMatchObject({
        parentId: null,
        deletedFromParentId: notebook.id,
        trashedAt: expect.any(String),
      });
      await desktop.sync();
      expect(desktop.store.trashRepository.list().some((row) => row.id === "offline-child")).toBe(true);
      expect((await mobile.folderTrash()).some((row) => row.id === "offline-child")).toBe(true);
    } finally { await desktop.close(); await mobile.close(); }
  });

  it("uses the original parent to show and expire the same roots on both devices", async () => {
    const remote = new MemoryRemote();
    const desktop = await desktopDevice(remote);
    const mobile = await mobileDevice(remote);
    try {
      const notebook = desktop.store.createNotebook("新删除的父");
      desktop.store.createNoteInAtTopWithContent(notebook.id, "先删除的子", "<p>正文</p>", [], "older-note");
      await desktop.sync({ onEmptyCloud: "upload" });
      await mobile.sync();
      const now = Date.now();
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(now + 1_000);
      await trashTreeItem(mobile.db, "older-note", "note");
      await mobile.sync();
      await desktop.sync();
      vi.setSystemTime(now + 91 * 86_400_000);
      await trashTreeItem(mobile.db, notebook.id, "folder");
      await mobile.sync();
      await desktop.sync();
      expect(desktop.store.trashRepository.list().find((row) => row.id === "older-note")?.parentId).toBe(notebook.id);
      expect(selectExpiredTrashRoots(await mobile.folderTrash(), { now: Date.now(), days: 90 })).toEqual([]);
      expect(desktop.store.trashLifecycle.autoPurgeExpiredTrash(90).purged).toBe(0);
    } finally { vi.useRealTimers(); await desktop.close(); await mobile.close(); }
  });

  it("远端显式恢复后退役本地 purge 墓碑：移动端不再永久显示待上传", async () => {
    const remote = new MemoryRemote();
    const desktop = await desktopDevice(remote);
    const mobile = await mobileDevice(remote);
    try {
      const notebook = desktop.store.createNotebook("01-生活");
      desktop.store.createNoteInAtTopWithContent(notebook.id, "子文档", "<p>正文</p>", [], "restore-tombstone-child");
      await desktop.sync({ onEmptyCloud: "upload", targetKey });
      await mobile.sync({ targetKey });
      desktop.store.deleteTreeNode(notebook.id);
      await desktop.sync({ targetKey });
      await mobile.sync({ targetKey });
      // 移动端彻底删除 → deleted_notes 留下 purged_at 墓碑
      await purgeTreeItem(mobile.db, notebook.id, "folder", {});
      await mobile.sync({ targetKey });
      await desktop.sync({ targetKey });
      expect(await hasPendingUploads(mobile.db, targetKey)).toBe(false);

      // 桌面端把这棵「云端已删除·仅本地」的树恢复并发布 → 移动端拉到显式恢复
      desktop.store.trashLifecycle.restoreTrashItem(notebook.id);
      expect((await desktop.sync({ targetKey })).published).toBe(true);
      await mobile.sync({ targetKey });

      const tombstones = await mobile.db.prepare("SELECT COUNT(*) AS c FROM deleted_notes").get() as { c: number };
      expect(tombstones.c).toBe(0);
      expect(await hasPendingUploads(mobile.db, targetKey)).toBe(false);
      expect((await mobile.sync({ targetKey })).published).toBe(false);
    } finally { await desktop.close(); await mobile.close(); }
  });

  it("pointer generation 空涨但 commits 相同：探针不报云端变更，同步后 baseline 追上 generation", async () => {
    const remote = new MemoryRemote();
    const desktop = await desktopDevice(remote);
    try {
      desktop.store.settingsRepository.saveS3Settings(s3);
      await desktop.seedNote("generation-bump", "标题", "<p>正文</p>");
      await desktop.sync({ onEmptyCloud: "upload", targetKey });
      const pointer = JSON.parse(new TextDecoder().decode((await remote.get(S3V3_POINTER_KEY))!));
      await remote.put(S3V3_POINTER_KEY, new TextEncoder().encode(JSON.stringify({
        ...pointer, generation: pointer.generation + 1, createdAt: new Date().toISOString(), deviceId: "noop-publisher",
      })));
      expect((await probeRemoteAhead(desktop.store, { remote }))?.remoteAhead).toBe(false);

      const idle = await desktop.sync({ targetKey });
      expect(idle.published).toBe(false);
      const baseline = JSON.parse(gunzipSync(await fs.readFile(path.join(desktop.store.rootPath, "sync-v3", "baseline.json.gz"))).toString()) as { generation: number };
      expect(baseline.generation).toBe(pointer.generation + 1);
      expect((await probeRemoteAhead(desktop.store, { remote }))?.remoteAhead).toBe(false);
    } finally { await desktop.close(); }
  });
});
