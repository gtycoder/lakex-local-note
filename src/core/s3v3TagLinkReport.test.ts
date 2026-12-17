/**
 * 261217 用户报障：只改文档/小记的标签关联（tagIds/tagsUpdatedAt，正文 hash 不变）时，
 * uploadedDocuments=0 且 uploadedTags 只数标签目录 ⇒ 手机同步结果说「无变更」。
 * 这里钉住引擎 report 新增的 uploadedTagLinks/downloadedTagLinks 方向计数。
 */
import { describe, expect, it } from "vitest";
import { sha256Hex } from "./syncUtils.js";
import { S3v3SyncEngine } from "./s3v3Engine.js";
import type { DeviceBaseline, DeviceState, S3v3DeviceStore } from "./s3v3DeviceStore.js";
import type { RemoteObjectInfo, S3v3Remote } from "./s3v3Ports.js";

const enc = (text: string) => new TextEncoder().encode(text);
const H = (text: string) => sha256Hex(enc(text));
const ISO = "2026-12-17T00:00:00.000Z";

class MemRemote implements S3v3Remote {
  objects = new Map<string, Uint8Array>();
  async get(key: string): Promise<Uint8Array | null> { return this.objects.get(key) ?? null; }
  async put(key: string, bytes: Uint8Array): Promise<void> { this.objects.set(key, new Uint8Array(bytes)); }
  async list(prefix: string): Promise<RemoteObjectInfo[]> {
    return [...this.objects.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key, size: this.objects.get(key)!.length }));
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
  quickBodies = new Map<string, Uint8Array>();
  async init(): Promise<void> { /* 无 IO */ }
  async loadState(): Promise<DeviceState | null> { return this.state ? clone(this.state) : null; }
  async saveState(state: DeviceState): Promise<void> { this.state = clone(state); }
  async loadBaseline(): Promise<DeviceBaseline | null> { return this.baseline ? clone(this.baseline) : null; }
  async saveBaseline(baseline: DeviceBaseline): Promise<void> { this.baseline = clone(baseline); }
  async readBody(id: string): Promise<Uint8Array | null> { return this.bodies.get(id) ?? null; }
  async writeBody(id: string, bytes: Uint8Array): Promise<void> { this.bodies.set(id, new Uint8Array(bytes)); }
  async deleteBody(id: string): Promise<void> { this.bodies.delete(id); }
  async writeHistory(): Promise<string> { return "skip"; }
  async archiveBody(): Promise<void> { /* 无归档 */ }
  async listAssets(): Promise<string[]> { return []; }
  async readAsset(): Promise<Uint8Array | null> { return null; }
  async writeAsset(): Promise<void> { /* 本用例无资产 */ }
  async deleteAssetsDir(): Promise<void> { /* 同上 */ }
  async readQuickBody(id: string): Promise<Uint8Array | null> { return this.quickBodies.get(id) ?? null; }
  async writeQuickBody(id: string, bytes: Uint8Array): Promise<void> { this.quickBodies.set(id, new Uint8Array(bytes)); }
  async deleteQuickBody(id: string): Promise<void> { this.quickBodies.delete(id); }
  async listQuickAssets(): Promise<string[]> { return []; }
  async readQuickAsset(): Promise<Uint8Array | null> { return null; }
  async writeQuickAsset(): Promise<void> { /* 本用例无资产 */ }
  async deleteQuickAssetsDir(): Promise<void> { /* 同上 */ }
}

function seededState(): DeviceState {
  return {
    lake: { v: 3, space: "lake", notes: [{ id: "n1", title: "N1", parentId: null, sortOrder: 0, updatedAt: ISO, contentHash: H("body-n1") }], folders: [] },
    quickNotes: {
      v: 3, space: "quickNotes",
      items: [{ id: "q1", createdAt: ISO, updatedAt: ISO, contentHash: H("body-q1") }],
      tags: [{ id: "t1", name: "工作", createdAt: ISO, updatedAt: ISO }],
    },
    folders: [], intents: [], pending: [], remotePurged: [], restorePending: [],
  };
}

describe("261217 标签关联变化进入同步 report 计数", () => {
  it("本地只加文档/小记标签 ⇒ uploadedTagLinks=2 且 uploadedDocuments=0；对端 downloadedTagLinks=2", async () => {
    const remote = new MemRemote();
    const a = new MemDevice();
    const b = new MemDevice();
    a.state = seededState();
    a.bodies.set("n1", enc("body-n1"));
    a.quickBodies.set("q1", enc("body-q1"));
    const engineA = () => new S3v3SyncEngine({ remote, device: a, deviceId: "dev-a" });
    const engineB = () => new S3v3SyncEngine({ remote, device: b, deviceId: "dev-b" });

    const first = await engineA().sync({ onEmptyCloud: "upload" });
    expect(first.published).toBe(true);

    await engineB().sync(); // 无基线 ⇒ 全量拉取并建立基线
    expect(b.state?.quickNotes.tags?.map((t) => t.id)).toEqual(["t1"]);

    // A 只给文档/小记加标签（正文 hash 不动）——标签目录本身不变。
    const next = clone(a.state!);
    next.lake.notes = next.lake.notes.map((n) => n.id === "n1" ? { ...n, tagIds: ["t1"], tagsUpdatedAt: ISO } : n);
    next.quickNotes.items = next.quickNotes.items.map((q) => q.id === "q1" ? { ...q, tagIds: ["t1"], tagsUpdatedAt: ISO } : q);
    a.state = next;

    const up = await engineA().sync();
    expect(up.published).toBe(true);
    expect(up.uploadedDocuments).toBe(0);
    expect(up.uploadedQuickNotes).toBe(0);
    expect(up.uploadedTags).toBe(0); // 标签目录没动 —— 旧口径就漏在这里
    expect(up.uploadedTagLinks).toBe(2);
    expect(up.downloadedTagLinks).toBe(0);

    const down = await engineB().sync();
    expect(down.downloadedDocuments).toBe(0);
    expect(down.downloadedQuickNotes).toBe(0);
    expect(down.downloadedTags).toBe(0);
    expect(down.downloadedTagLinks).toBe(2);
    expect(down.uploadedTagLinks).toBe(0);
    expect(b.state?.lake.notes.find((n) => n.id === "n1")?.tagIds).toEqual(["t1"]);
    expect(b.state?.quickNotes.items.find((q) => q.id === "q1")?.tagIds).toEqual(["t1"]);

    // 已收敛的下一轮不再计数（不重复报「有变更」）。
    const idle = await engineA().sync();
    expect(idle.uploadedTagLinks).toBe(0);
    expect(idle.downloadedTagLinks).toBe(0);
  }, 60_000);
});
