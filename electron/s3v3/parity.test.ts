import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
import { describe, expect, it, vi } from "vitest";
import { Store } from "../store.js";
import type { SyncProgress } from "../syncTypes.js";
import { syncWithV3 } from "./desktopSync.js";
import { parseEncounterFacts, targetKeyOf } from "../../src/core/firstEncounter.js";
import { restoreMissingBodyFromCloud } from "../syncEngineController.js";
import type { RemoteObjectInfo, S3v3Remote } from "../../src/core/s3v3Ports.js";

const TEST_S3 = { endpoint: "https://s3.example.test", region: "r", bucket: "test-bucket", prefix: "test", accessKeyId: "ak", secretAccessKey: "sk", forcePathStyle: false };

class MemoryRemote implements S3v3Remote {
  objects = new Map<string, { bytes: Uint8Array; gzip: boolean }>();
  async get(key: string) { const o = this.objects.get(key); if (!o) return null; return o.gzip ? new Uint8Array(gunzipSync(Buffer.from(o.bytes))) : o.bytes; }
  async put(key: string, bytes: Uint8Array, opts?: { gzip?: boolean }) { this.objects.set(key, opts?.gzip ? { bytes: new Uint8Array(gzipSync(Buffer.from(bytes))), gzip: true } : { bytes: new Uint8Array(bytes), gzip: false }); }
  async list(prefix: string): Promise<RemoteObjectInfo[]> { return [...this.objects.entries()].filter(([k]) => k.startsWith(prefix)).map(([key, o]) => ({ key, size: o.bytes.length })); }
  async deleteMany(keys: string[]) { for (const k of keys) this.objects.delete(k); }
  async deleteByPrefix(prefix: string) { const ks = [...this.objects.keys()].filter((k) => k.startsWith(prefix)); for (const k of ks) this.objects.delete(k); return ks.length; }
}
async function device(label: string) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "s3v3-parity-" + label + "-"));
  const store = new Store(root); store.bootstrap();
  return { root, store };
}

describe("v3 与旧协议对齐（261026 parity：进度/冲突留档/警告/缺正文恢复入口）", () => {
  it("冲突留档回执（conflicts/supersededNotes）+ 进度阶段映射", async () => {
    const remote = new MemoryRemote();
    const a = await device("a"); const b = await device("b");
    const nb = a.store.createNotebook("NB");
    a.store.createNoteInAtTopWithContent(nb.id, "Doc1", "v1", [], "n1");
    await syncWithV3(a.store, undefined, { remote, deviceId: "A" });
    b.store.settingsRepository.saveS3Settings(TEST_S3);
    await syncWithV3(b.store, undefined, { remote, deviceId: "B", choice: { mode: "smart", targetKey: targetKeyOf(TEST_S3)! } });
    a.store.saveNote("n1", "Doc1", "v2-A");
    await syncWithV3(a.store, undefined, { remote, deviceId: "A" });
    b.store.saveNote("n1", "Doc1", "v2-B");
    const phases = new Set<SyncProgress["phase"]>();
    const messages: string[] = [];
    const r = await syncWithV3(b.store, (p) => { phases.add(p.phase); messages.push(p.message); }, { remote, deviceId: "B" });
    expect(r.conflicts).toBeGreaterThan(0);
    expect(r.supersededNotes.map((x) => x.id)).toContain("n1");
    // 261113（C4 真实桶复验）：结构化 warning 的 kind 必须是 conflict_kept_history ——
    // 引擎曾把它降级成 remote_incomplete ⇒ UI 按 kind 取文案时显示「远端内容不完整、下次重试」，
    // 与事实（本地被覆盖、历史已留）相反。这里钉住「引擎不再降级」这一环。
    const keptHistory = (r.warnings ?? []).filter((w) => w.kind === "conflict_kept_history");
    expect(keptHistory.length).toBeGreaterThan(0);
    expect(keptHistory[0].noteId).toBe("n1");
    expect((r.warnings ?? []).some((w) => w.kind === "remote_incomplete" && w.message.includes("conflict_kept_history"))).toBe(false);
    expect(phases.has("download")).toBe(true);
    expect(phases.has("manifest")).toBe(true);
    // B 本地版本已强制写入历史
    const hist = await fs.readdir(path.join(b.root, "history"));
    expect(hist.length).toBeGreaterThan(0);
  }, 60_000);

  it("拒绝错目标选择后重新询问；已受理轮次中断并重开库后只在同目标续用", async () => {
    const remote = new MemoryRemote();
    const cloud = await device("encounter-cloud");
    const local = await device("encounter-local");
    let store = local.store;
    try {
      const cloudNotebook = cloud.store.createNotebook("Cloud");
      cloud.store.createNoteInAtTopWithContent(cloudNotebook.id, "Cloud", "remote", [], "cloud");
      await syncWithV3(cloud.store, undefined, { remote, deviceId: "cloud" });
      const localNotebook = store.createNotebook("Local");
      store.createNoteInAtTopWithContent(localNotebook.id, "Local", "local", [], "local");
      store.settingsRepository.saveS3Settings(TEST_S3);
      const opts = { remote, deviceId: "local" };
      const targetKey = targetKeyOf(TEST_S3)!;
      const otherKey = targetKeyOf({ ...TEST_S3, prefix: "another" })!;
      const read = vi.spyOn(remote, "get");
      await expect(syncWithV3(store, undefined, { ...opts, choice: { mode: "cloud-wins", targetKey: otherKey } }))
        .rejects.toThrow("同步目标已变更");
      expect(read).not.toHaveBeenCalled();
      expect(store.syncState.readFirstEncounterChoice()).toBeUndefined();
      const prompt = await syncWithV3(store, undefined, opts).catch((error: Error) => error);
      expect(prompt).toBeInstanceOf(Error);
      expect(parseEncounterFacts((prompt as Error).message)).toMatchObject({ targetKey, localNotes: 1, cloudNotes: 1 });

      const choice = { mode: "cloud-wins", targetKey } as const;
      read.mockRejectedValueOnce(new Error("connection interrupted"));
      await expect(syncWithV3(store, undefined, { ...opts, choice })).rejects.toThrow("connection interrupted");
      expect(store.syncState.readFirstEncounterChoice()).toEqual(choice);

      store.close();
      store = new Store(local.root);
      store.bootstrap();
      await syncWithV3(store, undefined, opts);
      expect(store.readNote("cloud").content).toBe("remote");
      expect(store.readNote("local").trashedAt).toBeTruthy();
      expect(store.syncState.readFirstEncounterChoice()).toBeUndefined();
    } finally {
      store.close();
      cloud.store.close();
      await fs.rm(local.root, { recursive: true, force: true });
      await fs.rm(cloud.root, { recursive: true, force: true });
    }
  }, 60_000);

  it("编辑锁跨端传播（锁变更不 bump updatedAt，靠字段级 LWW）", async () => {
    const remote = new MemoryRemote();
    const a = await device("la"); const b = await device("lb");
    const nb = a.store.createNotebook("NB");
    a.store.createNoteInAtTopWithContent(nb.id, "LockMe", "body-lock", [], "n1");
    await syncWithV3(a.store, undefined, { remote, deviceId: "A" });
    b.store.settingsRepository.saveS3Settings(TEST_S3);
    await syncWithV3(b.store, undefined, { remote, deviceId: "B", choice: { mode: "smart", targetKey: targetKeyOf(TEST_S3)! } });
    a.store.setNoteEditLocked("n1", true); // 只写 is_locked/locked_at，不 bump updated_at
    await syncWithV3(a.store, undefined, { remote, deviceId: "A" });
    await syncWithV3(b.store, undefined, { remote, deviceId: "B" });
    expect(b.store.readNote("n1").isEditLocked).toBe(true);
  }, 60_000);

  it("缺正文恢复的 warning 透传到 SyncResult.warnings（UI 可见）", async () => {
    const remote = new MemoryRemote();
    const a = await device("wa");
    const nb = a.store.createNotebook("NB");
    a.store.createNoteInAtTopWithContent(nb.id, "Doc", "body", [], "n1");
    await syncWithV3(a.store, undefined, { remote, deviceId: "A" });
    await fs.unlink(a.store.getNotePaths("n1").lakePath);
    // 事件驱动：体检（资源页/打开文档）发现缺正文才入队，同步本身不扫描。
    a.store.missingBody.listMissingBodies();
    const r = await syncWithV3(a.store, undefined, { remote, deviceId: "A" });
    expect(r.warnings?.some((w) => w.kind === "local_body_restored" && w.noteId === "n1")).toBe(true);
  }, 60_000);

  it("资源页「缺正文 → 从云端拉回」改走 v3 pointer/index（不再读旧 manifest）", async () => {
    const remote = new MemoryRemote();
    const a = await device("ra");
    const nb = a.store.createNotebook("NB");
    a.store.createNoteInAtTopWithContent(nb.id, "Doc", "recover-me", [], "n1");
    await syncWithV3(a.store, undefined, { remote, deviceId: "A" });
    await fs.unlink(a.store.getNotePaths("n1").lakePath);
    const ok = await restoreMissingBodyFromCloud(a.store, "n1", { remote });
    expect(ok).toEqual({ ok: true, title: "Doc" });
    expect(a.store.readNote("n1").content).toBe("recover-me");

    // hash 不符 → 明确拒绝（绝不写坏正文）
    await fs.unlink(a.store.getNotePaths("n1").lakePath);
    const bodyKey = [...remote.objects.keys()].find((k) => k.startsWith("objects/n1-"))!;
    remote.objects.set(bodyKey, { bytes: new TextEncoder().encode("tampered"), gzip: false });
    const bad = await restoreMissingBodyFromCloud(a.store, "n1", { remote });
    expect(bad).toEqual({ ok: false, reason: "hash-mismatch" });
    expect(await fs.stat(a.store.getNotePaths("n1").lakePath).then(() => true).catch(() => false)).toBe(false);
    // 云端没有该条目 → not-in-cloud
    const missing = await restoreMissingBodyFromCloud(a.store, "nope", { remote });
    expect(missing).toEqual({ ok: false, reason: "not-in-cloud" });
  }, 60_000);
});
