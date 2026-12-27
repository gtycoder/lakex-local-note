import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { assetKey, declarationKey, entryAssetKey, indexHashOf, indexKey, lakeBodyKey, parseQuickNotesIndexBytes, serializeQuickNotesIndex } from "../../src/core/s3v3/protocol/index.js";
import { LOCK_KEY } from "../../src/core/s3v3/protocol/publishLock.js";
import { sha256Hex } from "../../src/core/syncUtils.js";
import { S3v3SyncEngine } from "./syncEngine.js";
import { FileDeviceStore, type DeviceState } from "./fileDeviceStore.js";
import type { RemoteObjectInfo, S3v3Remote } from "./ports.js";

const DAY = 86_400_000;
const enc = (s: string) => new TextEncoder().encode(s);

/** 带可控 lastModified 的假 S3（deepCleanup 需要「对象年龄」才能判窗口）。 */
class MtimeRemote implements S3v3Remote {
  objects = new Map<string, { bytes: Uint8Array; gzip: boolean; mtime?: number }>();
  async get(key: string): Promise<Uint8Array | null> {
    const o = this.objects.get(key);
    if (!o) return null;
    return o.gzip ? new Uint8Array(gunzipSync(Buffer.from(o.bytes))) : o.bytes;
  }
  async put(key: string, bytes: Uint8Array, opts?: { gzip?: boolean }): Promise<void> {
    this.objects.set(key, { bytes: opts?.gzip ? new Uint8Array(gzipSync(Buffer.from(bytes))) : new Uint8Array(bytes), gzip: !!opts?.gzip, mtime: Date.now() });
  }
  async list(prefix: string): Promise<RemoteObjectInfo[]> {
    return [...this.objects.entries()]
      .filter(([k]) => k.startsWith(prefix))
      .map(([key, o]) => ({ key, size: o.bytes.length, ...(o.mtime !== undefined ? { lastModified: o.mtime } : {}) }))
      .sort((a, b) => (a.key < b.key ? -1 : 1));
  }
  async deleteMany(keys: string[]): Promise<void> { for (const k of keys) this.objects.delete(k); }
  async deleteByPrefix(prefix: string): Promise<number> {
    const keys = [...this.objects.keys()].filter((k) => k.startsWith(prefix));
    for (const k of keys) this.objects.delete(k);
    return keys.length;
  }
  /** 直接种一个对象（可指定年龄；mtime undefined = provider 不返回 lastModified）。 */
  add(key: string, text: string, mtime?: number): void { this.objects.set(key, { bytes: enc(text), gzip: false, ...(mtime !== undefined ? { mtime } : {}) }); }
}

const tmp = async (name: string) => fs.mkdtemp(path.join(os.tmpdir(), "s3v3-gc-" + name + "-"));
async function device(name: string) { const root = await tmp(name); const store = new FileDeviceStore(root); await store.init(); return store; }
const emptyState = (): DeviceState => ({ lake: { v: 3, space: "lake", notes: [], folders: [] }, quickNotes: { v: 3, space: "quickNotes", items: [], tags: [] }, folders: [], intents: [], pending: [], remotePurged: [], restorePending: [] });
async function addDoc(store: FileDeviceStore, id: string, body: string, assets: Record<string, string> = {}) {
  const state = (await store.loadState()) ?? emptyState();
  const bytes = enc(body);
  await store.writeBody(id, bytes);
  for (const [fn, content] of Object.entries(assets)) await store.writeAsset(id, fn, enc(content));
  state.lake.notes = [...state.lake.notes.filter((n) => n.id !== id), { id, title: id, parentId: null, sortOrder: 0, updatedAt: new Date().toISOString(), contentHash: sha256Hex(bytes) }];
  await store.saveState(state);
  return sha256Hex(bytes);
}
const engine = (remote: MtimeRemote, store: FileDeviceStore, id: string) => new S3v3SyncEngine({ remote, device: store, deviceId: id });

describe("v3 深度清理保护（parity F3/F4）", () => {
  it("历史引用/上一版索引/窗口内对象都保留；窗口外未引用才删；dryRun 不动对象", async () => {
    const remote = new MtimeRemote();
    const a = await device("a");
    await addDoc(a, "n1", "x", { "a.png": "PNG-A" });
    await engine(remote, a, "A").sync({ onEmptyCloud: "upload" });

    const now = Date.now();
    const old = now - 10 * DAY;
    const recent = now - 1 * DAY;
    remote.add("assets/orphan-old/o.png", "old", old);
    remote.add("assets/orphan-recent/r.png", "recent", recent);
    remote.add("assets/n1/history-only.png", "hist", old); // 只被本机历史引用
    remote.add("meta/index/" + "c".repeat(64) + ".json", "{}", old);       // 更早的未引用索引
    remote.add("meta/index/" + "d".repeat(64) + ".json", "{}", recent);    // 最近未引用索引（上一版保护）
    remote.add("objects/no-age-" + "e".repeat(64) + ".lake", "noage");     // provider 不返回 lastModified

    const extraKeep = new Set(["assets/n1/history-only.png"]);
    const dry = await engine(remote, a, "A").deepCleanup({ dryRun: true, extraKeep });
    expect(dry.dryRun).toBe(true);
    expect(dry.deleted).toContain("assets/orphan-old/o.png");
    expect(dry.deleted).not.toContain("assets/orphan-recent/r.png");
    expect(dry.deleted).not.toContain("assets/n1/history-only.png");
    expect(dry.deleted).not.toContain("meta/index/" + "d".repeat(64) + ".json");
    expect(dry.deleted).toContain("meta/index/" + "c".repeat(64) + ".json");
    expect(dry.ageUnknown).toBe(1);
    expect(dry.skippedRecent).toBeGreaterThanOrEqual(1);
    expect(dry.previousIndexes).toContain("meta/index/" + "d".repeat(64) + ".json");
    // dryRun 不删
    expect(remote.objects.has("assets/orphan-old/o.png")).toBe(true);

    const real = await engine(remote, a, "A").deepCleanup({ extraKeep });
    expect(real.deleted.sort()).toEqual(dry.deleted.sort());
    expect(remote.objects.has("assets/orphan-old/o.png")).toBe(false);
    expect(remote.objects.has("assets/orphan-recent/r.png")).toBe(true);
    expect(remote.objects.has("assets/n1/history-only.png")).toBe(true);
    expect(remote.objects.has("meta/index/" + "d".repeat(64) + ".json")).toBe(true);
    expect(remote.objects.has("objects/no-age-" + "e".repeat(64) + ".lake")).toBe(true);
  });

  it("retentionDays=0（手动显式清理）：锁 TTL 外未引用删；锁 TTL 内新鲜对象保留（P3-11）；显式 keep 仍保留", async () => {
    const remote = new MtimeRemote();
    const a = await device("b");
    await addDoc(a, "n1", "x", { "a.png": "PNG-A" });
    await engine(remote, a, "A").sync({ onEmptyCloud: "upload" });
    const past = Date.now() - 5 * 60_000; // 锁 TTL（2min）之外
    remote.add("assets/orphan-recent/r.png", "recent", past);
    remote.add("assets/n1/history-only.png", "hist", past);
    // 261124 P3-11：他端「已上传未切 pointer」的窗口对象（age < 锁 TTL）必须保留 ——
    // keep 集先于列举计算，这类对象不在 keep；旧实现 retentionDays=0 = 立即全删会删掉它。
    remote.add("assets/orphan-fresh/f.png", "fresh", Date.now() - 1000);
    const result = await engine(remote, a, "A").deepCleanup({ retentionDays: 0, extraKeep: ["assets/n1/history-only.png"] });
    expect(result.deleted).toContain("assets/orphan-recent/r.png");
    expect(result.deleted).not.toContain("assets/n1/history-only.png");
    expect(result.deleted).not.toContain("assets/orphan-fresh/f.png");
    expect(remote.objects.has("assets/orphan-recent/r.png")).toBe(false);
    expect(remote.objects.has("assets/n1/history-only.png")).toBe(true);
    expect(remote.objects.has("assets/orphan-fresh/f.png")).toBe(true);
  });
  it("halts object reclamation when a newer pointer appears during the scan", async () => {
    const remote = new MtimeRemote();
    const a = await device("moving-pointer");
    const sync = engine(remote, a, "A");
    await addDoc(a, "live", "body");
    await sync.sync({ onEmptyCloud: "upload" });
    const key = "objects/old-" + "b".repeat(64) + ".lake";
    remote.add(key, "old", Date.now() - 10 * DAY);
    const list = remote.list.bind(remote);
    remote.list = async (prefix) => {
      const rows = await list(prefix);
      if (prefix === "objects/") {
        const pointer = JSON.parse(new TextDecoder().decode((await remote.get("meta/pointer.json"))!));
        await remote.put("meta/pointer.json", enc(JSON.stringify({ ...pointer, generation: pointer.generation + 1 })));
      }
      return rows;
    };
    await expect(sync.deepCleanup()).rejects.toThrow("云端索引已更新");
    expect(await remote.get(key)).toEqual(enc("old"));
  });

  it("reclaims a retired restoration version while preserving every object of its replacement", async () => {
    const remote = new MtimeRemote();
    const owner = await device("version-owner"), copy = await device("version-copy");
    const a = engine(remote, owner, "A"), b = engine(remote, copy, "B");
    const id = "repeated-restore";
    await addDoc(owner, id, "same body", { "note.png": "same image" });
    await a.sync({ onEmptyCloud: "upload" });
    await b.sync();
    const purgeOnA = async () => {
      const state = (await owner.loadState())!;
      const baseline = (await owner.loadBaseline())!;
      state.lake.notes = state.lake.notes.filter((entry) => entry.id !== id);
      state.intents = [{ noteId: id, targetEpoch: baseline.epoch, targetGeneration: baseline.generation }];
      await owner.saveState(state);
      await owner.deleteBody(id);
      await a.sync();
    };
    const replayRestoreOnB = async () => {
      const state = (await copy.loadState())!;
      const entry = state.lake.notes.find((row) => row.id === id)!;
      expect(entry.trashedAt).toBeTruthy();
      delete entry.trashedAt;
      state.restorePending = [id];
      // Model replay after a crash before settling the same local operation.
      entry.restoreId = sha256Hex(enc("same restore operation"));
      await copy.saveState(state);
      await b.sync();
      return (await copy.loadBaseline())!.lake.notes.find((row) => row.id === id)!;
    };
    await purgeOnA();
    await b.sync();
    const retired = await replayRestoreOnB();
    await a.sync();
    await purgeOnA();
    await b.sync();
    const live = await replayRestoreOnB();
    expect(live.restoreId).toBe(retired.restoreId);
    expect(live.objectVersion).not.toBe(retired.objectVersion);
    const keysOf = (entry: typeof live) => [
      lakeBodyKey(id, entry.contentHash, entry.objectVersion),
      assetKey(id, "note.png", entry.objectVersion),
      declarationKey("lake", id, entry.assetsHash!, entry.objectVersion),
    ];
    const cleanup = await a.deepCleanup({ retentionDays: 0, now: () => new Date(Date.now() + 180_000) });
    expect(cleanup.deleted).toEqual(expect.arrayContaining(keysOf(retired)));
    for (const key of keysOf(live)) expect(await remote.get(key)).not.toBeNull();
    const fresh = await device("version-fresh");
    await engine(remote, fresh, "C").sync();
    expect(await fresh.readBody(id)).toEqual(enc("same body"));
    expect(await fresh.readAsset(id, "note.png")).toEqual(enc("same image"));
  });

  it("replans automatic cloud expiry when another device restores during publication", async () => {
    const remote = new MtimeRemote(), owner = await device("expiry-owner"), copy = await device("expiry-copy");
    const a = engine(remote, owner, "A"), b = engine(remote, copy, "B");
    await addDoc(owner, "expiry-race", "recoverable");
    await a.sync({
      onEmptyCloud: "upload",
      trashRetentionProposal: { expectedRevision: null, policy: { days: 90, revision: "a".repeat(64) } },
    });
    await b.sync();

    const deleting = (await owner.loadState())!;
    const old = new Date(Date.now() - DAY * 150).toISOString();
    deleting.lake.notes[0].trashedAt = old;
    await owner.saveState(deleting);
    await a.sync();
    await b.sync();
    expect((await owner.loadBaseline())?.lake.notes[0].trashedAt).toBe(old);

    const get = remote.get.bind(remote);
    let restored = false;
    remote.get = async (key) => {
      if (!restored && key === LOCK_KEY) {
        restored = true;
        const writing = (await copy.loadState())!;
        const note = writing.lake.notes[0];
        delete note.trashedAt;
        note.restoreId = "c".repeat(64);
        writing.restorePending = [note.id];
        await copy.saveState(writing);
        expect((await b.sync()).published).toBe(true);
      }
      return get(key);
    };
    await a.sync({ expireMirroredTrash: true });
    expect(restored).toBe(true);
    const final = (await owner.loadBaseline())!.lake.notes.find((item) => item.id === "expiry-race");
    expect(final?.trashedAt ?? null).toBeNull();
    expect(final?.restoreId).toBe("c".repeat(64));
    expect(await owner.readBody("expiry-race")).toEqual(enc("recoverable"));
  });

  it("261224：quick note history extraKeep protects plain and objectVersion quick asset namespaces", async () => {
    const remote = new MtimeRemote();
    const a = await device("qhist");
    await addDoc(a, "seed", "seed");
    await engine(remote, a, "A").sync({ onEmptyCloud: "upload" });
    const pointer = JSON.parse(new TextDecoder().decode((await remote.get("meta/pointer.json"))!)) as
      { quickNotes: { commit: string } } & Record<string, unknown>;
    const parsed = parseQuickNotesIndexBytes((await remote.get(indexKey("quickNotes", pointer.quickNotes.commit)))!);
    const id = "qhist";
    const objectVersion = sha256Hex(enc("quick-history-version"));
    const index = {
      ...parsed.index,
      items: [...parsed.index.items, { id, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), contentHash: sha256Hex(enc("quick body")), objectVersion }],
    };
    const serialized = serializeQuickNotesIndex(index);
    const commit = indexHashOf(serialized);
    await remote.put(indexKey("quickNotes", commit), enc(serialized));
    pointer.quickNotes.commit = commit;
    await remote.put("meta/pointer.json", enc(JSON.stringify(pointer)));
    const old = Date.now() - 10 * DAY;
    const plainKey = `quick-notes/assets/${id}/history-only.png`;
    const versionedKey = entryAssetKey("quickNotes", id, "history-only.png", objectVersion);
    remote.add(plainKey, "hist", old);
    remote.add(versionedKey, "hist", old);
    const result = await engine(remote, a, "A").deepCleanup({
      retentionDays: 0, extraKeep: new Set([plainKey]), now: () => new Date(Date.now() + 180_000),
    });
    expect(result.deleted).not.toContain(plainKey);
    expect(result.deleted).not.toContain(versionedKey);
    expect(remote.objects.has(plainKey)).toBe(true);
    expect(remote.objects.has(versionedKey)).toBe(true);
  });

  it("取消：已取消 signal 在读取前拒绝；批次边界中止后已删对象幂等，重跑只删剩余", async () => {
    const remote = new MtimeRemote();
    const a = await device("cancel-boundary");
    await addDoc(a, "live", "body");
    await engine(remote, a, "A").sync({ onEmptyCloud: "upload" });
    const old = Date.now() - 10 * DAY;
    const keys = Array.from({ length: 1005 }, (_, index) => "assets/orphan-" + String(index).padStart(4, "0") + "/f.png");
    for (const key of keys) remote.add(key, "old", old);

    const pre = new AbortController();
    pre.abort();
    const get = remote.get.bind(remote);
    let gets = 0;
    remote.get = async (key) => { gets += 1; return get(key); };
    await expect(engine(remote, a, "A").deepCleanup({ signal: pre.signal, retentionDays: 0 })).rejects.toMatchObject({ name: "AbortError" });
    expect(gets).toBe(0); // 取消后不发起读 pointer/索引请求
    expect(keys.every((key) => remote.objects.has(key))).toBe(true);
    remote.get = get;

    const controller = new AbortController();
    const deleteMany = remote.deleteMany.bind(remote);
    let deleteCalls = 0;
    const batches: string[][] = [];
    remote.deleteMany = async (batch) => {
      deleteCalls += 1;
      batches.push([...batch]);
      await deleteMany(batch);
      if (deleteCalls === 1) controller.abort(); // 第一批完成后、下一批边界前取消
    };
    const progress: Array<{ phase: string; done: number; total: number }> = [];
    const now = () => new Date(Date.now() + 180_000);
    await expect(engine(remote, a, "A").deepCleanup({
      signal: controller.signal, retentionDays: 0, now, onProgress: (p) => progress.push(p),
    })).rejects.toMatchObject({ name: "AbortError" });
    expect(deleteCalls).toBe(1);
    expect(batches[0]).toHaveLength(1000);
    const remaining = keys.filter((key) => remote.objects.has(key));
    expect(remaining).toHaveLength(5);
    expect(progress.some((p) => p.phase === "delete" && p.done === 1000 && p.total === 1005)).toBe(true);
    expect(progress.some((p) => p.phase === "declarations" || p.phase === "list")).toBe(true);

    remote.deleteMany = deleteMany;
    const retry = await engine(remote, a, "A").deepCleanup({ retentionDays: 0, now });
    expect(retry.deleted.sort()).toEqual(remaining.sort());
    expect(keys.every((key) => !remote.objects.has(key))).toBe(true);
  });

});
