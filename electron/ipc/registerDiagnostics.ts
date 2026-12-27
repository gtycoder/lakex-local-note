/**
 * 本地诊断导出 IPC（261227）：白名单路径读日志尾部 → 组装隐私安全 JSON → 用户选路径保存。
 *
 * 隐私安全由 electron/localDiagnostics.ts 把关（不读笔记库、不含正文/密钥/token/路径/文件内容）；
 * 本文件只读 userData/logs 下的固定两个日志文件（主文件 + .old 轮转），不接受渲染层传路径。
 */
import fs from "node:fs";
import path from "node:path";
import type { IpcRegistrar } from "./registrar.js";
import { buildLocalDiagnosticsReport, type LocalDiagnosticsReport } from "../localDiagnostics.js";
import type { AppMetricLike, StartupPhase } from "../startupMetrics.js";
import { LOG_FILE_NAME, LOG_OLD_FILE_NAME } from "../logFileName.js";

/** 每个日志文件最多读取尾部 512KB（诊断只需最近摘要，避免把 10MB 整文件读进内存）。 */
export const DIAGNOSTICS_LOG_TAIL_BYTES = 512 * 1024;

export type DiagnosticsExportResult =
  | { ok: true; path: string }
  | { ok: false; canceled: true }
  | { ok: false; canceled?: false; error: string };

export interface DiagnosticsIpcDeps {
  appName: string;
  appVersion: string;
  packaged: boolean;
  runtime: { electron: string; chromium: string; node: string; platform: string; arch: string };
  deps: Record<string, string>;
  startupPhases: () => StartupPhase[];
  safeMode: () => { active: boolean; reason?: string } | null;
  userDataDir: string;
  documentsDir: () => string;
  showSaveDialog: (options: {
    title: string;
    defaultPath: string;
    filters: Array<{ name: string; extensions: string[] }>;
  }) => Promise<{ canceled: boolean; filePath?: string }>;
  /** 测试注入；默认 new Date()。 */
  now?: () => Date;
  /** 测试注入；默认 electron app.getAppMetrics()（由 ipcWiring 注入）。 */
  getAppMetrics?: () => readonly AppMetricLike[];
  /** 测试注入；默认 process.memoryUsage()。 */
  memoryUsage?: () => Pick<NodeJS.MemoryUsage, "heapUsed" | "heapTotal" | "rss" | "external" | "arrayBuffers">;
  /** 默认 userData/logs（测试可显式指定）。 */
  logDir?: string;
}

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

/** 默认保存文件名（本地时间；无敏感信息）。 */
export function defaultDiagnosticsFileName(now: Date): string {
  return "lakex-local-note-diagnostics-" + now.getFullYear() + pad2(now.getMonth() + 1) + pad2(now.getDate())
    + "-" + pad2(now.getHours()) + pad2(now.getMinutes()) + pad2(now.getSeconds()) + ".json";
}

/** 读取文件尾部（最多 maxBytes）；返回尾部文本与完整文件字节数。缺失/失败 = 空文本 + 0 字节。 */
export function readLogTail(filePath: string, maxBytes: number = DIAGNOSTICS_LOG_TAIL_BYTES): { text: string; bytes: number } {
  let size = 0;
  try {
    const stat = fs.statSync(filePath);
    if (!stat.isFile()) return { text: "", bytes: 0 };
    size = stat.size;
  } catch {
    return { text: "", bytes: 0 };
  }
  if (size <= 0) return { text: "", bytes: 0 };
  const length = Math.min(size, Math.max(0, Math.floor(maxBytes)));
  let fd: number | null = null;
  try {
    fd = fs.openSync(filePath, "r");
    const buffer = Buffer.alloc(length);
    let offset = 0;
    while (offset < length) {
      const read = fs.readSync(fd, buffer, offset, length - offset, size - length + offset);
      if (read <= 0) break;
      offset += read;
    }
    return { text: buffer.subarray(0, offset).toString("utf8"), bytes: size };
  } catch {
    return { text: "", bytes: size };
  } finally {
    if (fd !== null) { try { fs.closeSync(fd); } catch { /* 忽略关闭失败 */ } }
  }
}

/** 组装一份当前进程的诊断报告（供测试/诊断导出复用；不含任何笔记数据）。 */
export function collectLocalDiagnostics(deps: DiagnosticsIpcDeps, now: Date = deps.now?.() ?? new Date()): LocalDiagnosticsReport {
  const logDir = deps.logDir ?? path.join(deps.userDataDir, "logs");
  const mainLog = readLogTail(path.join(logDir, LOG_FILE_NAME));
  const oldLog = readLogTail(path.join(logDir, LOG_OLD_FILE_NAME));
  const memory = deps.memoryUsage?.() ?? process.memoryUsage();
  return buildLocalDiagnosticsReport({
    now,
    app: { name: deps.appName, version: deps.appVersion, packaged: deps.packaged },
    runtime: deps.runtime,
    deps: deps.deps,
    startup: { phases: deps.startupPhases(), safeMode: deps.safeMode() },
    metrics: deps.getAppMetrics?.() ?? [],
    memory: {
      heapUsedBytes: memory.heapUsed,
      heapTotalBytes: memory.heapTotal,
      rssBytes: memory.rss,
      externalBytes: memory.external,
      arrayBuffersBytes: memory.arrayBuffers,
    },
    logText: [oldLog.text, mainLog.text].filter((part) => part.trim().length > 0).join("\n"),
    logFiles: { mainBytes: mainLog.bytes, oldBytes: oldLog.bytes },
  });
}

export function registerDiagnosticsIpc(ipc: IpcRegistrar, deps: DiagnosticsIpcDeps): void {
  ipc.handle("export_local_diagnostics", async (): Promise<DiagnosticsExportResult> => {
    const now = deps.now?.() ?? new Date();
    const save = await deps.showSaveDialog({
      title: "导出本地诊断报告（不含笔记正文与密钥）",
      defaultPath: path.join(deps.documentsDir(), defaultDiagnosticsFileName(now)),
      filters: [{ name: "JSON 诊断报告", extensions: ["json"] }],
    });
    if (save.canceled || !save.filePath) return { ok: false, canceled: true };
    let filePath = save.filePath;
    if (!/\.json$/i.test(filePath)) filePath += ".json";
    const report = collectLocalDiagnostics(deps, now);
    const json = JSON.stringify(report, null, 2) + "\n";
    const tmpPath = filePath + ".tmp-" + process.pid + "-" + now.getTime();
    try {
      fs.writeFileSync(tmpPath, json, "utf8");
      fs.renameSync(tmpPath, filePath);
      return { ok: true, path: filePath };
    } catch (error) {
      try { fs.rmSync(tmpPath, { force: true }); } catch { /* 清理临时文件失败不覆盖原始错误 */ }
      return { ok: false, error: "保存诊断报告失败：" + (error instanceof Error ? error.message : String(error)) };
    }
  });
}
