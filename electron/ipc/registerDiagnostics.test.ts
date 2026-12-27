import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { IpcRegistrar } from "./registrar.js";
import {
  collectLocalDiagnostics,
  defaultDiagnosticsFileName,
  readLogTail,
  registerDiagnosticsIpc,
  type DiagnosticsIpcDeps,
} from "./registerDiagnostics.js";
import { LOG_FILE_NAME, LOG_OLD_FILE_NAME } from "../logFileName.js";

type Handler = (...args: unknown[]) => unknown;
const dirs: string[] = [];

function tempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lake-diag-ipc-"));
  dirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of dirs.splice(0)) { try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* ignore */ } }
});

function harness(depsOverrides: Partial<DiagnosticsIpcDeps> = {}) {
  const handlers = new Map<string, Handler>();
  const ipc = {
    handle: (channel: string, handler: Handler) => { handlers.set(channel, handler); },
    handleEvent: (channel: string, handler: Handler) => { handlers.set(channel, handler); },
    registry: new Map(),
  } as unknown as IpcRegistrar;
  const userDataDir = tempDir();
  const docsDir = tempDir();
  const deps: DiagnosticsIpcDeps = {
    appName: "lakex-local-note-electron",
    appVersion: "2.1.13",
    packaged: true,
    runtime: { electron: "45.7.0", chromium: "140.0.0", node: "24.0.0", platform: "darwin", arch: "arm64" },
    deps: { "better-sqlite3": "^13.2.0", electron: "^45.7.0" },
    startupPhases: () => [{ name: "store-open", sinceStartMs: 50, deltaMs: 50 }],
    safeMode: () => ({ active: false }),
    userDataDir,
    documentsDir: () => docsDir,
    showSaveDialog: async () => ({ canceled: true }),
    now: () => new Date("2026-12-27T10:00:00.000Z"),
    getAppMetrics: () => [{ pid: 1, type: "Browser", memory: { workingSetSize: 1024 * 100, peakWorkingSetSize: 1024 * 120 } }],
    memoryUsage: () => ({ heapUsed: 100, heapTotal: 200, rss: 300, external: 400, arrayBuffers: 500 }),
    ...depsOverrides,
  };
  registerDiagnosticsIpc(ipc, deps);
  return {
    userDataDir, docsDir, deps,
    call: () => handlers.get("export_local_diagnostics")!(),
  };
}

describe("export_local_diagnostics：本地诊断导出", () => {
  it("保存 JSON：脱敏正文/密钥，含启动/内存/日志摘要；自动补 .json 后缀", async () => {
    const docs = tempDir();
    const target = path.join(docs, "report");
    const h = harness({ showSaveDialog: async () => ({ canceled: false, filePath: target }) });
    const logsDir = path.join(h.userDataDir, "logs");
    fs.mkdirSync(logsDir, { recursive: true });
    fs.writeFileSync(path.join(logsDir, LOG_FILE_NAME), [
      "[2026-12-27 18:00:00.000] [info]  (boot) [perf] boot.ready 123ms",
      "[2026-12-27 18:00:01.000] [info]  (renderer) 私密笔记正文不可泄露",
      "[2026-12-27 18:00:02.000] [warn]  (app) [security] apiKey=sk-live-ABCDEF1234567890abcdef",
    ].join("\n"));
    fs.writeFileSync(path.join(logsDir, LOG_OLD_FILE_NAME), "[2026-12-26 10:00:00.000] [info] (boot) [boot] old line\n");
    const result = await h.call() as { ok: true; path: string };
    expect(result).toEqual({ ok: true, path: target + ".json" });
    const json = fs.readFileSync(target + ".json", "utf8");
    const report = JSON.parse(json) as Record<string, any>;
    expect(report.schemaVersion).toBe(1);
    expect(report.app).toEqual({ name: "lakex-local-note-electron", version: "2.1.13", packaged: true });
    expect(report.startup.phases).toEqual([{ name: "store-open", sinceStartMs: 50, deltaMs: 50 }]);
    expect(report.memory.processSummary.processCount).toBe(1);
    expect(report.memory.v8).toEqual({ heapUsedBytes: 100, heapTotalBytes: 200, rssBytes: 300, externalBytes: 400, arrayBuffersBytes: 500 });
    expect(report.logs.files.mainBytes).toBeGreaterThan(0);
    expect(report.logs.files.oldBytes).toBeGreaterThan(0);
    expect(report.logs.summary.recent.map((entry: { message: string }) => entry.message)).toEqual([
      "[boot] old line",
      "[perf] boot.ready 123ms",
      "[security] apiKey=<redacted>",
    ]);
    expect(report.logs.summary.omittedLines).toBe(1);
    expect(json).not.toContain("私密笔记正文");
    expect(json).not.toContain("sk-live-ABCDEF");
    expect(json).not.toContain(h.userDataDir);
    expect(json).not.toContain(docs);
  });

  it("用户取消不写文件；缺失日志目录也能导出（字节 0）", async () => {
    const canceled = harness({ showSaveDialog: async () => ({ canceled: true }) });
    await expect(canceled.call()).resolves.toEqual({ ok: false, canceled: true });
    const docs = tempDir();
    const target = path.join(docs, "empty.json");
    const h = harness({ showSaveDialog: async () => ({ canceled: false, filePath: target }) });
    await expect(h.call()).resolves.toEqual({ ok: true, path: target });
    const report = JSON.parse(fs.readFileSync(target, "utf8")) as Record<string, any>;
    expect(report.logs.files).toEqual({ mainBytes: 0, oldBytes: 0 });
    expect(report.logs.summary.totalLines).toBe(0);
  });

  it("写盘失败返回可读错误且不留临时文件", async () => {
    const docs = tempDir();
    const target = path.join(docs, "missing-dir", "report.json");
    const h = harness({ showSaveDialog: async () => ({ canceled: false, filePath: target }) });
    const result = await h.call() as { ok: false; error?: string; canceled?: boolean };
    expect(result.ok).toBe(false);
    expect(result.error ?? "").toContain("保存诊断报告失败");
    expect(fs.existsSync(target)).toBe(false);
  });

  it("collectLocalDiagnostics 直接调用不抛，字段齐全", () => {
    const h = harness();
    const report = collectLocalDiagnostics(h.deps);
    expect(report.kind).toBe("lakex-local-note-diagnostics");
    expect(report.redaction.excludes).toContain("secrets");
  });
});

describe("日志尾部读取与默认文件名", () => {
  it("只读尾部 maxBytes，同时回报完整文件字节数", () => {
    const dir = tempDir();
    const file = path.join(dir, "big.log");
    const body = "a".repeat(5000) + "TAIL-END";
    fs.writeFileSync(file, body);
    const tail = readLogTail(file, 64);
    expect(tail.text).toBe(body.slice(-64));
    expect(tail.bytes).toBe(Buffer.byteLength(body));
    expect(readLogTail(path.join(dir, "missing.log"))).toEqual({ text: "", bytes: 0 });
  });

  it("默认文件名含本地时间戳且无敏感信息", () => {
    const name = defaultDiagnosticsFileName(new Date(2026, 11, 27, 9, 5, 3));
    expect(name).toBe("lakex-local-note-diagnostics-20261227-090503.json");
    expect(name).not.toMatch(/[/\\:]/);
  });
});
