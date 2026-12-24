/**
 * 261224 · 声明读失败的数据安全护栏：
 *  - deepCleanup 的声明读取走 runTransferPipeline，错误只在返回值里 —— 不检查就会把仍被索引引用的附件删掉；
 *  - 下载条目的声明没读到，state 不能拿远端的 assetsHash（下轮 assetsNeedRestore 才不会重读声明）。
 */
import { describe, expect, it } from "vitest";
import { sha256Hex } from "./syncUtils.js";
import { S3v3SyncEngine } from "./s3v3Engine.js";
import type { DeviceBaseline, DeviceState, S3v3DeviceStore } from "./s3v3DeviceStore.js";
import type { RemoteObjectInfo, S3v3Remote } from "./s3v3Ports.js";
import {
  buildAssetDeclaration, declarationKey, indexHashOf, indexKey, lakeBodyKey, assetKey, S3V3_POINTER_KEY,
  serializeLakeIndex, serializeQuickNotesIndex, type LakeIndex,
} from "./s3v3/protocol/index.js";

const enc = (s: string) => new TextEncoder().encode(s);
const dec = (b: Uint8Array) => new TextDecoder().decode(b);
const ISO = "2026-12-01T00:00:00.000Z";
const EPOCH = "33333333-3333-4333-8333-333333333333";

class MemRemote implements S3v3Remote {
  objects = new Map<string, Uint8Array>();
  lastModified = new Map<string, number>();
  failGet = new Set<string>();
  async get(key: string): Promise<Uint8Array | null> {
    if (this.failGet.has(key)) throw new Error("injected declaration GET failure");
    return this.objects.get(key) ?? null;
  }
  async put(key: string, bytes: Uint8Array): Promise<void> { this.objects.set(key, new Uint8Array(bytes)); }
  async list(prefix: string): Promise<RemoteObjectInfo[]> {
    return [...this.objects.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({
      key, size: this.objects.get(key)!.length, ...(this.lastModified.has(key) ? { lastModified: this.lastModified.get(key)! } : {}),
    }));
  }
  async deleteMany(keys: string[]): Promise<void> { for (const k of keys) this.objects.delete(k); }
  async deleteByPrefix(prefix: string): Promise<number> {
    const keys = [...this.objects.keys()].filter((k) => k.startsWith(prefix));
    for (const k of keys) this.objects.delete(k);
    return keys.length;
  }
}

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

class MemDevice implements S3v3DeviceStore {
  state: DeviceState | null = null;
  baseline: DeviceBaseline | null = null;
  bodies = new Map<string, Uint8Array>();
  assets = new Map<string, Map<string, Uint8Array>>();
  async init(): Promise<void> {}
  async loadState(): Promise<DeviceState | null> { return this.state ? clone(this.state) : null; }
  async saveState(state: DeviceState): Promise<void> { this.state = clone(state); }
  async loadBaseline(): Promise<DeviceBaseline | null> { return this.baseline ? clone(this.baseline) : null; }
  async saveBaseline(baseline: DeviceBaseline): Promise<void> { this.baseline = clone(baseline); }
  async readBody(id: string): Promise<Uint8Array | null> { return this.bodies.get(id) ?? null; }
  async writeBody(id: string, bytes: Uint8Array): Promise<void> { this.bodies.set(id, new Uint8Array(bytes)); }
  async deleteBody(id: string): Promise<void> { this.bodies.delete(id); }
  async writeHistory(): Promise<string> { return "h"; }
  async archiveBody(): Promise<void> {}
  async listAssets(id: string): Promise<string[]> { return [...(this.assets.get(id)?.keys() ?? [])]; }
  async readAsset(id: string, filename: string): Promise<Uint8Array | null> { return this.assets.get(id)?.get(filename) ?? null; }
  async writeAsset(id: string, filename: string, bytes: Uint8Array): Promise<void> {
    const map = this.assets.get(id) ?? new Map<string, Uint8Array>();
    map.set(filename, new Uint8Array(bytes)); this.assets.set(id, map);
  }
  async deleteAssetsDir(id: string): Promise<void> { this.assets.delete(id); }
  async readQuickBody(): Promise<Uint8Array | null> { return null; }
  async writeQuickBody(): Promise<void> {}
  async deleteQuickBody(): Promise<void> {}
  async listQuickAssets(): Promise<string[]> { return []; }
  async readQuickAsset(): Promise<Uint8Array | null> { return null; }
  async writeQuickAsset(): Promise<void> {}
  async deleteQuickAssetsDir(): Promise<void> {}
}

const engineOf = (remote: MemRemote, device: MemDevice, deviceId: string) => new S3v3SyncEngine({ remote, device, deviceId });

const emptyState = (): DeviceState => ({
  lake: { v: 3, space: "lake", notes: [], folders: [] },
  quickNotes: { v: 3, space: "quickNotes", items: [], tags: [] },
  folders: [], intents: [], pending: [], remotePurged: [], restorePending: [],
});

describe("261224 · 声明读取失败的数据安全护栏", () => {
  it("deepCleanup: 任一当前声明的 GET 抛错时，整轮清理中止，不删仍被索引引用的附件", async () => {
    const remote = new MemRemote();
    const body = enc("deep-cleanup-declaration-failure-body-261224");
    const contentHash = sha256Hex(body);
    const assetBytes = enc("asset-bytes");
    const assetHash = sha256Hex(assetBytes);
    const built = buildAssetDeclaration([{ filename: "a.png", size: assetBytes.length, hash: assetHash }]);
    const note = { id: "n-gc", title: "n-gc", parentId: null, sortOrder: 0, updatedAt: ISO, contentHash, assetsHash: built.declHash };
    const lake: LakeIndex = { v: 3, space: "lake", notes: [note], folders: [] };
    const quick = { v: 3 as const, space: "quickNotes" as const, items: [], tags: [] };
    const lakeSer = serializeLakeIndex(lake);
    const quickSer = serializeQuickNotesIndex(quick);
    const lakeCommit = indexHashOf(lakeSer);
    const quickCommit = indexHashOf(quickSer);
    await remote.put(indexKey("lake", lakeCommit), enc(lakeSer));
    await remote.put(indexKey("quickNotes", quickCommit), enc(quickSer));
    await remote.put("meta/pointer.json", enc(JSON.stringify({ v: 3, epoch: EPOCH, generation: 1, lake: { commit: lakeCommit }, quickNotes: { commit: quickCommit }, createdAt: ISO })));
    await remote.put(lakeBodyKey(note.id, contentHash), body);
    await remote.put(declarationKey("lake", note.id, built.declHash), enc(built.serialized));
    await remote.put(assetKey(note.id, "a.png"), assetBytes);
    const old = Date.now() - 10 * 86_400_000;
    for (const key of remote.objects.keys()) remote.lastModified.set(key, old);
    remote.failGet.add(declarationKey("lake", note.id, built.declHash));
    const device = { loadState: async () => null } as unknown as S3v3DeviceStore;
    const engine = new S3v3SyncEngine({ remote, device, deviceId: "gc" });
    await expect(engine.deepCleanup({ retentionDays: 0 })).rejects.toThrow(/暂停云端清理/);
    expect(remote.objects.has(assetKey(note.id, "a.png"))).toBe(true);
    expect(remote.objects.has(lakeBodyKey(note.id, contentHash))).toBe(true);
  });

  it("下载条目的声明没读到时，state 不保留新 assetsHash → 下一轮重读声明并补下附件", async () => {
    const remote = new MemRemote();
    const a = new MemDevice();
    const body1 = enc("v1-261224");
    a.bodies.set("n1", body1);
    a.assets.set("n1", new Map([["pic.png", enc("A")]]));
    a.state = { ...emptyState(), lake: { v: 3, space: "lake", notes: [{ id: "n1", title: "n1", parentId: null, sortOrder: 0, updatedAt: ISO, contentHash: sha256Hex(body1) }], folders: [] }, folders: [] };
    await engineOf(remote, a, "A").sync({ onEmptyCloud: "upload" });
    const b = new MemDevice();
    await engineOf(remote, b, "B").sync();
    expect(dec(b.assets.get("n1")!.get("pic.png")!)).toBe("A");

    const body2 = enc("v2-261224");
    a.bodies.set("n1", body2);
    a.assets.get("n1")!.set("pic2.png", enc("NEW"));
    a.state!.lake.notes = a.state!.lake.notes.map((n) => n.id === "n1" ? { ...n, contentHash: sha256Hex(body2), updatedAt: "2026-12-02T00:00:00.000Z" } : n);
    await engineOf(remote, a, "A").sync();

    const pointer = JSON.parse(dec(remote.objects.get(S3V3_POINTER_KEY)!)) as { lake: { commit: string } };
    const idx = JSON.parse(dec(remote.objects.get(indexKey("lake", pointer.lake.commit))!)) as LakeIndex;
    const remoteNote = idx.notes.find((n) => n.id === "n1")!;
    expect(remoteNote.assetsHash).toBeTruthy();
    remote.failGet.add(declarationKey("lake", "n1", remoteNote.assetsHash!, remoteNote.objectVersion));

    await engineOf(remote, b, "B").sync();
    const afterFailed = b.state!.lake.notes.find((n) => n.id === "n1")!;
    expect(afterFailed.assetsHash).toBeUndefined();
    remote.failGet.clear();
    await engineOf(remote, b, "B").sync();
    expect(dec(b.assets.get("n1")!.get("pic2.png")!)).toBe("NEW");
    expect(b.state!.lake.notes.find((n) => n.id === "n1")!.assetsHash).toBe(remoteNote.assetsHash);
  });
});
