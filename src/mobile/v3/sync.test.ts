import { describe, expect, it, vi } from "vitest";
import path from "node:path";
import { randomUUID } from "node:crypto";
vi.mock("sql.js/dist/sql-wasm.wasm?url", () => ({ default: path.join(process.cwd(), "node_modules/sql.js/dist/sql-wasm.wasm") }));
import { gunzipSync, gzipSync } from "node:zlib";
import { SqlJsAsyncDb, SqlJsDb } from "../data/sqliteDbWeb.js";
import { applyMobileSchema } from "../data/schema.js";
import { setBaselineFileForDbForTest } from "../data/v3BaselineFile.js";
import { createNote, readNote } from "../data/noteRepository.js";
import { runMobileV3PushQuickNote, runMobileV3Sync } from "./sync.js";
import { parseEncounterFacts, targetKeyOf } from "../../core/firstEncounter.js";
import { readPendingEncounter } from "../sync/pendingEncounter";
import { hasPendingUploads } from "../data/pendingUploadRepository";
import { deleteQuickNote, purgeQuickNote, saveQuickNote } from "../data/quickNotesRepository";
import { createQuickNoteTag } from "../data/quickNoteTagsRepository";
import { setNoteTags } from "../data/noteTagLinksRepository";
import { setQuickNoteTags } from "../data/quickNoteTagLinksRepository";
import type { RemoteObjectInfo, S3v3Remote } from "../../core/s3v3Ports.js";

class MemoryRemote implements S3v3Remote {
  objects = new Map<string, { bytes: Uint8Array; gzip: boolean }>();
  async get(key: string) { const o = this.objects.get(key); if (!o) return null; return o.gzip ? new Uint8Array(gunzipSync(Buffer.from(o.bytes))) : o.bytes; }
  async put(key: string, bytes: Uint8Array, opts?: { gzip?: boolean }) { this.objects.set(key, opts?.gzip ? { bytes: new Uint8Array(gzipSync(Buffer.from(bytes))), gzip: true } : { bytes: new Uint8Array(bytes), gzip: false }); }
  async list(prefix: string): Promise<RemoteObjectInfo[]> { return [...this.objects.entries()].filter(([k]) => k.startsWith(prefix)).map(([key, o]) => ({ key, size: o.bytes.length })); }
  async deleteMany(keys: string[]) { for (const k of keys) this.objects.delete(k); }
  async deleteByPrefix(prefix: string) { const ks = [...this.objects.keys()].filter((k) => k.startsWith(prefix)); for (const k of ks) this.objects.delete(k); return ks.length; }
}

const settings = { endpoint: "https://example.com", region: "cn-north-1", bucket: "b", accessKeyId: "a", secretAccessKey: "s", prefix: "p" };

describe("移动端 v3 同步编排", () => {
  it("MobileDb → 引擎 → 假 S3：初始化上传", async () => {
    const db = new SqlJsAsyncDb(await SqlJsDb.open());
    await applyMobileSchema(db);
    await createNote(db, "s1", "Doc", "hello", null, new Map());
    const remote = new MemoryRemote();
    const report = await runMobileV3Sync(db, settings, { remote, deviceId: "M", emptyCloud: "upload" });
    expect(report.published).toBe(true);
    expect(report.uploadedNotes).toBeGreaterThanOrEqual(1);
    expect(await remote.get("meta/pointer.json")).not.toBeNull();
    await db.close();
  }, 30_000);

  it("待上传随整轮和单条小记的落库结果更新，保留其它未上传项", async () => {
    const db = new SqlJsAsyncDb(await SqlJsDb.open());
    setBaselineFileForDbForTest(db, "sync-v3/pending-" + randomUUID());
    const remote = new MemoryRemote();
    const opts = { remote, deviceId: "M" };
    const key = targetKeyOf(settings)!;
    const sync = () => runMobileV3Sync(db, settings, opts);
    const pending = () => hasPendingUploads(db, key);
    try {
      await applyMobileSchema(db);
      await saveQuickNote(db, "q1", "First", []);
      expect(await pending()).toBe(true);
      await sync();
      expect(await pending()).toBe(false);

      await saveQuickNote(db, "q1", "First", []);
      expect(await pending()).toBe(false);

      const tag = await createQuickNoteTag(db, "Tag");
      expect(await pending()).toBe(true);
      await sync();
      expect(await pending()).toBe(false);

      await setQuickNoteTags(db, "q1", [tag.id], new Date(Date.now() + 10).toISOString());
      expect(await pending()).toBe(true);
      expect((await runMobileV3PushQuickNote(db, settings, "q1", opts)).status).toBe("pushed");
      expect(await pending()).toBe(false);

      await saveQuickNote(db, "q1", "Direct", []);
      await saveQuickNote(db, "q2", "Still waiting", []);
      expect((await runMobileV3PushQuickNote(db, settings, "q1", opts)).status).toBe("pushed");
      expect(await pending()).toBe(true);
      await sync();
      expect(await pending()).toBe(false);

      await createNote(db, "pending-tag-doc", "Doc", "body", null, new Map());
      await sync();
      await setNoteTags(db, "pending-tag-doc", [tag.id]);
      expect(await pending()).toBe(true);
      await sync();
      expect(await pending()).toBe(false);

      await deleteQuickNote(db, "q1");
      expect(await pending()).toBe(true);
      await sync();
      expect(await pending()).toBe(false);
      await purgeQuickNote(db, "q1", async () => {});
      expect(await pending()).toBe(true);
      await sync();
      expect(await pending()).toBe(false);
    } finally {
      await db.close();
    }
  }, 30_000);

  it("progressive 首拉：正文分块渐进落库后仍得到完整可读文档（真实 MobileDeviceStore）", async () => {
    const remote = new MemoryRemote();
    const src = new SqlJsAsyncDb(await SqlJsDb.open());
    await applyMobileSchema(src);
    await createNote(src, "s1", "Doc1", "body-1", null, new Map());
    await createNote(src, "s2", "Doc2", "body-2", null, new Map());
    await runMobileV3Sync(src, settings, { remote, deviceId: "A", emptyCloud: "upload" });
    await src.close();

    const dst = new SqlJsAsyncDb(await SqlJsDb.open());
    await applyMobileSchema(dst);
    await runMobileV3Sync(dst, settings, {
      remote, deviceId: "B", progressive: true,
      choice: { mode: "cloud-wins", targetKey: targetKeyOf(settings)! },
    });
    expect((await readNote(dst, "s1"))?.content).toBe("body-1");
    expect((await readNote(dst, "s2"))?.content).toBe("body-2");
    await dst.close();
  }, 30_000);

  it("旧弹窗目标拒绝时零远端请求；同目标已受理选择可续传并清除", async () => {
    const remote = new MemoryRemote();
    const src = new SqlJsAsyncDb(await SqlJsDb.open());
    const dst = new SqlJsAsyncDb(await SqlJsDb.open());
    const storage = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
      removeItem: (key: string) => storage.delete(key),
    });
    try {
      setBaselineFileForDbForTest(src, "sync-v3/test-" + randomUUID());
      setBaselineFileForDbForTest(dst, "sync-v3/test-" + randomUUID());
      await applyMobileSchema(src);
      await applyMobileSchema(dst);
      await createNote(src, "cloud-doc", "Cloud", "remote", null, new Map());
      await createNote(dst, "local-doc", "Local", "local", null, new Map());
      await runMobileV3Sync(src, settings, { remote, deviceId: "cloud" });

      const opts = { remote, deviceId: "local" };
      const targetKey = targetKeyOf(settings)!;
      const otherKey = targetKeyOf({ ...settings, prefix: "another" })!;
      const get = vi.spyOn(remote, "get");
      await expect(runMobileV3Sync(dst, settings, { ...opts, choice: { mode: "cloud-wins", targetKey: otherKey } }))
        .rejects.toThrow("同步目标已变更");
      expect(get).not.toHaveBeenCalled();
      expect(readPendingEncounter()).toBeUndefined();
      const prompt = await runMobileV3Sync(dst, settings, opts).catch((error: Error) => error);
      expect(prompt).toBeInstanceOf(Error);
      expect(parseEncounterFacts((prompt as Error).message)).toMatchObject({ targetKey, localNotes: 1, cloudNotes: 1 });

      const choice = { mode: "cloud-wins", targetKey } as const;
      get.mockRejectedValueOnce(new Error("connection interrupted"));
      await expect(runMobileV3Sync(dst, settings, { ...opts, choice })).rejects.toThrow("connection interrupted");
      expect(readPendingEncounter()).toEqual(choice);

      await runMobileV3Sync(dst, { ...settings, region: "signing-region-changed" }, opts);
      expect((await readNote(dst, "cloud-doc"))?.content).toBe("remote");
      const localRow = await dst.prepare("SELECT trashed_at FROM notes WHERE id='local-doc'").get();
      expect(localRow).toMatchObject({ trashed_at: expect.any(String) });
      expect(readPendingEncounter()).toBeUndefined();
    } finally {
      await src.close();
      await dst.close();
      vi.unstubAllGlobals();
    }
  }, 30_000);

});
