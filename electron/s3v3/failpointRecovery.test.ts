/**
 * 确定性故障注入（failpoint）测试 —— 同步失败后的重试续跑 / 基线不回退 / 数据不丢 / 下一轮收敛。
 *
 * 注入只在测试包装器（Failpoints + FailpointRemote + 对夹具实例打补丁）里存在，
 * 不往生产代码加环境开关；故障一次性、显式武装、可断言确实命中。
 * 夹具：FileDeviceStore（文件型设备）+ MemoryRemote（内存对象存储）；桌面适配器场景用 Store + DesktopStoreDevice。
 */
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
import { afterEach, describe, expect, it } from "vitest";
import { S3v3SyncEngine } from "../../src/core/s3v3Engine.js";
import { sha256Hex } from "../../src/core/syncUtils.js";
import { bodyKey, indexKey, lakeBodyKey, S3V3_POINTER_KEY } from "../../src/core/s3v3/protocol/s3v3Keys.js";
import { parseLakeIndexBytes, type LakeIndex, type LakeNoteEntry } from "../../src/core/s3v3/protocol/s3v3Index.js";
import type { S3v3Pointer } from "../../src/core/s3v3/protocol/s3v3Types.js";
import type { RemoteObjectInfo, S3v3Remote } from "./ports.js";
import { FileDeviceStore, type DeviceState } from "./fileDeviceStore.js";
import type { DeviceBaseline } from "./deviceStore.js";
import { Store } from "../store.js";
import { DesktopStoreDevice } from "./desktopStoreAdapter.js";

type FailOp = "get" | "put" | "list" | "deleteMany" | "deleteByPrefix";

/** 一次性故障计划：按 key 过滤，命中即扣减次数；没有时钟/随机数。 */
class Failpoints {
  private armed: Array<{ op: FailOp; match: (key: string) => boolean; remaining: number; message: string }> = [];
  readonly fired: Array<{ op: FailOp; key: string }> = [];

  failNext(op: FailOp, match: (key: string) => boolean, message: string, times = 1): void {
    this.armed.push({ op, match, remaining: times, message });
  }

  consume(op: FailOp, key: string): string | null {
    const armed = this.armed.find((item) => item.op === op && item.remaining > 0 && item.match(key));
    if (!armed) return null;
    armed.remaining -= 1;
    this.fired.push({ op, key });
    return armed.message;
  }

  pending(): number {
    return this.armed.reduce((sum, item) => sum + Math.max(0, item.remaining), 0);
  }
}

class MemoryRemote implements S3v3Remote {
  objects = new Map<string, { bytes: Uint8Array; gzip: boolean }>();
  async get(key: string): Promise<Uint8Array | null> {
    const object = this.objects.get(key);
    if (!object) return null;
    return object.gzip ? new Uint8Array(gunzipSync(Buffer.from(object.bytes))) : object.bytes;
  }
  async put(key: string, bytes: Uint8Array, opts?: { gzip?: boolean }): Promise<void> {
    this.objects.set(key, opts?.gzip
      ? { bytes: new Uint8Array(gzipSync(Buffer.from(bytes), { level: 9 })), gzip: true }
      : { bytes: new Uint8Array(bytes), gzip: false });
  }
  async list(prefix: string): Promise<RemoteObjectInfo[]> {
    // lastModified=0：夹具对象视为「远古对象」，深度清理窗口不会误保护（与既有测试夹具同口径）。
    return [...this.objects.entries()]
      .filter(([key]) => key.startsWith(prefix))
      .map(([key, object]) => ({ key, size: object.bytes.length, lastModified: 0 }))
      .sort((a, b) => (a.key < b.key ? -1 : 1));
  }
  async deleteMany(keys: string[]): Promise<void> { for (const key of keys) this.objects.delete(key); }
  async deleteByPrefix(prefix: string): Promise<number> {
    const keys = [...this.objects.keys()].filter((key) => key.startsWith(prefix));
    for (const key of keys) this.objects.delete(key);
    return keys.length;
  }
}

class FailpointRemote implements S3v3Remote {
  constructor(private readonly inner: MemoryRemote, private readonly failpoints: Failpoints) {}
  async get(key: string): Promise<Uint8Array | null> {
    const message = this.failpoints.consume("get", key);
    if (message) throw new Error(message + ": " + key);
    return await this.inner.get(key);
  }
  async put(key: string, bytes: Uint8Array, opts?: { gzip?: boolean }): Promise<void> {
    const message = this.failpoints.consume("put", key);
    if (message) throw new Error(message + ": " + key);
    return await this.inner.put(key, bytes, opts);
  }
  async list(prefix: string): Promise<RemoteObjectInfo[]> {
    const message = this.failpoints.consume("list", prefix);
    if (message) throw new Error(message + ": " + prefix);
    return await this.inner.list(prefix);
  }
  async deleteMany(keys: string[]): Promise<void> {
    const message = this.failpoints.consume("deleteMany", keys.join(","));
    if (message) throw new Error(message);
    return await this.inner.deleteMany(keys);
  }
  async deleteByPrefix(prefix: string): Promise<number> {
    const message = this.failpoints.consume("deleteByPrefix", prefix);
    if (message) throw new Error(message + ": " + prefix);
    return await this.inner.deleteByPrefix(prefix);
  }
}

const enc = (text: string) => new TextEncoder().encode(text);
const dec = (bytes: Uint8Array) => new TextDecoder().decode(bytes);
const H = (text: string) => sha256Hex(enc(text));
const T1 = "2026-01-01T00:00:00.000Z";
const T2 = "2026-01-02T00:00:00.000Z";

const roots: string[] = [];
afterEach(async () => {
  for (const root of roots.splice(0)) {
    try { await fs.rm(root, { recursive: true, force: true }); } catch { /* 已关闭/已清理 */ }
  }
});

const emptyState = (): DeviceState => ({
  lake: { v: 3, space: "lake", notes: [], folders: [] },
  quickNotes: { v: 3, space: "quickNotes", items: [], tags: [] },
  folders: [], intents: [], pending: [], remotePurged: [], restorePending: [],
});

async function fileDevice(label: string): Promise<{ root: string; store: FileDeviceStore }> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "s3v3-failpoint-" + label + "-"));
  roots.push(root);
  const store = new FileDeviceStore(root);
  await store.init();
  return { root, store };
}

async function desktopDevice(label: string): Promise<{ root: string; store: Store; adapter: DesktopStoreDevice }> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "s3v3-failpoint-desktop-" + label + "-"));
  roots.push(root);
  const store = new Store(root);
  store.bootstrap();
  const adapter = new DesktopStoreDevice(store, root);
  await adapter.init();
  return { root, store, adapter };
}

async function seedFileDoc(store: FileDeviceStore, id: string, body: string, updatedAt: string): Promise<void> {
  const state = (await store.loadState()) ?? emptyState();
  const bytes = enc(body);
  await store.writeBody(id, bytes);
  const entry: LakeNoteEntry = { id, title: id, parentId: null, sortOrder: 0, updatedAt, contentHash: sha256Hex(bytes) };
  state.lake.notes = [...state.lake.notes.filter((note) => note.id !== id), entry];
  state.lake.folders = [];
  state.folders = [];
  await store.saveState(state);
}

async function seedFileQuick(store: FileDeviceStore, id: string, body: string, updatedAt: string): Promise<void> {
  const state = (await store.loadState()) ?? emptyState();
  const bytes = enc(body);
  await store.writeQuickBody(id, bytes);
  state.quickNotes.items = [...state.quickNotes.items.filter((item) => item.id !== id), { id, createdAt: T1, updatedAt, contentHash: sha256Hex(bytes) }];
  await store.saveState(state);
}

function engineFor(remote: S3v3Remote, device: ConstructorParameters<typeof S3v3SyncEngine>[0]["device"], deviceId: string): S3v3SyncEngine {
  return new S3v3SyncEngine({ remote, device, deviceId, lockWaitMs: 300, publishLockWaitMs: 300 });
}

async function pointerOf(remote: S3v3Remote): Promise<S3v3Pointer> {
  const bytes = await remote.get(S3V3_POINTER_KEY);
  if (!bytes) throw new Error("test: remote pointer missing");
  return JSON.parse(dec(bytes)) as S3v3Pointer;
}

async function remoteLakeOf(remote: S3v3Remote): Promise<LakeIndex> {
  const pointer = await pointerOf(remote);
  const bytes = await remote.get(indexKey("lake", pointer.lake.commit));
  if (!bytes) throw new Error("test: remote lake index missing");
  return parseLakeIndexBytes(bytes).index;
}

async function baselineOf(store: FileDeviceStore | DesktopStoreDevice): Promise<DeviceBaseline> {
  const baseline = await store.loadBaseline();
  if (!baseline) throw new Error("test: device baseline missing");
  return baseline;
}

function noteIn(notes: readonly LakeNoteEntry[] | undefined, id: string): LakeNoteEntry {
  const entry = (notes ?? []).find((note) => note.id === id);
  if (!entry) throw new Error("test: note missing: " + id);
  return entry;
}

describe("确定性 failpoint：同步失败后重试续跑与收敛", () => {
  it("正文 PUT 失败：保留本地未发布编辑、索引回退旧版本、基线不动；重试成功并收敛到两端", async () => {
    const failpoints = new Failpoints();
    const remote = new FailpointRemote(new MemoryRemote(), failpoints);
    const a = await fileDevice("a-put");
    const b = await fileDevice("b-put");
    await seedFileDoc(a.store, "n1", "v1", T1);
    await seedFileDoc(a.store, "m", "m1", T1);
    await engineFor(remote, a.store, "A").sync({ onEmptyCloud: "upload" });
    await engineFor(remote, b.store, "B").sync();
    const gen1 = (await pointerOf(remote)).generation;
    expect(gen1).toBe(1);
    expect(dec((await b.store.readBody("n1"))!)).toBe("v1");

    // A 本地编辑 n1 → v2，但对象存储 PUT 被注入一次性失败。
    await seedFileDoc(a.store, "n1", "v2", T2);
    const v2 = H("v2");
    const v2Key = lakeBodyKey("n1", v2);
    failpoints.failNext("put", (key) => key === v2Key, "injected body put failure");
    const failed = await engineFor(remote, a.store, "A").sync();
    expect(failpoints.fired).toContainEqual({ op: "put", key: v2Key });
    expect(failpoints.pending()).toBe(0);
    expect(failed.published).toBe(false);
    expect(failed.generation).toBe(gen1);
    expect(failed.uploadedNotes).toBe(0);
    expect(failed.warningDetails.some((w) => w.kind === "remote_incomplete" && w.noteId === "n1")).toBe(true);

    // 失败后：本地正文仍是用户新版本；云端 pointer / 索引 / 基线都停在旧代（不回退，也不冒进引用未落盘对象）。
    expect(dec((await a.store.readBody("n1"))!)).toBe("v2");
    const pointerAfterFail = await pointerOf(remote);
    expect(pointerAfterFail.generation).toBe(gen1);
    expect(noteIn((await remoteLakeOf(remote)).notes, "n1").contentHash).toBe(H("v1"));
    const baseAfterFail = await baselineOf(a.store);
    expect(baseAfterFail.generation).toBe(gen1);
    expect(noteIn(baseAfterFail.lake.notes, "n1").contentHash).toBe(H("v1"));
    expect(baseAfterFail.lakeCommit).toBe(pointerAfterFail.lake.commit);

    // 清故障后重试：同一份本地内容 PUT 成功，发布新一代，基线前进且不回退。
    const retried = await engineFor(remote, a.store, "A").sync();
    expect(retried.published).toBe(true);
    expect(retried.generation).toBe(gen1 + 1);
    expect(retried.uploadedNotes).toBe(1);
    // 261227：引擎报告带结构化请求/重试计数（只含分类计数）。
    expect(retried.requests?.get ?? 0).toBeGreaterThan(0);
    expect(retried.requests?.put ?? 0).toBeGreaterThan(0);
    expect(retried.retries).toEqual({ publish: 0, lockBusy: 0, cloudRace: 0 });
    const pointerAfterRetry = await pointerOf(remote);
    expect(pointerAfterRetry.generation).toBe(gen1 + 1);
    expect(noteIn((await remoteLakeOf(remote)).notes, "n1").contentHash).toBe(v2);
    const baseAfterRetry = await baselineOf(a.store);
    expect(baseAfterRetry.generation).toBe(gen1 + 1);
    expect(baseAfterRetry.lakeCommit).toBe(pointerAfterRetry.lake.commit);
    expect(noteIn(baseAfterRetry.lake.notes, "n1").contentHash).toBe(v2);
    expect(noteIn(baseAfterRetry.lake.notes, "m").contentHash).toBe(H("m1"));
    expect(baseAfterRetry.generation).toBeGreaterThanOrEqual(baseAfterFail.generation);

    // 对端下一轮收敛到同一版本，且不再产生新的发布。
    const bSync = await engineFor(remote, b.store, "B").sync();
    expect(dec((await b.store.readBody("n1"))!)).toBe("v2");
    expect(noteIn((await baselineOf(b.store)).lake.notes, "n1").contentHash).toBe(v2);
    expect(noteIn((await b.store.loadState())!.lake.notes, "n1").contentHash).toBe(v2);
    expect(bSync.generation).toBe(pointerAfterRetry.generation);
    expect((await pointerOf(remote)).generation).toBe(pointerAfterRetry.generation);
  });

  it("本地正文文件读取失败（上传前）：不上传坏数据、基线不动；清故障后重试成功", async () => {
    const failpoints = new Failpoints();
    const remote = new FailpointRemote(new MemoryRemote(), failpoints);
    const a = await fileDevice("a-read");
    await seedFileDoc(a.store, "n1", "v1", T1);
    await engineFor(remote, a.store, "A").sync({ onEmptyCloud: "upload" });
    const gen1 = (await pointerOf(remote)).generation;
    await seedFileDoc(a.store, "n1", "v2", T2);

    const store = a.store;
    const originalReadBody = store.readBody.bind(store);
    let failOnce = true;
    store.readBody = async (id: string) => {
      if (failOnce && id === "n1") { failOnce = false; throw new Error("injected local body read failure"); }
      return await originalReadBody(id);
    };
    const failed = await engineFor(remote, a.store, "A").sync();
    expect(failOnce).toBe(false);
    expect(failed.published).toBe(false);
    expect(failed.warningDetails.some((w) => w.kind === "remote_incomplete" && w.noteId === "n1")).toBe(true);
    expect(dec((await originalReadBody("n1"))!)).toBe("v2");
    expect(noteIn((await remoteLakeOf(remote)).notes, "n1").contentHash).toBe(H("v1"));
    const baseAfterFail = await baselineOf(a.store);
    expect(baseAfterFail.generation).toBe(gen1);
    expect(noteIn(baseAfterFail.lake.notes, "n1").contentHash).toBe(H("v1"));

    const retried = await engineFor(remote, a.store, "A").sync();
    expect(retried.published).toBe(true);
    expect(retried.generation).toBe(gen1 + 1);
    expect(noteIn((await remoteLakeOf(remote)).notes, "n1").contentHash).toBe(H("v2"));
    const baseAfterRetry = await baselineOf(a.store);
    expect(baseAfterRetry.generation).toBe(gen1 + 1);
    expect(noteIn(baseAfterRetry.lake.notes, "n1").contentHash).toBe(H("v2"));
  });

  it("提交阶段写索引 / 写 pointer 各失败一次：本轮报错但不写坏基线；清故障后重试收敛", async () => {
    const failpoints = new Failpoints();
    const remote = new FailpointRemote(new MemoryRemote(), failpoints);
    const a = await fileDevice("a-commit");
    const b = await fileDevice("b-commit");
    await seedFileDoc(a.store, "n1", "v1", T1);
    await engineFor(remote, a.store, "A").sync({ onEmptyCloud: "upload" });
    await engineFor(remote, b.store, "B").sync();
    const gen1 = (await pointerOf(remote)).generation;
    const base1 = await baselineOf(a.store);
    await seedFileDoc(a.store, "n1", "v2", T2);
    const v2 = H("v2");

    // 1) 索引对象 PUT 失败（在发布锁之后、pointer 之前）。
    failpoints.failNext("put", (key) => key.startsWith("meta/index/"), "injected index put failure");
    await expect(engineFor(remote, a.store, "A").sync()).rejects.toThrow("injected index put failure");
    expect(failpoints.fired.some((item) => item.op === "put" && item.key.startsWith("meta/index/"))).toBe(true);
    expect((await pointerOf(remote)).generation).toBe(gen1);
    const baseAfterIndexFail = await baselineOf(a.store);
    expect(baseAfterIndexFail.generation).toBe(gen1);
    expect(baseAfterIndexFail.lakeCommit).toBe(base1.lakeCommit);
    expect(dec((await a.store.readBody("n1"))!)).toBe("v2");
    // 失败也必须释放发布锁（否则下一轮只能等 TTL）。
    expect(await remote.get("meta/lock.json")).toBeNull();

    // 2) pointer 写入失败（索引可能已写入孤儿对象，但 pointer 未动）。
    failpoints.failNext("put", (key) => key === S3V3_POINTER_KEY, "injected pointer put failure");
    await expect(engineFor(remote, a.store, "A").sync()).rejects.toThrow("injected pointer put failure");
    expect(failpoints.fired.some((item) => item.op === "put" && item.key === S3V3_POINTER_KEY)).toBe(true);
    const pointerAfterPointerFail = await pointerOf(remote);
    expect(pointerAfterPointerFail.generation).toBe(gen1);
    expect(pointerAfterPointerFail.lake.commit).toBe(base1.lakeCommit);
    const baseAfterPointerFail = await baselineOf(a.store);
    expect(baseAfterPointerFail.generation).toBe(gen1);
    expect(baseAfterPointerFail.lakeCommit).toBe(base1.lakeCommit);
    expect(dec((await a.store.readBody("n1"))!)).toBe("v2");
    expect(await remote.get("meta/lock.json")).toBeNull();

    // 3) 清故障后重试成功；基线推进且与 pointer 同代，对端收敛。
    const retried = await engineFor(remote, a.store, "A").sync();
    expect(retried.published).toBe(true);
    expect(retried.generation).toBe(gen1 + 1);
    const pointerAfterRetry = await pointerOf(remote);
    expect(pointerAfterRetry.generation).toBe(gen1 + 1);
    expect(noteIn((await remoteLakeOf(remote)).notes, "n1").contentHash).toBe(v2);
    const baseAfterRetry = await baselineOf(a.store);
    expect(baseAfterRetry.generation).toBe(pointerAfterRetry.generation);
    expect(baseAfterRetry.lakeCommit).toBe(pointerAfterRetry.lake.commit);
    expect(noteIn(baseAfterRetry.lake.notes, "n1").contentHash).toBe(v2);
    const bSync = await engineFor(remote, b.store, "B").sync();
    expect(bSync.generation).toBe(pointerAfterRetry.generation);
    expect(dec((await b.store.readBody("n1"))!)).toBe("v2");
    expect(noteIn((await baselineOf(b.store)).lake.notes, "n1").contentHash).toBe(v2);
  });

  it("pointer GET 失败（同步入口）：报错不推进任何状态；下一轮正常拉取并收敛", async () => {
    const failpoints = new Failpoints();
    const remote = new FailpointRemote(new MemoryRemote(), failpoints);
    const a = await fileDevice("a-getptr");
    const b = await fileDevice("b-getptr");
    await seedFileDoc(a.store, "n1", "v1", T1);
    await engineFor(remote, a.store, "A").sync({ onEmptyCloud: "upload" });
    await engineFor(remote, b.store, "B").sync();
    const gen1 = (await pointerOf(remote)).generation;
    const baseB1 = await baselineOf(b.store);

    await seedFileDoc(a.store, "n1", "v2", T2);
    await engineFor(remote, a.store, "A").sync();
    const gen2 = (await pointerOf(remote)).generation;
    expect(gen2).toBe(gen1 + 1);

    failpoints.failNext("get", (key) => key === S3V3_POINTER_KEY, "injected pointer get failure");
    await expect(engineFor(remote, b.store, "B").sync()).rejects.toThrow("injected pointer get failure");
    expect(failpoints.fired).toContainEqual({ op: "get", key: S3V3_POINTER_KEY });
    expect(dec((await b.store.readBody("n1"))!)).toBe("v1");
    expect(noteIn((await b.store.loadState())!.lake.notes, "n1").contentHash).toBe(H("v1"));
    const baseBAfterFail = await baselineOf(b.store);
    expect(baseBAfterFail.generation).toBe(gen1);
    expect(baseBAfterFail.lakeCommit).toBe(baseB1.lakeCommit);

    const retried = await engineFor(remote, b.store, "B").sync();
    expect(retried.generation).toBe(gen2);
    expect(dec((await b.store.readBody("n1"))!)).toBe("v2");
    const baseBAfter = await baselineOf(b.store);
    expect(baseBAfter.generation).toBe(gen2);
    expect(noteIn(baseBAfter.lake.notes, "n1").contentHash).toBe(H("v2"));
  });

  it("文件写入失败：baseline 落盘失败（pointer 已切）→ 旧基线文件不损坏、本地不丢；下一轮对齐收敛", async () => {
    const failpoints = new Failpoints();
    const remote = new FailpointRemote(new MemoryRemote(), failpoints);
    const a = await fileDevice("a-basewrite");
    const b = await fileDevice("b-basewrite");
    await seedFileDoc(a.store, "n1", "v1", T1);
    await seedFileDoc(a.store, "m", "m1", T1);
    await engineFor(remote, a.store, "A").sync({ onEmptyCloud: "upload" });
    await engineFor(remote, b.store, "B").sync();
    const gen1 = (await pointerOf(remote)).generation;
    await seedFileDoc(a.store, "n1", "v2", T2);
    const v2 = H("v2");

    const store = a.store;
    const originalSaveBaseline = store.saveBaseline.bind(store);
    let failOnce = true;
    store.saveBaseline = async (baseline: DeviceBaseline) => {
      if (failOnce) { failOnce = false; throw new Error("injected baseline write failure"); }
      return await originalSaveBaseline(baseline);
    };
    await expect(engineFor(remote, a.store, "A").sync()).rejects.toThrow("injected baseline write failure");
    expect(failOnce).toBe(false);

    // pointer / 索引已经发布到新一代，但旧 baseline 文件仍是完整的旧代（原子写，不会半截损坏）。
    const pointerAfterFail = await pointerOf(remote);
    expect(pointerAfterFail.generation).toBe(gen1 + 1);
    expect(noteIn((await remoteLakeOf(remote)).notes, "n1").contentHash).toBe(v2);
    const baseAfterFail = await baselineOf(a.store);
    expect(baseAfterFail.generation).toBe(gen1);
    expect(baseAfterFail.lakeCommit).not.toBe(pointerAfterFail.lake.commit);
    expect(noteIn(baseAfterFail.lake.notes, "n1").contentHash).toBe(H("v1"));
    expect(dec((await a.store.readBody("n1"))!)).toBe("v2");

    // 下一轮：旧 baseline + 新 pointer，旧基线里的 n1 与云端 v2 视为「两边同 hash」→ 不发布、对齐基线即可；
    // 若缺代际保护则会用旧 hash 上传回滚云端（这里钉住收敛后的云端仍是 v2）。
    const retried = await engineFor(remote, a.store, "A").sync();
    expect(retried.published).toBe(false);
    expect(retried.generation).toBe(pointerAfterFail.generation);
    const baseAfterRetry = await baselineOf(a.store);
    expect(baseAfterRetry.generation).toBe(pointerAfterFail.generation);
    expect(baseAfterRetry.lakeCommit).toBe(pointerAfterFail.lake.commit);
    expect(noteIn(baseAfterRetry.lake.notes, "n1").contentHash).toBe(v2);
    expect(noteIn(baseAfterRetry.lake.notes, "m").contentHash).toBe(H("m1"));
    expect(dec((await a.store.readBody("n1"))!)).toBe("v2");
    expect(noteIn((await remoteLakeOf(remote)).notes, "n1").contentHash).toBe(v2);
    expect((await pointerOf(remote)).generation).toBe(pointerAfterFail.generation);
    // 对端仍能拉到 v2（没有因为本机基线写失败而丢失更新）。
    await engineFor(remote, b.store, "B").sync();
    expect(dec((await b.store.readBody("n1"))!)).toBe("v2");
  });

  it("对象存储 DELETE 失败（深度清理）：失败不改 pointer、保留可达对象；重试回收孤儿对象", async () => {
    const failpoints = new Failpoints();
    const remote = new FailpointRemote(new MemoryRemote(), failpoints);
    const a = await fileDevice("a-delete");
    await seedFileDoc(a.store, "n1", "x", T1);
    await engineFor(remote, a.store, "A").sync({ onEmptyCloud: "upload" });
    const pointerBefore = await pointerOf(remote);
    const orphan = "objects/orphan-" + "b".repeat(64) + ".lake";
    await remote.put(orphan, enc("orphan"));
    failpoints.failNext("deleteMany", () => true, "injected delete failure");
    await expect(engineFor(remote, a.store, "A").deepCleanup({ retentionDays: 0 })).rejects.toThrow("injected delete failure");
    expect(failpoints.fired.some((item) => item.op === "deleteMany")).toBe(true);
    expect(await remote.get(orphan)).not.toBeNull();
    expect((await pointerOf(remote)).generation).toBe(pointerBefore.generation);
    expect(dec((await a.store.readBody("n1"))!)).toBe("x");

    const cleanup = await engineFor(remote, a.store, "A").deepCleanup({ retentionDays: 0 });
    expect(cleanup.deleted).toContain(orphan);
    expect(await remote.get(orphan)).toBeNull();
    expect(await remote.get(lakeBodyKey("n1", H("x")))).not.toBeNull();
    expect((await pointerOf(remote)).generation).toBe(pointerBefore.generation);
    expect(dec((await a.store.readBody("n1"))!)).toBe("x");
  });

  it("文件型设备（hash 存在 state）：文档/新文档/小记正文 GET 失败 → 状态与基线不冒进、失败后编辑不被覆盖，下一轮三篇都收敛", async () => {
    const failpoints = new Failpoints();
    const remote = new FailpointRemote(new MemoryRemote(), failpoints);
    const a = await fileDevice("a-getbody-file");
    const b = await fileDevice("b-getbody-file");
    await seedFileDoc(a.store, "n1", "v1", T1);
    await seedFileDoc(a.store, "m", "m1", T1);
    await seedFileQuick(a.store, "q1", "q1-v1", T1);
    await engineFor(remote, a.store, "A").sync({ onEmptyCloud: "upload" });
    await engineFor(remote, b.store, "B").sync();
    const gen1 = (await pointerOf(remote)).generation;
    const baselineB1 = await baselineOf(b.store);

    // A 发布：n1 改版 + 新增 n2 + 小记 q1 改版。
    await seedFileDoc(a.store, "n1", "v2", T2);
    await seedFileDoc(a.store, "n2", "n2-v1", T2);
    await seedFileQuick(a.store, "q1", "q1-v2", T2);
    await engineFor(remote, a.store, "A").sync();
    const n1Key = lakeBodyKey("n1", H("v2"));
    const n2Key = lakeBodyKey("n2", H("n2-v1"));
    const q1Key = bodyKey("quickNotes", "q1", H("q1-v2"));

    // B 同步时三篇正文字节都 GET 失败；同轮还有本地编辑 m → 本轮需要发布。
    await seedFileDoc(b.store, "m", "m2", T2);
    failpoints.failNext("get", (key) => key === n1Key, "injected n1 body get failure");
    failpoints.failNext("get", (key) => key === n2Key, "injected n2 body get failure");
    failpoints.failNext("get", (key) => key === q1Key, "injected q1 body get failure");
    const failed = await engineFor(remote, b.store, "B").sync();
    expect(failpoints.fired).toEqual(expect.arrayContaining([
      { op: "get", key: n1Key }, { op: "get", key: n2Key }, { op: "get", key: q1Key },
    ]));
    expect(failed.warningDetails.some((w) => w.kind === "remote_incomplete" && w.noteId === "n1")).toBe(true);
    expect(failed.warningDetails.some((w) => w.kind === "remote_incomplete" && w.noteId === "n2")).toBe(true);
    expect(failed.warningDetails.some((w) => w.kind === "remote_incomplete" && w.noteId === "q1")).toBe(true);

    // 失败轮：本地旧正文保留；新文档不落半截状态；小记旧正文本地保留。
    expect(dec((await b.store.readBody("n1"))!)).toBe("v1");
    expect(await b.store.readBody("n2")).toBeNull();
    expect(dec((await b.store.readQuickBody("q1"))!)).toBe("q1-v1");
    expect(dec((await b.store.readBody("m"))!)).toBe("m2");
    const stateAfterFail = (await b.store.loadState())!;
    expect(noteIn(stateAfterFail.lake.notes, "n1").contentHash).toBe(H("v1"));
    expect(stateAfterFail.lake.notes.some((note) => note.id === "n2")).toBe(false);
    expect(stateAfterFail.quickNotes.items.find((item) => item.id === "q1")!.contentHash).toBe(H("q1-v1"));
    expect(noteIn(stateAfterFail.lake.notes, "m").contentHash).toBe(H("m2"));

    // 同轮虽然发布了 m，但正文字节没落地 ⇒ 基线必须留在旧代（不回退，也不越过未应用的下载）。
    const pointerAfterFail = await pointerOf(remote);
    expect(pointerAfterFail.generation).toBeGreaterThan(gen1);
    expect(noteIn((await remoteLakeOf(remote)).notes, "m").contentHash).toBe(H("m2"));
    const baselineAfterFail = await baselineOf(b.store);
    expect(baselineAfterFail.generation).toBe(gen1);
    expect(baselineAfterFail.lakeCommit).toBe(baselineB1.lakeCommit);
    expect(noteIn(baselineAfterFail.lake.notes, "n1").contentHash).toBe(H("v1"));

    // 清故障后下一轮：三篇全部重新下载落盘，状态/基线/云端一致；m 不产生新发布。
    const retried = await engineFor(remote, b.store, "B").sync();
    expect(retried.generation).toBe(pointerAfterFail.generation);
    expect(dec((await b.store.readBody("n1"))!)).toBe("v2");
    expect(dec((await b.store.readBody("n2"))!)).toBe("n2-v1");
    expect(dec((await b.store.readQuickBody("q1"))!)).toBe("q1-v2");
    expect(dec((await b.store.readBody("m"))!)).toBe("m2");
    const pointerAfterRetry = await pointerOf(remote);
    expect(pointerAfterRetry.generation).toBe(pointerAfterFail.generation);
    const baselineAfterRetry = await baselineOf(b.store);
    expect(baselineAfterRetry.generation).toBe(pointerAfterRetry.generation);
    expect(baselineAfterRetry.lakeCommit).toBe(pointerAfterRetry.lake.commit);
    expect(baselineAfterRetry.quickNotesCommit).toBe(pointerAfterRetry.quickNotes.commit);
    expect(noteIn(baselineAfterRetry.lake.notes, "n1").contentHash).toBe(H("v2"));
    expect(noteIn(baselineAfterRetry.lake.notes, "n2").contentHash).toBe(H("n2-v1"));
    expect(noteIn(baselineAfterRetry.lake.notes, "m").contentHash).toBe(H("m2"));
    expect(baselineAfterRetry.quickNotes.items.find((item) => item.id === "q1")!.contentHash).toBe(H("q1-v2"));
    const stateAfterRetry = (await b.store.loadState())!;
    expect(noteIn(stateAfterRetry.lake.notes, "n1").contentHash).toBe(H("v2"));
    expect(stateAfterRetry.quickNotes.items.find((item) => item.id === "q1")!.contentHash).toBe(H("q1-v2"));
    const remoteAfter = await remoteLakeOf(remote);
    expect(noteIn(remoteAfter.notes, "n1").contentHash).toBe(H("v2"));
    expect(noteIn(remoteAfter.notes, "n2").contentHash).toBe(H("n2-v1"));
    expect(noteIn(remoteAfter.notes, "m").contentHash).toBe(H("m2"));

    // 空跑一轮：零发布、同代、无残留 n1/n2 失败警告。
    const idle = await engineFor(remote, b.store, "B").sync();
    expect(idle.published).toBe(false);
    expect(idle.generation).toBe(pointerAfterRetry.generation);
    expect(idle.warningDetails.some((w) => w.noteId === "n1" || w.noteId === "n2")).toBe(false);
    expect((await pointerOf(remote)).generation).toBe(pointerAfterRetry.generation);
  });

  it("桌面端正文 GET 失败（同一轮还发布了别的本地改动）：不丢本地旧版、不回滚云端，后续同步重试并收敛", async () => {
    const failpoints = new Failpoints();
    const remote = new FailpointRemote(new MemoryRemote(), failpoints);
    const a = await desktopDevice("a-getbody");
    const b = await desktopDevice("b-getbody");
    const notebook = a.store.createNotebook("NB");
    a.store.createNoteInAtTopWithContent(notebook.id, "Doc1", "v1", [], "n1");
    a.store.createNoteInAtTopWithContent(notebook.id, "Doc2", "m1", [], "m");
    await engineFor(remote, a.adapter, "A").sync({ onEmptyCloud: "upload" });
    // 新桌面设备第一次接上已有云端：走首次相遇的 smart 合并，之后才有共同基线。
    await engineFor(remote, b.adapter, "B").sync({ firstEncounter: { mode: "smart" } });
    const gen1 = (await pointerOf(remote)).generation;
    expect(b.store.readNote("n1").content).toBe("v1");

    // A 发布 n1 → v2；B 还没同步到这一代。
    a.store.saveNote("n1", "Doc1", "v2");
    await engineFor(remote, a.adapter, "A").sync();
    const gen2 = (await pointerOf(remote)).generation;
    expect(gen2).toBe(gen1 + 1);
    const v2 = H("v2");
    const v2Key = lakeBodyKey("n1", v2);

    // B 同时改了另一篇 m（本轮需要发布），但拉取 n1 正文的 GET 一次性失败。
    b.store.saveNote("m", "Doc2", "m2");
    failpoints.failNext("get", (key) => key === v2Key, "injected body get failure");
    const failed = await engineFor(remote, b.adapter, "B").sync();
    expect(failpoints.fired).toContainEqual({ op: "get", key: v2Key });
    expect(failed.warningDetails.some((w) => w.kind === "remote_incomplete" && w.noteId === "n1")).toBe(true);
    // 本地旧正文必须保留（既不被半轮状态覆盖，也不能被当成本地新编辑上传而回滚 A 的 v2）。
    expect(b.store.readNote("n1").content).toBe("v1");
    expect(b.store.readNote("m").content).toBe("m2");
    expect(noteIn((await remoteLakeOf(remote)).notes, "m").contentHash).toBe(H("m2"));

    // 清故障后的后续同步（最多 4 轮）必须把 n1 收敛到 v2，且云端全程保持 v2（不被旧字节回滚）。
    let converged = false;
    let previousGeneration = (await pointerOf(remote)).generation;
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const round = await engineFor(remote, b.adapter, "B").sync();
      const pointer = await pointerOf(remote);
      expect(pointer.generation).toBeGreaterThanOrEqual(previousGeneration);
      previousGeneration = pointer.generation;
      expect(noteIn((await remoteLakeOf(remote)).notes, "n1").contentHash).toBe(v2);
      const baseline = await baselineOf(b.adapter);
      if (b.store.readNote("n1").content === "v2"
        && noteIn(baseline.lake.notes, "n1").contentHash === v2
        && baseline.generation === pointer.generation) {
        expect(round.generation).toBe(pointer.generation);
        converged = true;
        break;
      }
    }
    expect(converged).toBe(true);
    expect(noteIn((await remoteLakeOf(remote)).notes, "n1").contentHash).toBe(v2);
    expect(noteIn((await remoteLakeOf(remote)).notes, "m").contentHash).toBe(H("m2"));
    // 收敛后空跑一轮：不发布、不残留失败警告。
    const idle = await engineFor(remote, b.adapter, "B").sync();
    expect(idle.published).toBe(false);
    expect(idle.warningDetails.some((w) => w.noteId === "n1")).toBe(false);
    expect((await pointerOf(remote)).generation).toBe(previousGeneration);
  }, 60_000);

  it("全量拉取（新设备 pullAll）：已有文档/新文档/小记正文 GET 失败 → 不写失败 state、留 pendingPullAll 基线；下一轮全量重试收敛", async () => {
    const failpoints = new Failpoints();
    const remote = new FailpointRemote(new MemoryRemote(), failpoints);
    const a = await fileDevice("a-pullall");
    const b = await fileDevice("b-pullall");
    await seedFileDoc(a.store, "keep", "k1", T1);
    await seedFileDoc(a.store, "n1", "v1", T1);
    await seedFileQuick(a.store, "q1", "q1-v1", T1);
    await engineFor(remote, a.store, "A").sync({ onEmptyCloud: "upload" });
    const gen1 = (await pointerOf(remote)).generation;
    expect(gen1).toBe(1);
    // A 发布：已有文档改版 + 新文档 + 小记改版。
    await seedFileDoc(a.store, "n1", "v2", T2);
    await seedFileDoc(a.store, "n2", "n2-v1", T2);
    await seedFileQuick(a.store, "q1", "q1-v2", T2);
    await engineFor(remote, a.store, "A").sync();
    const pointerBefore = await pointerOf(remote);
    expect(pointerBefore.generation).toBe(gen1 + 1);
    const n1Key = lakeBodyKey("n1", H("v2"));
    const n2Key = lakeBodyKey("n2", H("n2-v1"));
    const q1Key = bodyKey("quickNotes", "q1", H("q1-v2"));

    // B 是全新空设备（无 state / 无 baseline）：正常 sync 直接走 pullAll（不触发首次相遇闸门）。
    failpoints.failNext("get", (key) => key === n1Key, "injected pullAll n1 get failure");
    failpoints.failNext("get", (key) => key === n2Key, "injected pullAll n2 get failure");
    failpoints.failNext("get", (key) => key === q1Key, "injected pullAll q1 get failure");
    const failed = await engineFor(remote, b.store, "B").sync();
    expect(failpoints.fired).toEqual(expect.arrayContaining([
      { op: "get", key: n1Key }, { op: "get", key: n2Key }, { op: "get", key: q1Key },
    ]));
    expect(failed.published).toBe(false);
    expect(failed.warningDetails.some((w) => w.kind === "remote_incomplete" && w.noteId === "n1")).toBe(true);
    expect(failed.warningDetails.some((w) => w.kind === "remote_incomplete" && w.noteId === "n2")).toBe(true);
    expect(failed.warningDetails.some((w) => w.kind === "remote_incomplete" && w.noteId === "q1")).toBe(true);

    // 失败的全量拉取不写本地状态（B 仍无 state）；只留 pendingPullAll 占位基线（来自失败前本地世界：空）。
    expect(await b.store.loadState()).toBeNull();
    expect(await b.store.readBody("n1")).toBeNull();
    expect(await b.store.readBody("n2")).toBeNull();
    expect(await b.store.readQuickBody("q1")).toBeNull();
    const pending = await baselineOf(b.store);
    expect(pending.pendingPullAll).toBe(true);
    expect(pending.lake.notes).toEqual([]);
    expect(pending.generation).toBeLessThan(pointerBefore.generation);
    // pullAll 只拉不推：云端 pointer/索引完全未变，v2 仍在。
    expect((await pointerOf(remote)).generation).toBe(pointerBefore.generation);
    expect((await pointerOf(remote)).lake.commit).toBe(pointerBefore.lake.commit);
    expect(noteIn((await remoteLakeOf(remote)).notes, "n1").contentHash).toBe(H("v2"));
    expect(noteIn((await remoteLakeOf(remote)).notes, "n2").contentHash).toBe(H("n2-v1"));

    // 清故障后的下一轮 sync 自动重跑 pullAll（pendingPullAll 分支，不需要用户再选首次相遇）并收敛。
    const retried = await engineFor(remote, b.store, "B").sync();
    expect(retried.generation).toBe(pointerBefore.generation);
    expect(retried.warningDetails.some((w) => w.noteId === "n1" || w.noteId === "n2" || w.noteId === "q1")).toBe(false);
    expect(dec((await b.store.readBody("n1"))!)).toBe("v2");
    expect(dec((await b.store.readBody("n2"))!)).toBe("n2-v1");
    expect(dec((await b.store.readQuickBody("q1"))!)).toBe("q1-v2");
    expect(dec((await b.store.readBody("keep"))!)).toBe("k1");
    const stateAfter = (await b.store.loadState())!;
    expect(noteIn(stateAfter.lake.notes, "n1").contentHash).toBe(H("v2"));
    expect(noteIn(stateAfter.lake.notes, "n2").contentHash).toBe(H("n2-v1"));
    expect(stateAfter.quickNotes.items.find((item) => item.id === "q1")!.contentHash).toBe(H("q1-v2"));
    const finalBaseline = await baselineOf(b.store);
    expect(finalBaseline.pendingPullAll).toBeUndefined();
    expect(finalBaseline.generation).toBe(pointerBefore.generation);
    expect(finalBaseline.lakeCommit).toBe(pointerBefore.lake.commit);
    expect(finalBaseline.quickNotesCommit).toBe(pointerBefore.quickNotes.commit);
    expect(noteIn(finalBaseline.lake.notes, "n1").contentHash).toBe(H("v2"));
    expect(noteIn(finalBaseline.lake.notes, "n2").contentHash).toBe(H("n2-v1"));
    expect(finalBaseline.quickNotes.items.find((item) => item.id === "q1")!.contentHash).toBe(H("q1-v2"));

    // 收敛后空跑一轮：不发布、无残留失败警告、云端保持 v2。
    const idle = await engineFor(remote, b.store, "B").sync();
    expect(idle.published).toBe(false);
    expect(idle.generation).toBe(pointerBefore.generation);
    expect(idle.warningDetails.some((w) => w.noteId === "n1" || w.noteId === "n2")).toBe(false);
    expect((await pointerOf(remote)).generation).toBe(pointerBefore.generation);
    expect(noteIn((await remoteLakeOf(remote)).notes, "n1").contentHash).toBe(H("v2"));
  });

  it("桌面 resetFromCloud 正文 GET 失败（已有文档 + 新文档）：旧 baseline 打 pendingPullAll 保留，下一轮 sync 重试全量拉取；本地独有文档只进回收站不上传", async () => {
    const failpoints = new Failpoints();
    const remote = new FailpointRemote(new MemoryRemote(), failpoints);
    const a = await desktopDevice("a-reset-pull");
    const b = await desktopDevice("b-reset-pull");
    const notebook = a.store.createNotebook("NB");
    a.store.createNoteInAtTopWithContent(notebook.id, "Doc1", "v1", [], "n1");
    a.store.createNoteInAtTopWithContent(notebook.id, "Doc2", "m1", [], "m");
    await engineFor(remote, a.adapter, "A").sync({ onEmptyCloud: "upload" });
    await engineFor(remote, b.adapter, "B").sync({ firstEncounter: { mode: "smart" } });
    const gen1 = (await pointerOf(remote)).generation;
    const baselineBefore = await baselineOf(b.adapter);
    // B 有一条仅本地的文档（从未同步）；它只能进本地回收站，绝不能被上传或被覆盖。
    b.store.createNoteInAtTopWithContent(notebook.id, "LocalOnly", "L1", [], "local1");

    // A 发布 n1 → v2，并新增 n2。
    a.store.saveNote("n1", "Doc1", "v2");
    a.store.createNoteInAtTopWithContent(notebook.id, "Doc2", "n2-v1", [], "n2");
    await engineFor(remote, a.adapter, "A").sync();
    const pointerBefore = await pointerOf(remote);
    expect(pointerBefore.generation).toBe(gen1 + 1);
    const n1Key = lakeBodyKey("n1", H("v2"));
    const n2Key = lakeBodyKey("n2", H("n2-v1"));
    failpoints.failNext("get", (key) => key === n1Key, "injected reset n1 get failure");
    failpoints.failNext("get", (key) => key === n2Key, "injected reset n2 get failure");

    const failed = await engineFor(remote, b.adapter, "B").resetFromCloud();
    expect(failpoints.fired).toEqual(expect.arrayContaining([
      { op: "get", key: n1Key }, { op: "get", key: n2Key },
    ]));
    expect(failed.warningDetails.some((w) => w.kind === "remote_incomplete" && w.noteId === "n1")).toBe(true);
    expect(failed.warningDetails.some((w) => w.kind === "remote_incomplete" && w.noteId === "n2")).toBe(true);
    // 失败后：本地仍是旧内容、本地独有文档仍在；旧 baseline 原样保留并打 pendingPullAll 标记。
    expect(b.store.readNote("n1").content).toBe("v1");
    expect(b.store.readNote("local1").content).toBe("L1");
    const pending = await baselineOf(b.adapter);
    expect(pending.pendingPullAll).toBe(true);
    expect(pending.generation).toBe(baselineBefore.generation);
    expect(pending.lakeCommit).toBe(baselineBefore.lakeCommit);
    expect(noteIn(pending.lake.notes, "n1").contentHash).toBe(H("v1"));
    expect((await pointerOf(remote)).generation).toBe(pointerBefore.generation);
    expect(noteIn((await remoteLakeOf(remote)).notes, "n1").contentHash).toBe(H("v2"));
    expect((await remoteLakeOf(remote)).notes.some((note) => note.id === "local1")).toBe(false);

    // 下一次普通 sync 看到 pendingPullAll → 先重跑只拉不打的全量拉取；本地独有文档进回收站、不上传。
    const retried = await engineFor(remote, b.adapter, "B").sync();
    expect(retried.published).toBe(false);
    expect(retried.generation).toBe(pointerBefore.generation);
    expect(retried.warningDetails.some((w) => w.noteId === "n1" || w.noteId === "n2")).toBe(false);
    expect(b.store.readNote("n1").content).toBe("v2");
    expect(b.store.readNote("n2").content).toBe("n2-v1");
    expect(b.store.readNote("local1").content).toBe("L1"); // 正文不丢，只软删
    expect(b.store.listTreeNodes().some((node) => node.id === "local1")).toBe(false);
    const remoteAfter = await remoteLakeOf(remote);
    expect(remoteAfter.notes.some((note) => note.id === "local1")).toBe(false);
    expect(noteIn(remoteAfter.notes, "n1").contentHash).toBe(H("v2"));
    expect(noteIn(remoteAfter.notes, "n2").contentHash).toBe(H("n2-v1"));
    expect((await pointerOf(remote)).generation).toBe(pointerBefore.generation);
    const finalBaseline = await baselineOf(b.adapter);
    expect(finalBaseline.pendingPullAll).toBeUndefined();
    expect(finalBaseline.generation).toBe(pointerBefore.generation);
    expect(finalBaseline.lakeCommit).toBe(pointerBefore.lake.commit);
    expect(noteIn(finalBaseline.lake.notes, "n1").contentHash).toBe(H("v2"));
    expect(noteIn(finalBaseline.lake.notes, "n2").contentHash).toBe(H("n2-v1"));

    // 收敛后空跑：不再发布/重拉，远端仍无 local1、v2 不被回滚。
    const idle = await engineFor(remote, b.adapter, "B").sync();
    expect(idle.published).toBe(false);
    expect(idle.generation).toBe(pointerBefore.generation);
    expect((await pointerOf(remote)).generation).toBe(pointerBefore.generation);
    expect(noteIn((await remoteLakeOf(remote)).notes, "n1").contentHash).toBe(H("v2"));
  }, 60_000);
});
