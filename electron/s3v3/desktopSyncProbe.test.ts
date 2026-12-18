import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { gzipSync } from "node:zlib";
import { afterEach, describe, expect, it } from "vitest";
import { probeRemoteAhead } from "./desktopSync.js";
import type { Store } from "../store.js";
import type { S3v3Remote } from "./ports.js";

const EPOCH = "00000000-0000-4000-8000-000000000000";
const H1 = "a".repeat(64);
const H2 = "b".repeat(64);
const H3 = "c".repeat(64);

const dirs: string[] = [];
afterEach(() => { for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true }); });

function pointer(generation: number, lake = H1, quick = H2) {
  return { v: 4, epoch: EPOCH, generation, lake: { commit: lake }, quickNotes: { commit: quick }, createdAt: "2026-12-17T00:00:00.000Z" };
}

function fakeStore(baseline: unknown | null, opts: { enabled?: boolean } = {}): Store {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "lake-probe-"));
  dirs.push(root);
  if (baseline) {
    fs.mkdirSync(path.join(root, "sync-v3"), { recursive: true });
    fs.writeFileSync(path.join(root, "sync-v3", "baseline.json.gz"), gzipSync(Buffer.from(JSON.stringify(baseline))));
  }
  return {
    rootPath: root,
    settingsRepository: {
      getSyncSettings: () => ({ enabled: opts.enabled ?? true, autoMode: "manual", autoIntervalMinutes: 15 }),
      getS3Settings: () => ({ endpoint: "https://example.com", region: "x", bucket: "b", prefix: "p", accessKeyId: "k", secretAccessKey: "s", forcePathStyle: false }),
    },
  } as unknown as Store;
}

function fakeRemote(bytes: Uint8Array | null | Error): S3v3Remote {
  return { get: async () => { if (bytes instanceof Error) throw bytes; return bytes; } } as unknown as S3v3Remote;
}

const enc = (p: unknown) => new TextEncoder().encode(JSON.stringify(p));

describe("261217 probeRemoteAhead：轻量探测云端是否有未拉取变更", () => {
  it("pointer.generation 比 baseline 新且 commit 变 ⇒ remoteAhead=true", async () => {
    const store = fakeStore({ epoch: EPOCH, generation: 79, lakeCommit: H1, quickNotesCommit: H2 });
    const r = await probeRemoteAhead(store, { remote: fakeRemote(enc(pointer(80, H3, H2))) });
    expect(r).toEqual({ remoteAhead: true, generation: 80, baselineGeneration: 79 });
  });
  it("generation/commits 全同 ⇒ false；generation 相同但 commit 变 ⇒ true", async () => {
    const store = fakeStore({ epoch: EPOCH, generation: 80, lakeCommit: H1, quickNotesCommit: H2 });
    expect((await probeRemoteAhead(store, { remote: fakeRemote(enc(pointer(80))) }))?.remoteAhead).toBe(false);
    expect((await probeRemoteAhead(store, { remote: fakeRemote(enc(pointer(80, H1, H3))) }))?.remoteAhead).toBe(true);
  });
  it("generation 空涨但双 commit 与 baseline 全同（no-op 发布）⇒ 不算云端有变更", async () => {
    const store = fakeStore({ epoch: EPOCH, generation: 86, lakeCommit: H1, quickNotesCommit: H2 });
    expect((await probeRemoteAhead(store, { remote: fakeRemote(enc(pointer(88, H1, H2))) })))
      .toEqual({ remoteAhead: false, generation: 88, baselineGeneration: 86 });
  });
  it("无 baseline / 无 pointer / 坏 pointer / 网络失败 / 关闭云同步 的边界", async () => {
    expect((await probeRemoteAhead(fakeStore(null), { remote: fakeRemote(enc(pointer(1))) }))?.remoteAhead).toBe(true);
    const store = fakeStore({ epoch: EPOCH, generation: 1, lakeCommit: H1, quickNotesCommit: H2 });
    expect((await probeRemoteAhead(store, { remote: fakeRemote(null) }))?.remoteAhead).toBe(false);
    expect(await probeRemoteAhead(store, { remote: fakeRemote(enc({ nope: true })) })).toBeNull();
    expect(await probeRemoteAhead(store, { remote: fakeRemote(new Error("net")) })).toBeNull();
    expect(await probeRemoteAhead(fakeStore(null, { enabled: false }), { remote: fakeRemote(enc(pointer(1))) })).toBeNull();
  });
});
