/**
 * 261215 渐进落库：移动端首拉时引擎在附件下载前先把「已有正文的文档/小记」落库（框架/正文先出现）。
 * 用内存远端 + 记录型 device 验证：
 *  - progressiveApply: true ⇒ saveState 至少两次（批内 partial + 最终），且 partial 已含远端文档；
 *  - 默认 false ⇒ 仍只在整轮结束落一次（不改变既有桌面/测试行为）。
 */
import { describe, expect, it } from "vitest";
import { sha256Hex } from "./syncUtils.js";
import { indexHashOf, serializeLakeIndex, serializeQuickNotesIndex, type LakeIndex, type QuickNotesIndex } from "./s3v3/protocol/s3v3Index.js";
import { indexKey, lakeBodyKey } from "./s3v3/protocol/s3v3Keys.js";
import { S3v3SyncEngine } from "./s3v3Engine.js";
import type { S3v3Remote, RemoteObjectInfo } from "./s3v3Ports.js";
import type { DeviceState, S3v3DeviceStore } from "./s3v3DeviceStore.js";

const enc = (s: string) => new TextEncoder().encode(s);
const H = (s: string) => sha256Hex(enc(s));
const ISO = "2026-12-15T00:00:00.000Z";
const EPOCH = "33333333-3333-4333-8333-333333333333";

class MemRemote implements S3v3Remote {
  objects = new Map<string, Uint8Array>();
  async get(key: string): Promise<Uint8Array | null> { return this.objects.get(key) ?? null; }
  async put(key: string, bytes: Uint8Array): Promise<void> { this.objects.set(key, new Uint8Array(bytes)); }
  async list(prefix: string): Promise<RemoteObjectInfo[]> { return [...this.objects.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key, size: this.objects.get(key)!.length })); }
  async deleteMany(keys: string[]): Promise<void> { for (const k of keys) this.objects.delete(k); }
  async deleteByPrefix(prefix: string): Promise<number> { const keys = [...this.objects.keys()].filter((k) => k.startsWith(prefix)); for (const k of keys) this.objects.delete(k); return keys.length; }
}

class RecordingDevice implements S3v3DeviceStore {
  state: DeviceState;
  bodies = new Map<string, Uint8Array>();
  quickBodies = new Map<string, Uint8Array>();
  savedNoteCounts: number[] = [];
  events: string[] = [];
  constructor(state: DeviceState) { this.state = state; }
  async init(): Promise<void> {}
  async loadState(): Promise<DeviceState | null> { return this.state; }
  async saveState(s: DeviceState): Promise<void> { this.state = s; this.events.push("saveState"); this.savedNoteCounts.push(s.lake.notes.length); }
  async loadBaseline(): Promise<null> { return null; }
  async saveBaseline(): Promise<void> { this.events.push("saveBaseline"); }
  async readBody(id: string): Promise<Uint8Array | null> { return this.bodies.get(id) ?? null; }
  async writeBody(id: string, bytes: Uint8Array): Promise<void> { this.bodies.set(id, bytes); }
  async deleteBody(): Promise<void> {}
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

const emptyState = (): DeviceState => ({
  lake: { v: 3, space: "lake", notes: [], folders: [] },
  quickNotes: { v: 3, space: "quickNotes", items: [] }, folders: [], intents: [], pending: [],
  remotePurged: [], restorePending: [], quickPurges: [], quickPurgeTimes: {}, quickDeletes: [],
});

function seedCloud(ids: string[]): MemRemote {
  const remote = new MemRemote();
  const lake: LakeIndex = {
    v: 3, space: "lake", folders: [],
    notes: ids.map((id, i) => ({ id, title: "T" + id, parentId: null, sortOrder: i, updatedAt: ISO, contentHash: H("body-" + id) })),
  };
  const quick: QuickNotesIndex = { v: 3, space: "quickNotes", items: [] };
  const lakeSer = serializeLakeIndex(lake);
  const quickSer = serializeQuickNotesIndex(quick);
  const lakeCommit = indexHashOf(lakeSer);
  const quickCommit = indexHashOf(quickSer);
  void remote.put(indexKey("lake", lakeCommit), enc(lakeSer));
  void remote.put(indexKey("quickNotes", quickCommit), enc(quickSer));
  for (const id of ids) void remote.put(lakeBodyKey(id, H("body-" + id)), enc("body-" + id));
  void remote.put("meta/pointer.json", enc(JSON.stringify({ v: 3, epoch: EPOCH, generation: 1, lake: { commit: lakeCommit }, quickNotes: { commit: quickCommit }, createdAt: ISO })));
  return remote;
}

describe("渐进落库（261215）", () => {
  it("progressiveApply ⇒ 正文下完先落 partial（文档已出现），再进最终落库/基线", async () => {
    const remote = seedCloud(["n1", "n2"]);
    const device = new RecordingDevice(emptyState());
    const engine = new S3v3SyncEngine({ remote, device, deviceId: "dev" });
    await engine.sync({ progressiveApply: true });
    expect(device.savedNoteCounts.length).toBeGreaterThanOrEqual(2);
    expect(device.savedNoteCounts[0]).toBe(2);
    // partial 发生在基线写入之前（不提前推进基线）
    expect(device.events.indexOf("saveState")).toBeLessThan(device.events.indexOf("saveBaseline"));
    expect(device.events.lastIndexOf("saveState")).toBeLessThan(device.events.lastIndexOf("saveBaseline"));
  });

  it("未开启时保持一次性落库（桌面/既有测试语义不变）", async () => {
    const remote = seedCloud(["n1", "n2"]);
    const device = new RecordingDevice(emptyState());
    const engine = new S3v3SyncEngine({ remote, device, deviceId: "dev" });
    await engine.sync({});
    expect(device.savedNoteCounts.length).toBe(1);
  });
});
