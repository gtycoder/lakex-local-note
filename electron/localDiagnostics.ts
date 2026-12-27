/**
 * 本地诊断报告（261227）：隐私安全的可导出快照——版本/平台/启动阶段/进程内存/最近日志摘要。
 *
 * 隐私红线（与 docs/LOGGING.md 一致）：
 * - 绝不包含笔记正文、笔记标题、文件内容、密钥、token、S3 凭据、剪贴板原文、用户绝对路径；
 * - 日志只收**主进程结构化诊断前缀**（[perf]/[boot]/[security]/[ipc]…），其余行只计数不收录文本；
 * - 收录的日志行先脱敏（密钥/token/URL 参数/Bearer/LLN1 迁移码/data URL/长随机串/用户目录）再截断；
 * - 本模块不 import electron，纯函数可单测（日志读取/落盘在 electron/ipc/registerDiagnostics.ts）。
 */
import type { StartupPhase, ProcessMemorySummary, AppMetricLike } from "./startupMetrics.js";
import { summarizeAppMetrics } from "./startupMetrics.js";

/** 允许进入报告日志摘要的消息前缀（主进程结构化诊断日志；renderer 自由文本一律不收录）。 */
export const SAFE_DIAGNOSTIC_LOG_PREFIXES: readonly string[] = [
  "[perf]", "[start]", "[boot]", "[crash]", "[security]", "[ipc]",
  "[heap]", "[mem]", "[quit]", "[ports]", "[asset-server]", "[test-hook]",
];

export interface RecentDiagnosticLogEntry {
  at: string;
  level: string;
  scope: string;
  message: string;
}

export interface RecentLogSummary {
  totalLines: number;
  parsedLines: number;
  levels: Record<string, number>;
  scopes: Record<string, number>;
  /** 只含白名单前缀 + 脱敏 + 截断后的最近日志（新的在后）。 */
  recent: RecentDiagnosticLogEntry[];
  /** 未进入 recent 的非结构化/非白名单行数（只计数，不含文本）。 */
  omittedLines: number;
  redacted: true;
  maxRecent: number;
  maxMessageChars: number;
}

export interface LocalDiagnosticsInput {
  now?: Date;
  app: { name: string; version: string; packaged: boolean };
  runtime: { electron: string; chromium: string; node: string; platform: string; arch: string };
  deps?: Record<string, string>;
  startup: {
    phases: StartupPhase[];
    safeMode?: { active: boolean; reason?: string } | null;
  };
  metrics: readonly AppMetricLike[];
  memory: {
    heapUsedBytes: number;
    heapTotalBytes: number;
    rssBytes: number;
    externalBytes: number;
    arrayBuffersBytes: number;
  };
  logText: string;
  logFiles: { mainBytes: number; oldBytes: number };
  logSummaryLimits?: { maxRecent?: number; maxMessageChars?: number };
}

export interface LocalDiagnosticsReport {
  schemaVersion: 1;
  kind: "lakex-local-note-diagnostics";
  generatedAt: string;
  app: { name: string; version: string; packaged: boolean };
  runtime: { electron: string; chromium: string; node: string; platform: string; arch: string };
  deps: Record<string, string>;
  startup: {
    phases: StartupPhase[];
    safeMode: { active: boolean; reason?: string };
  };
  memory: {
    processSummary: ProcessMemorySummary;
    v8: { heapUsedBytes: number; heapTotalBytes: number; rssBytes: number; externalBytes: number; arrayBuffersBytes: number };
  };
  logs: {
    files: { mainBytes: number; oldBytes: number };
    summary: RecentLogSummary;
  };
  redaction: {
    excludes: string[];
    logPrefixAllowlist: string[];
  };
}

function nonNegativeInt(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? Math.round(value) : 0;
}

/** 脱敏单个日志文本：密钥/token/URL 参数/Bearer/迁移码/data URL/长随机串/用户目录。 */
export function redactDiagnosticText(input: string): string {
  let text = String(input);
  text = text.replace(/data:[a-z0-9.+-]+\/[a-z0-9.+-]+;base64,[A-Za-z0-9+/=]+/gi, "data:<omitted>");
  text = text.replace(/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]+/gi, "$1 <redacted>");
  text = text.replace(/\bsk-[A-Za-z0-9_-]{6,}\b/g, "sk-<redacted>");
  text = text.replace(/\bLLN1\.[A-Za-z0-9+/=_-]+/g, "LLN1.<redacted>");
  text = text.replace(
    /(["']?(?:api[_-]?key|access[_-]?key(?:[_-]?id)?|secret(?:[_-]?key)?|client[_-]?secret|token|password|passwd|authorization|x-lake-token|lake_web_token|cookie|set-cookie|session[_-]?id|signature|credentials?)["']?\s*[=:]\s*)("[^"]*"|'[^']*'|[^\s,;&]+)/gi,
    "$1<redacted>",
  );
  text = text.replace(/([?&](?:token|access_token|refresh_token|signature|sig|X-Amz-Signature|X-Amz-Credential|X-Amz-Security-Token)=)[^&\s]+/gi, "$1<redacted>");
  // 长混合随机串（base64/hex 密钥形态）：32+ 位且同时含大/小写与数字才脱（保留 sha256 等纯小写摘要）。
  text = text.replace(/[A-Za-z0-9+/_-]{32,}={0,2}/g, (match) => {
    if (!/[A-Z]/.test(match) || !/[a-z]/.test(match) || !/\d/.test(match)) return match;
    return "<redacted>";
  });
  text = text.replace(/(\/Users\/|\/home\/)[^/\s"'`]+/g, "$1<user>");
  text = text.replace(/([A-Za-z]:\\Users\\)[^\\\s"'`]+/g, "$1<user>");
  return text;
}

const LOG_LINE_RE = /^\[([^\]]+)\]\s+\[([A-Za-z]+)\]\s+\(([^)]+)\)\s?(.*)$/;

function clampInt(value: unknown, fallback: number, min: number, max: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.floor(value)));
}

/** 最近日志摘要：全量行只计数；仅结构化诊断前缀行脱敏截断后进入 recent。 */
export function summarizeRecentLogs(
  text: string,
  options: { maxRecent?: number; maxMessageChars?: number } = {},
): RecentLogSummary {
  const maxRecent = clampInt(options.maxRecent, 60, 1, 500);
  const maxMessageChars = clampInt(options.maxMessageChars, 200, 40, 2000);
  const levels: Record<string, number> = {};
  const scopes: Record<string, number> = {};
  const recent: RecentDiagnosticLogEntry[] = [];
  let totalLines = 0;
  let parsedLines = 0;
  let omittedLines = 0;
  for (const raw of String(text).split(/\r?\n/)) {
    if (!raw.trim()) continue;
    totalLines += 1;
    const matched = LOG_LINE_RE.exec(raw);
    const at = matched?.[1] ?? "";
    const level = (matched?.[2] ?? "unknown").toLowerCase();
    const scope = matched?.[3] ?? "unknown";
    const message = matched?.[4] ?? raw;
    if (matched) parsedLines += 1;
    levels[level] = (levels[level] ?? 0) + 1;
    scopes[scope] = (scopes[scope] ?? 0) + 1;
    if (!SAFE_DIAGNOSTIC_LOG_PREFIXES.some((prefix) => message.startsWith(prefix))) {
      omittedLines += 1;
      continue;
    }
    const cleaned = redactDiagnosticText(message);
    const clipped = cleaned.length > maxMessageChars ? cleaned.slice(0, maxMessageChars) + "…" : cleaned;
    recent.push({ at, level, scope, message: clipped });
    if (recent.length > maxRecent) recent.shift();
  }
  return { totalLines, parsedLines, levels, scopes, recent, omittedLines, redacted: true, maxRecent, maxMessageChars };
}

const DEP_KEY_RE = /^[A-Za-z0-9@/_.-]+$/;

function safeDeps(deps: Record<string, string> | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(deps ?? {})) {
    if (!DEP_KEY_RE.test(key) || typeof value !== "string" || value.length > 100) continue;
    out[key] = value;
  }
  return out;
}

/** 组装可落盘的本地诊断 JSON 对象（不含任何正文/密钥/token/路径/文件内容）。 */
export function buildLocalDiagnosticsReport(input: LocalDiagnosticsInput): LocalDiagnosticsReport {
  const now = input.now ?? new Date();
  const safeMode = input.startup.safeMode;
  return {
    schemaVersion: 1,
    kind: "lakex-local-note-diagnostics",
    generatedAt: now.toISOString(),
    app: {
      name: String(input.app.name),
      version: String(input.app.version),
      packaged: Boolean(input.app.packaged),
    },
    runtime: {
      electron: String(input.runtime.electron),
      chromium: String(input.runtime.chromium),
      node: String(input.runtime.node),
      platform: String(input.runtime.platform),
      arch: String(input.runtime.arch),
    },
    deps: safeDeps(input.deps),
    startup: {
      phases: input.startup.phases.map((phase) => ({ name: phase.name, sinceStartMs: phase.sinceStartMs, deltaMs: phase.deltaMs })),
      safeMode: { active: Boolean(safeMode?.active), ...(typeof safeMode?.reason === "string" && safeMode.reason ? { reason: redactDiagnosticText(safeMode.reason) } : {}) },
    },
    memory: {
      processSummary: summarizeAppMetrics(input.metrics),
      v8: {
        heapUsedBytes: nonNegativeInt(input.memory.heapUsedBytes),
        heapTotalBytes: nonNegativeInt(input.memory.heapTotalBytes),
        rssBytes: nonNegativeInt(input.memory.rssBytes),
        externalBytes: nonNegativeInt(input.memory.externalBytes),
        arrayBuffersBytes: nonNegativeInt(input.memory.arrayBuffersBytes),
      },
    },
    logs: {
      files: { mainBytes: nonNegativeInt(input.logFiles.mainBytes), oldBytes: nonNegativeInt(input.logFiles.oldBytes) },
      summary: summarizeRecentLogs(input.logText, input.logSummaryLimits),
    },
    redaction: {
      excludes: ["note-bodies", "note-titles", "secrets", "tokens", "file-paths", "file-contents"],
      logPrefixAllowlist: [...SAFE_DIAGNOSTIC_LOG_PREFIXES],
    },
  };
}
