/**
 * 移动端真实行内 hash 路径的全量拉取故障注入（261227 follow-up）：
 * MobileDeviceStore（SQLite 行内 content_hash + BodyStore staging）遇到 pullAll 正文 GET 失败时，
 * 不能按远端索引写 state / baseline；必须留下 pendingPullAll 并让下一轮自动重试收敛。
 * 覆盖：已有文档改版、新文档、小记改版（progressive 部分落库也开）。
 */
import path from "node:path";
import { randomUUID } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
vi.mock("sql.js/dist/sql-wasm.wasm?url", () => ({ default: path.join(process.cwd(), "node_modules/sql.js/dist/sql-wasm.wasm") }));
import { gunzipSync, gzipSync } from "node:zlib";
import { SqlJsAsyncDb, SqlJsDb } from "../data/sqliteDbWeb.js";
import { applyMobileSchema } from "../data/schema.js";
import { setBaselineFileForDbForTest } from "../data/v3BaselineFile.js";
import { createNote, readNote, saveNote } from "../data/noteRepository.js";
import { readQuickNote, saveQuickNote } from "../data/quickNotesRepository.js";
import { loadSyncBaseline } from "../data/v3StateRepository.js";
import { runMobileV3Sync } from "./sync.js";
import { bodyKey, indexKey, lakeBodyKey, S3V3_POINTER_KEY } from "../../core/s3v3/protocol/s3v3Keys.js";
import { parseLakeIndexBytes, type LakeIndex } from "../../core/s3v3/protocol/s3v3Index.js";
import { sha256Hex } from "../../core/syncUtils.js";
import type { RemoteObjectInfo, S3v3Remote } from "../../core/s3v3Ports.js";

class MemoryRemote implements S3v3Remote {
  objects = new Map<string, { bytes: Uint8Array; gzip: boolean }>();
  async get(key: string) { const o = this.objects.get(key); if (!o) return null; return o.gzip ? new Uint8Array(gunzipSync(Buffer.from(o.bytes))) : o.bytes; }
  async put(key: string, bytes: Uint8Array, opts?: { gzip?: boolean }) {
    this.objects.set(key, opts?.gzip
      ? { bytes: new Uint8Array(gzipSync(Buffer.from(bytes), { level: 9 })), gzip: true }
      : { bytes: new Uint8Array(bytes), gzip: false });
  }
  async list(prefix: string): Promise<RemoteObjectInfo[]> {
    return [...this.objects.entries()].filter(([k]) => k.startsWith(prefix))
      .map(([key, o]) => ({ key, size: o.bytes.length, lastModified: 0 }))
      .sort((a, b) => (a.key < b.key ? -1 : 1));
  }
  async deleteMany(keys: string[]) { for (const k of keys) this.objects.delete(k); }
  async deleteByPrefix(prefix: string) { const ks = [...this.objects.keys()].filter((k) => k.startsWith(prefix)); for (const k of ks) this.objects.delete(k); return ks.length; }
}

/** 一次性 GET 故障（按 key 精确匹配）；其余操作透传。 */
class FailGetRemote implements S3v3Remote {
  private armed: Array<{ key: string; message: string; remaining: number }> = [];
  readonly fired: string[] = [];
  constructor(private readonly inner: MemoryRemote) {}
  failNextGet(key: string, message: string): void { this.armed.push({ key, message, remaining: 1 }); }
  async get(key: string) {
    const hit = this.armed.find((item) => item.key === key && item.remaining > 0);
    if (hit) { hit.remaining -= 1; this.fired.push(key); throw new Error(hit.message + ": " + key); }
    return await this.inner.get(key);
  }
  put(key: string, bytes: Uint8Array, opts?: { gzip?: boolean }) { return this.inner.put(key, bytes, opts); }
  list(prefix: string) { return this.inner.list(prefix); }
  deleteMany(keys: string[]) { return this.inner.deleteMany(keys); }
  deleteByPrefix(prefix: string) { return this.inner.deleteByPrefix(prefix); }
}

const settings = { endpoint: "https://example.com", region: "cn-north-1", bucket: "b", accessKeyId: "a", secretAccessKey: "s", prefix: "p" };
const enc = (text: string) => new TextEncoder().encode(text);
const H = (text: string) => sha256Hex(enc(text));

async function pointerOf(remote: S3v3Remote) {
  const bytes = await remote.get(S3V3_POINTER_KEY);
  if (!bytes) throw new Error("test: pointer missing");
  return JSON.parse(new TextDecoder().decode(bytes)) as { epoch: string; generation: number; lake: { commit: string }; quickNotes: { commit: string } };
}

async function remoteLakeOf(remote: S3v3Remote): Promise<LakeIndex> {
  const pointer = await pointerOf(remote);
  const bytes = await remote.get(indexKey("lake", pointer.lake.commit));
  if (!bytes) throw new Error("test: lake index missing");
  return parseLakeIndexBytes(bytes).index;
}

function noteIn(index: LakeIndex, id: string) {
  const entry = index.notes.find((note) => note.id === id);
  if (!entry) throw new Error("test: note missing in index: " + id);
  return entry;
}

describe("移动端行内 hash：pullAll 正文 GET 失败 → pendingPullAll → 下一轮自动重试收敛", () => {
  it("已有文档/新文档/小记全部重试成功，云端 v2 不被回滚", async () => {
    const inner = new MemoryRemote();
    const remote = new FailGetRemote(inner);
    const a = new SqlJsAsyncDb(await SqlJsDb.open());
    const b = new SqlJsAsyncDb(await SqlJsDb.open());
    const fileA = "sync-v3/mobile-pullall-a-" + randomUUID();
    const fileB = "sync-v3/mobile-pullall-b-" + randomUUID();
    setBaselineFileForDbForTest(a, fileA);
    setBaselineFileForDbForTest(b, fileB);
    try {
      await applyMobileSchema(a);
      await applyMobileSchema(b);
      // A 首传：keep + n1(v1) + 小记 q1(v1)。
      await createNote(a, "keep", "Keep", "k1", null, new Map());
      await createNote(a, "n1", "Doc1", "v1", null, new Map());
      await saveQuickNote(a, "q1", "q1-v1");
      await runMobileV3Sync(a, settings, { remote, deviceId: "M-A", emptyCloud: "upload" });
      const gen1 = (await pointerOf(remote)).generation;
      expect(gen1).toBe(1);

      // A 发布：n1 改版 + 新文档 n2 + 小记 q1 改版。
      await saveNote(a, "n1", "Doc1", "v2", null, new Map());
      await createNote(a, "n2", "Doc2", "n2-v1", null, new Map());
      await saveQuickNote(a, "q1", "q1-v2");
      await runMobileV3Sync(a, settings, { remote, deviceId: "M-A" });
      const pointerBefore = await pointerOf(remote);
      expect(pointerBefore.generation).toBe(gen1 + 1);
      const n1Key = lakeBodyKey("n1", H("v2"));
      const n2Key = lakeBodyKey("n2", H("n2-v1"));
      // 小记正文是 Lake JSON 包（不是纯文本），contentHash 以 A 的已发布基线为准。
      const q1Hash = (await loadSyncBaseline(a, fileA))!.quickNotes.items.find((item) => item.id === "q1")!.contentHash;
      const q1Key = bodyKey("quickNotes", "q1", q1Hash);

      // B 是全新空库（无 state/baseline）：走 pullAll；正文字节 GET 一次性失败（按 production 路径开 progressive）。
      remote.failNextGet(n1Key, "injected mobile n1 get failure");
      remote.failNextGet(n2Key, "injected mobile n2 get failure");
      remote.failNextGet(q1Key, "injected mobile q1 get failure");
      const failed = await runMobileV3Sync(b, settings, { remote, deviceId: "M-B", progressive: true });
      expect(remote.fired).toEqual(expect.arrayContaining([n1Key, n2Key, q1Key]));
      expect(failed.published).toBe(false);
      expect(failed.warningDetails.some((w) => w.kind === "remote_incomplete" && w.noteId === "n1")).toBe(true);
      expect(failed.warningDetails.some((w) => w.kind === "remote_incomplete" && w.noteId === "n2")).toBe(true);
      expect(failed.warningDetails.some((w) => w.kind === "remote_incomplete" && w.noteId === "q1")).toBe(true);

      // 失败的 pullAll 不写半成品状态：失败的已有/新文档/小记都不进本地；只留 pendingPullAll 占位基线。
      expect(await readNote(b, "n1")).toBeNull();
      expect(await readNote(b, "n2")).toBeNull();
      expect(await readQuickNote(b, "q1")).toBeNull();
      // progressive 已成功落库的 keep 可以保留（它已从云端完整读到）；失败项不得冒充已应用。
      expect((await readNote(b, "keep"))?.content).toBe("k1");
      const pending = await loadSyncBaseline(b, fileB);
      expect(pending?.pendingPullAll).toBe(true);
      expect(pending?.generation).toBeLessThan(pointerBefore.generation);
      // pullAll 只拉不推：云端 pointer/索引保持 v2。
      expect((await pointerOf(remote)).generation).toBe(pointerBefore.generation);
      expect(noteIn(await remoteLakeOf(remote), "n1").contentHash).toBe(H("v2"));
      expect(noteIn(await remoteLakeOf(remote), "n2").contentHash).toBe(H("n2-v1"));

      // 清故障后下一轮自动重跑 pullAll（pendingPullAll 分支），全部落地并收敛。
      const retried = await runMobileV3Sync(b, settings, { remote, deviceId: "M-B", progressive: true });
      expect(retried.generation).toBe(pointerBefore.generation);
      expect(retried.warningDetails.some((w) => w.noteId === "n1" || w.noteId === "n2" || w.noteId === "q1")).toBe(false);
      expect((await readNote(b, "n1"))?.content).toBe("v2");
      expect((await readNote(b, "n2"))?.content).toBe("n2-v1");
      expect((await readNote(b, "keep"))?.content).toBe("k1");
      expect((await readQuickNote(b, "q1"))?.content.text).toBe("q1-v2");
      const finalBaseline = await loadSyncBaseline(b, fileB);
      expect(finalBaseline?.pendingPullAll).toBeUndefined();
      expect(finalBaseline?.generation).toBe(pointerBefore.generation);
      expect(finalBaseline?.lakeCommit).toBe(pointerBefore.lake.commit);
      expect(finalBaseline?.quickNotesCommit).toBe(pointerBefore.quickNotes.commit);
      expect(noteIn(finalBaseline!.lake, "n1").contentHash).toBe(H("v2"));
      expect(noteIn(finalBaseline!.lake, "n2").contentHash).toBe(H("n2-v1"));
      expect(finalBaseline!.quickNotes.items.find((item) => item.id === "q1")!.contentHash).toBe(q1Hash);

      // 收敛后空跑：不发布、同代、云端保持 v2。
      const idle = await runMobileV3Sync(b, settings, { remote, deviceId: "M-B" });
      expect(idle.published).toBe(false);
      expect(idle.generation).toBe(pointerBefore.generation);
      expect((await pointerOf(remote)).generation).toBe(pointerBefore.generation);
      expect(noteIn(await remoteLakeOf(remote), "n1").contentHash).toBe(H("v2"));
    } finally {
      await a.close();
      await b.close();
    }
  }, 60_000);
});
