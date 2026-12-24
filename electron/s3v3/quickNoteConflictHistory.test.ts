/**
 * 261224：小记冲突归档改历史快照（桌面端全链路）：
 * A/B 同改 → B 的本地版本写 quick_note_history（不再出现新 id 回收站条目）
 * → 同步记录 history_ref 指向快照 → restore_sync_conflict 同篇就地恢复 → 下轮上传收敛。
 */
import crypto from "node:crypto";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { gunzipSync, gzipSync } from "node:zlib";
import { S3v3SyncEngine } from "../../src/core/s3v3Engine.js";
import type { RemoteObjectInfo, S3v3Remote } from "../../src/core/s3v3Ports.js";
import { Store } from "../store.js";
import { QuickNotesStore } from "../quickNotes.js";
import { DesktopStoreDevice } from "./desktopStoreAdapter.js";
import { registerSyncConflictIpc } from "../ipc/registerSyncConflictIpc.js";

class MemoryRemote implements S3v3Remote {
  objects = new Map<string, { bytes: Uint8Array; gzip: boolean }>();
  async get(key: string) { const o = this.objects.get(key); if (!o) return null; return o.gzip ? new Uint8Array(gunzipSync(Buffer.from(o.bytes))) : o.bytes; }
  async put(key: string, bytes: Uint8Array, opts?: { gzip?: boolean }) { this.objects.set(key, opts?.gzip ? { bytes: new Uint8Array(gzipSync(Buffer.from(bytes))), gzip: true } : { bytes: new Uint8Array(bytes), gzip: false }); }
  async list(prefix: string): Promise<RemoteObjectInfo[]> { return [...this.objects.entries()].filter(([k]) => k.startsWith(prefix)).map(([key, o]) => ({ key, size: o.bytes.length })); }
  async deleteMany(keys: string[]) { for (const k of keys) this.objects.delete(k); }
  async deleteByPrefix(prefix: string) { const ks = [...this.objects.keys()].filter((k) => k.startsWith(prefix)); for (const k of ks) this.objects.delete(k); return ks.length; }
}

async function device(label: string) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "s3v3-quick-conflict-history-" + label + "-"));
  const store = new Store(root);
  store.bootstrap();
  const quick = new QuickNotesStore(root);
  const adapter = new DesktopStoreDevice(store, root, { quickNotes: quick, skipQuickNotesGuard: true });
  await adapter.init();
  return { root, store, quick, adapter };
}

describe("小记冲突 → 历史快照（桌面 A/B）", () => {
  it("不新建回收站条目；sync_conflicts.history_ref 指向快照；恢复后同 id 并上传收敛", async () => {
    const remote = new MemoryRemote();
    const a = await device("a");
    const b = await device("b");
    const q = a.quick.createQuickNote({ text: "base", draftId: crypto.randomUUID(), stagedImageIds: [] });
    const ea = new S3v3SyncEngine({ remote, device: a.adapter, deviceId: "A" });
    const eb = new S3v3SyncEngine({ remote, device: b.adapter, deviceId: "B" });
    await ea.sync({ firstEncounter: { mode: "smart" }, onEmptyCloud: "upload" });
    await eb.sync({ firstEncounter: { mode: "smart" } });

    b.quick.updateQuickNote(q.id, { text: "B-local", draftId: crypto.randomUUID(), stagedImageIds: [] });
    const bLocalHash = b.quick.readQuickNote(q.id).contentHash;
    a.quick.updateQuickNote(q.id, { text: "A-remote", draftId: crypto.randomUUID(), stagedImageIds: [] });
    await ea.sync({ firstEncounter: { mode: "smart" } });
    await eb.sync({ firstEncounter: { mode: "smart" } });

    expect(b.quick.readQuickNote(q.id).content.text).toBe("A-remote");
    const row = b.store.listSyncConflicts().items.find((item) => item.noteId === q.id && item.kind === "remote_wins");
    expect(row).toBeTruthy();
    expect(row!.historyRef).toMatch(/^\d+$/);
    const history = b.quick.listQuickNoteHistory(q.id);
    expect(history).toHaveLength(1);
    expect(history[0].id).toBe(Number(row!.historyRef));
    expect(history[0].contentHash).toBe(bLocalHash);
    expect(history[0].protectedUntil).not.toBeNull();
    // 旧行为：新建一条回收站条目。现在回收站为空。
    expect(b.quick.listQuickNoteTrash()).toHaveLength(0);

    const handlers = new Map<string, (...args: any[]) => any>();
    const ipc = {
      handle: (channel: string, fn: (...args: any[]) => any) => { handlers.set(channel, fn); },
      handleEvent: () => { /* not needed */ },
      registry: new Map(),
    } as never;
    registerSyncConflictIpc(ipc, { store: b.store, quickNotes: b.quick });
    const result = await handlers.get("restore_sync_conflict")!(row!.id);
    expect(result).toMatchObject({ ok: true, noteId: q.id, restoredFromHistory: true });
    expect(b.quick.readQuickNote(q.id).content.text).toBe("B-local");
    expect(b.quick.listQuickNotes().find((item) => item.id === q.id)?.syncState).toBe("local");

    // 恢复 = local-wins：下一轮上传，A 能拿到 B 本地版（不会又判冲突）。
    await eb.sync({ firstEncounter: { mode: "smart" } });
    await ea.sync({ firstEncounter: { mode: "smart" } });
    expect(a.quick.readQuickNote(q.id).content.text).toBe("B-local");
  }, 120_000);
});
