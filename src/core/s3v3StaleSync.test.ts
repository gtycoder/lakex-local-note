/**
 * 长期未同步 → 新端 cloud-wins：旧 baseline 只作分类；旧 baseline 没记录的新建项保留 upload，
 * 旧 baseline 认识的本地独有项才进「云端已删除·仅本地」。
 */
import { describe, expect, it } from "vitest";
import { sha256Hex } from "./syncUtils.js";
import { indexHashOf, serializeLakeIndex, serializeQuickNotesIndex, type LakeIndex, type QuickNotesIndex } from "./s3v3/protocol/s3v3Index.js";
import { indexKey, lakeBodyKey, S3V3_POINTER_KEY } from "./s3v3/protocol/s3v3Keys.js";
import { S3v3SyncEngine } from "./s3v3Engine.js";
import type { S3v3Remote, RemoteObjectInfo } from "./s3v3Ports.js";
import type { DeviceBaseline, DeviceState, S3v3DeviceStore } from "./s3v3DeviceStore.js";

const enc = (s: string) => new TextEncoder().encode(s);
const H = (s: string) => sha256Hex(enc(s));
const ISO = "2026-11-23T00:00:00.000Z";
const EPOCH = "33333333-3333-4333-8333-333333333333";

class MemRemote implements S3v3Remote {
  objects = new Map<string, Uint8Array>();
  async get(key: string): Promise<Uint8Array | null> { return this.objects.get(key) ?? null; }
  async put(key: string, bytes: Uint8Array): Promise<void> { this.objects.set(key, new Uint8Array(bytes)); }
  async list(prefix: string): Promise<RemoteObjectInfo[]> { return [...this.objects.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key, size: this.objects.get(key)!.length })); }
  async deleteMany(keys: string[]): Promise<void> { for (const k of keys) this.objects.delete(k); }
  async deleteByPrefix(prefix: string): Promise<number> { const ks = [...this.objects.keys()].filter((k) => k.startsWith(prefix)); for (const k of ks) this.objects.delete(k); return ks.length; }
}

class FakeDevice implements S3v3DeviceStore {
  state: DeviceState; baseline: DeviceBaseline | null; bodies = new Map<string, Uint8Array>(); quickBodies = new Map<string, Uint8Array>(); written: string[] = []; pruneCutoffs: string[] = [];
  constructor(state: DeviceState, baseline: DeviceBaseline) { this.state = state; this.baseline = baseline; }
  async init(): Promise<void> {}
  async loadState(): Promise<DeviceState | null> { return this.state; }
  async saveState(s: DeviceState): Promise<void> { this.state = s; }
  async loadBaseline(): Promise<DeviceBaseline | null> { return this.baseline; }
  async saveBaseline(b: DeviceBaseline): Promise<void> { this.baseline = b; }
  async pruneExpiredTombstones(cutoffIso: string): Promise<void> { this.pruneCutoffs.push(cutoffIso); }
  async readBody(id: string): Promise<Uint8Array | null> { return this.bodies.get(id) ?? null; }
  async writeBody(id: string, bytes: Uint8Array): Promise<void> { this.bodies.set(id, bytes); this.written.push(id); }
  async deleteBody(id: string): Promise<void> { this.bodies.delete(id); }
  async writeHistory(): Promise<string> { return "skip"; }
  async archiveBody(): Promise<void> {}
  async listAssets(): Promise<string[]> { return []; }
  async readAsset(): Promise<Uint8Array | null> { return null; }
  async writeAsset(): Promise<void> {}
  async deleteAssetsDir(): Promise<void> {}
  async readQuickBody(id: string): Promise<Uint8Array | null> { return this.quickBodies.get(id) ?? null; }
  async writeQuickBody(id: string, bytes: Uint8Array): Promise<void> { this.quickBodies.set(id, bytes); }
  async deleteQuickBody(): Promise<void> {}
  async listQuickAssets(): Promise<string[]> { return []; }
  async readQuickAsset(): Promise<Uint8Array | null> { return null; }
  async writeQuickAsset(): Promise<void> {}
  async deleteQuickAssetsDir(): Promise<void> {}
}

const emptyQuick: QuickNotesIndex = { v: 3, space: "quickNotes", items: [], purged: [] };
const note = (id: string, contentHash: string, i = 0) => ({ id, title: id, parentId: null, sortOrder: i, updatedAt: ISO, contentHash });

function fixture(args: { lastSuccess: string | null; windowDays?: number }) {
  const remote = new MemRemote();
  const baseLake: LakeIndex = { v: 3, space: "lake", folders: [], notes: [note("gone", H("gone")), note("stay", H("stay-v1"), 1)] };
  const remoteLake: LakeIndex = { v: 3, space: "lake", folders: [], notes: [note("stay", H("stay-v1"))] };
  const localLake: LakeIndex = { v: 3, space: "lake", folders: [], notes: [note("gone", H("gone")), note("stay", H("stay-v2"), 1), note("new", H("new"), 2)] };
  const baseLakeSer = serializeLakeIndex(baseLake);
  const remoteLakeSer = serializeLakeIndex(remoteLake);
  const quickSer = serializeQuickNotesIndex(emptyQuick);
  const quickCommit = indexHashOf(quickSer);
  const state: DeviceState = { lake: localLake, quickNotes: emptyQuick, folders: [], intents: [], pending: [], remotePurged: [], restorePending: [], quickPurges: [], quickPurgeTimes: {}, quickDeletes: [] };
  const baseline: DeviceBaseline = { epoch: EPOCH, generation: 5, lakeCommit: indexHashOf(baseLakeSer), quickNotesCommit: quickCommit, lake: baseLake, quickNotes: emptyQuick };
  const device = new FakeDevice(state, baseline);
  device.bodies.set("stay", enc("stay-v2")); device.bodies.set("new", enc("new")); device.bodies.set("gone", enc("gone"));
  remote.objects.set(indexKey("lake", indexHashOf(remoteLakeSer)), enc(remoteLakeSer));
  remote.objects.set(indexKey("quickNotes", quickCommit), enc(quickSer));
  remote.objects.set(lakeBodyKey("stay", H("stay-v1")), enc("stay-v1"));
  remote.objects.set(S3V3_POINTER_KEY, enc(JSON.stringify({ v: 3, epoch: EPOCH, generation: 7, lake: { commit: indexHashOf(remoteLakeSer) }, quickNotes: { commit: quickCommit }, createdAt: ISO })));
  const syncOpts: { onEmptyCloud: "upload"; lastSuccessfulSyncAt?: string; syncSafetyWindowDays?: number } = { onEmptyCloud: "upload" };
  if (args.lastSuccess) syncOpts.lastSuccessfulSyncAt = args.lastSuccess;
  if (args.windowDays !== undefined) syncOpts.syncSafetyWindowDays = args.windowDays;
  return { remote, device, syncOpts };
}

describe("长期未同步：staleRebase cloud-wins 端到端", () => {
  it("旧 baseline 没记录的新建项保留并上传；旧 baseline 有、云端没的进仅本地；本地改过的被云端覆盖", async () => {
    const old = new Date(Date.now() - 200 * 86_400_000).toISOString();
    const { remote, device, syncOpts } = fixture({ lastSuccess: old, windowDays: 180 });
    const engine = new S3v3SyncEngine({ remote, device, deviceId: "D" });
    const report = await engine.sync(syncOpts);
    const lake = device.state.lake;
    const byId = new Map(lake.notes.map((n) => [n.id, n]));
    expect(byId.get("new")?.trashedAt ?? null).toBeNull();
    expect(byId.get("stay")?.contentHash).toBe(H("stay-v1")); // 云端胜（本地 v2 被覆盖）
    expect((device.state.remotePurged ?? []).includes("gone")).toBe(true);
    expect((device.state.remotePurged ?? []).includes("new")).toBe(false);
    expect(report.uploadedNotes).toBe(1); // 只上传 new
    const pointer = JSON.parse(new TextDecoder().decode(remote.objects.get(S3V3_POINTER_KEY)!)) as any;
    const published = JSON.parse(new TextDecoder().decode(remote.objects.get(indexKey("lake", pointer.lake.commit))!)) as LakeIndex;
    expect(published.notes.map((n) => n.id).toSorted()).toEqual(["new", "stay"]);
  });

  it("未超过窗口（lastSuccessfulSyncAt 很新）不走 staleRebase：本地改的 stay 正常上传", async () => {
    const { remote, device, syncOpts } = fixture({ lastSuccess: new Date().toISOString(), windowDays: 180 });
    const engine = new S3v3SyncEngine({ remote, device, deviceId: "D" });
    const report = await engine.sync(syncOpts);
    expect(device.state.lake.notes.find((n) => n.id === "stay")?.contentHash).toBe(H("stay-v2"));
    expect(report.uploadedNotes).toBe(2); // stay + new
  });

  it("同步时按 window 计算 cutoff 并调用墓碑淘汰；超窗 intent 被丢弃", async () => {
    const old = new Date(Date.now() - 200 * 86_400_000).toISOString();
    const { remote, device, syncOpts } = fixture({ lastSuccess: new Date().toISOString(), windowDays: 180 });
    device.state.intents = [{ noteId: "gone", targetEpoch: EPOCH, targetGeneration: 5, purgedAt: old }];
    const engine = new S3v3SyncEngine({ remote, device, deviceId: "D" });
    await engine.sync(syncOpts);
    const cutoff = device.pruneCutoffs.find((c) => !c.startsWith("9999"));
    expect(cutoff).toBeTruthy();
    expect(Date.parse(cutoff!)).toBeLessThan(Date.now() - 179 * 86_400_000);
    expect(device.pruneCutoffs.some((c) => c.startsWith("9999"))).toBe(false);
    expect(device.state.intents.some((i) => i.noteId === "gone")).toBe(false);
  });

  it("staleRebase 会清掉旧墓碑（含窗口内），防 loadState 下一轮带回旧意图", async () => {
    const oldSuccess = new Date(Date.now() - 200 * 86_400_000).toISOString();
    const { remote, device, syncOpts } = fixture({ lastSuccess: oldSuccess, windowDays: 180 });
    device.state.intents = [{ noteId: "gone", targetEpoch: EPOCH, targetGeneration: 5, purgedAt: new Date().toISOString() }];
    const engine = new S3v3SyncEngine({ remote, device, deviceId: "D" });
    await engine.sync(syncOpts);
    expect(device.pruneCutoffs.some((c) => c.startsWith("9999"))).toBe(true);
    expect(device.state.intents).toEqual([]);
  });

  it("窗口调大后同样不走 staleRebase", async () => {
    const old = new Date(Date.now() - 200 * 86_400_000).toISOString();
    const { remote, device, syncOpts } = fixture({ lastSuccess: old, windowDays: 365 });
    const engine = new S3v3SyncEngine({ remote, device, deviceId: "D" });
    const report = await engine.sync(syncOpts);
    expect(report.uploadedNotes).toBe(2);
  });
});