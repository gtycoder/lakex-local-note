import { afterEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import { gzipSync } from "node:zlib";
import os from "node:os";
import path from "node:path";
import Database from "better-sqlite3";
import type { IpcRegistrar } from "../ipc/registrar.js";
import type { PortableExportAvailability, PortableExportProgress } from "../../src/core/portable/portableFormat.js";
import { cancelTrackedTask } from "../ipc/taskRegistry.js";

vi.mock("electron", () => ({ dialog: { showOpenDialog: vi.fn() } }));

const { registerPortableIpc } = await import("../ipc/registerPortable.js");

const tempDirs: string[] = [];

function tempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) fs.rmSync(tempDirs.pop()!, { recursive: true, force: true });
});

type Handler = (...args: unknown[]) => unknown | Promise<unknown>;

function makeIpc(): { ipc: IpcRegistrar; call: (channel: string, ...args: unknown[]) => Promise<unknown> } {
  const handlers = new Map<string, Handler>();
  const ipc = {
    handle: (channel: string, handler: Handler) => { handlers.set(channel, handler); },
    handleEvent: (channel: string, handler: Handler) => { handlers.set(channel, handler); },
    registry: new Map<string, Handler>(),
  } as unknown as IpcRegistrar;
  return {
    ipc,
    call: async (channel: string, ...args: unknown[]) => {
      const handler = handlers.get(channel);
      if (!handler) throw new Error("未注册通道：" + channel);
      return handler(...args);
    },
  };
}

function makeWorkspace(): string {
  const root = tempDir("lakex-portable-ipc-ws-");
  fs.mkdirSync(path.join(root, "notes"), { recursive: true });
  fs.writeFileSync(path.join(root, "notes", "n1.lake"), "note");
  fs.mkdirSync(path.join(root, "sync-v3"), { recursive: true });
  fs.writeFileSync(path.join(root, "sync-v3", "baseline.json.gz"), gzipSync(Buffer.from(JSON.stringify({
    epoch: "e", generation: 1, lakeCommit: "lc", quickNotesCommit: "qc", lake: {}, quickNotes: {},
  }))));
  return root;
}

function makeSnapshot(targetRoot: string): void {
  fs.mkdirSync(path.join(targetRoot, "quick-notes"), { recursive: true });
  // 真 SQLite 空库（导出会对快照库清历史索引行，假字节会 "file is not a database"）
  new Database(path.join(targetRoot, "metadata.sqlite3")).close();
  new Database(path.join(targetRoot, "quick-notes", "metadata.sqlite3")).close();
}

const AVAILABLE: PortableExportAvailability = { available: true };
const OFFLINE_CLOUD = { active: false, lastSyncedAt: null };

describe("portable IPC（入口门禁 + 导出）", () => {
  it("status 返回离线可用状态；未选目录时 run 拒绝且不执行导出", async () => {
    const workspace = makeWorkspace();
    const target = tempDir("lakex-portable-ipc-out-");
    const { ipc, call } = makeIpc();
    let snapshots = 0;
    registerPortableIpc(ipc, {
      workspaceRoot: () => workspace,
      stagingParent: () => path.join(workspace, "..", "portable-import"),
      appVersion: () => "1.0.4",
      enqueueMaintenance: (task) => task(),
      snapshotDatabases: (root) => { snapshots += 1; makeSnapshot(root); },
      availability: () => AVAILABLE,
      cloudState: () => OFFLINE_CLOUD,
      counts: () => ({ folders: 0, quickNotes: 0, tags: 0 }),
      pickDirectory: async () => target,
    });
    const status = await call("portable_export_status") as { availability: PortableExportAvailability; lastExport: unknown; cloudActive: boolean };
    expect(status.availability).toEqual(AVAILABLE);
    expect(status.cloudActive).toBe(false);
    expect(status.lastExport).toBeNull();

    await expect(call("portable_export_run")).rejects.toThrow("请先选择导出目录");
    expect(snapshots).toBe(0);
  });

  it("选择目录后成功导出：结果写入 status.lastExport，进度事件有广播", async () => {
    const workspace = makeWorkspace();
    const target = tempDir("lakex-portable-ipc-out-");
    const progress: PortableExportProgress[] = [];
    const { ipc, call } = makeIpc();
    registerPortableIpc(ipc, {
      workspaceRoot: () => workspace,
      stagingParent: () => path.join(workspace, "..", "portable-import"),
      appVersion: () => "1.0.4",
      enqueueMaintenance: (task) => task(),
      snapshotDatabases: makeSnapshot,
      availability: () => AVAILABLE,
      cloudState: () => OFFLINE_CLOUD,
      counts: () => ({ folders: 1, quickNotes: 0, tags: 0 }),
      pickDirectory: async () => target,
      broadcastProgress: (event) => progress.push(event),
      now: () => new Date("2026-11-09T12:00:00Z"),
    });
    await expect(call("portable_export_pick_dir")).resolves.toBe(target);
    const result = await call("portable_export_run") as { path: string; bytes: number; entries: number };
    expect(fs.existsSync(result.path)).toBe(true);
    expect(result.entries).toBeGreaterThanOrEqual(4); // manifest + 2 DB + baseline + notes
    expect(progress.length).toBeGreaterThan(0);
    const status = await call("portable_export_status") as { lastExport: { path: string; bytes: number; exportedAt: string } | null };
    expect(status.lastExport?.path).toBe(result.path);
    expect(status.lastExport?.bytes).toBe(result.bytes);
    expect(status.lastExport?.exportedAt).toBe("2026-11-09T12:00:00.000Z");
  });

  it("云同步启用：run 前强制 beforeExport，失败则不导出", async () => {
    const workspace = makeWorkspace();
    const target = tempDir("lakex-portable-ipc-out-");
    const { ipc, call } = makeIpc();
    let syncAttempts = 0;
    let snapshots = 0;
    registerPortableIpc(ipc, {
      workspaceRoot: () => workspace,
      stagingParent: () => path.join(workspace, "..", "portable-import"),
      appVersion: () => "1.0.4",
      enqueueMaintenance: (task) => task(),
      snapshotDatabases: (root) => { snapshots += 1; makeSnapshot(root); },
      availability: () => AVAILABLE,
      cloudState: () => ({ active: true, lastSyncedAt: "2026-11-09T00:00:00Z" }),
      beforeExport: async () => { syncAttempts += 1; throw new Error("网络不可用"); },
      counts: () => ({ folders: 1, quickNotes: 0, tags: 0 }),
      pickDirectory: async () => target,
    });
    await expect(call("portable_export_pick_dir")).resolves.toBe(target);
    await expect(call("portable_export_run")).rejects.toThrow("导出前同步失败：网络不可用");
    expect(syncAttempts).toBe(1);
    expect(snapshots).toBe(0);
    expect(fs.readdirSync(target)).toEqual([]);
  });

  it("取消选择目录 ⇒ null，不留下导出状态", async () => {
    const workspace = makeWorkspace();
    const { ipc, call } = makeIpc();
    registerPortableIpc(ipc, {
      workspaceRoot: () => workspace,
      stagingParent: () => path.join(workspace, "..", "portable-import"),
      appVersion: () => "1.0.4",
      enqueueMaintenance: (task) => task(),
      snapshotDatabases: makeSnapshot,
      availability: () => AVAILABLE,
      cloudState: () => OFFLINE_CLOUD,
      counts: () => ({ folders: 0, quickNotes: 0, tags: 0 }),
      pickDirectory: async () => null,
    });
    await expect(call("portable_export_pick_dir")).resolves.toBeNull();
    await expect(call("portable_export_run")).rejects.toThrow("请先选择导出目录");
  });

  it("taskId + cancel_task：在安全点中止导出，不留半成品；之后可重新运行", async () => {
    const workspace = makeWorkspace();
    const target = tempDir("lakex-portable-ipc-cancel-");
    const { ipc, call } = makeIpc();
    let cancelArmed = true;
    registerPortableIpc(ipc, {
      workspaceRoot: () => workspace,
      stagingParent: () => path.join(workspace, "..", "portable-import"),
      appVersion: () => "1.0.4",
      enqueueMaintenance: (task) => task(),
      snapshotDatabases: makeSnapshot,
      availability: () => AVAILABLE,
      cloudState: () => OFFLINE_CLOUD,
      counts: () => ({ folders: 0, quickNotes: 0, tags: 0 }),
      pickDirectory: async () => target,
      now: () => new Date("2026-11-09T12:00:00Z"),
      broadcastProgress: (progress) => {
        if (cancelArmed && progress.phase === "snapshot") { cancelArmed = false; cancelTrackedTask("export-cancel-1"); }
      },
    });
    await call("portable_export_pick_dir");
    await expect(call("portable_export_run", "export-cancel-1")).rejects.toMatchObject({ name: "AbortError" });
    expect(fs.readdirSync(target)).toEqual([]);
    expect((await call("portable_export_status") as { lastExport: unknown }).lastExport).toBeNull();
    // 取消后 running 复位：再次导出成功（同时间戳 → 首个文件名）
    const result = await call("portable_export_run", "export-cancel-2") as { path: string };
    expect(fs.existsSync(result.path)).toBe(true);
    expect(path.basename(result.path)).toBe("lakex-portable-2026-11-09-12-00-00.zip.lln");
  });

  it("portable_import_run 先入维护队列：队列未放行时不执行导入", async () => {
    const workspace = makeWorkspace();
    const { ipc, call } = makeIpc();
    let queued = 0;
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    let settled = false;
    registerPortableIpc(ipc, {
      workspaceRoot: () => workspace,
      stagingParent: () => path.join(workspace, "..", "portable-import"),
      appVersion: () => "1.0.4",
      enqueueMaintenance: <T>(task: () => Promise<T>) => {
        queued += 1;
        return gate.then(task);
      },
      snapshotDatabases: makeSnapshot,
      availability: () => AVAILABLE,
      cloudState: () => OFFLINE_CLOUD,
      counts: () => ({ folders: 0, quickNotes: 0, tags: 0 }),
      pickPackageFile: async () => path.join(workspace, "missing.zip.lln"),
    });
    await expect(call("portable_import_pick_file")).resolves.toContain("missing.zip.lln");
    const pending = call("portable_import_run");
    pending.then(() => { settled = true; }, () => { settled = true; });
    expect(queued).toBe(1);
    await Promise.resolve();
    expect(settled).toBe(false);
    release();
    await expect(pending).rejects.toThrow("便携包导入失败");
  });
});
