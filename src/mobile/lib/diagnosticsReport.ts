/**
 * 移动端本地诊断报告（261227）：隐私安全的结构化 JSON 构建器（纯函数，无存储/桥依赖）。
 *
 * 隐私红线（与 docs/LOGGING.md / 桌面 localDiagnostics 同口径）：
 * - 不含笔记正文/标题/ID/文件名、S3 凭据、AI Key、token、剪贴板原文、用户文件路径；
 * - 崩溃记录只留脱敏后的短消息 + 作用域，不收录原始 stack；
 * - 同步轮次只留计数/阶段/重试/跳过 kind 汇总；失败对象与 warning 原文（可能带标题/文件名）一律不收录；
 * - 自由文本统一走 redactDiagnosticText（密钥/token/URL 参数/data URL/迁移码/用户目录/随机串），再截断。
 */
import type { AppInfo } from "../../core/ports";
import type { S3v3DiagnosticReport } from "../../core/s3v3Report";
import { SYNC_WARNING_COPY } from "../../core/syncWarningText";
import type { MobileDiagnostics } from "../data/diagnosticsRepository";
import type { MobileSyncStatus } from "../sync/syncStatusStore";
import type { CrashLogEntry } from "./crashLog";
import { DIARY_WARNING_TEXT, isDiaryWarningCode, type DiaryWarningEntry } from "./diaryWarnLog";

export const MOBILE_DIAGNOSTICS_SCHEMA_VERSION = 1;
export const MOBILE_DIAGNOSTICS_KIND = "lakex-local-note-mobile-diagnostics";
export const MAX_REPORT_CRASHES = 10;
export const MAX_REPORT_DIARY_WARNINGS = 10;
export const MAX_REPORT_SYNC_ROUNDS = 3;
export const MAX_REPORT_TEXT_CHARS = 300;

export interface MobileDiagnosticsEnvironment {
  userAgent?: string;
  language?: string;
  online?: boolean;
}

export interface MobileDiagnosticsReportInput {
  now?: Date;
  appInfo: AppInfo | null;
  diagnostics: MobileDiagnostics;
  environment?: MobileDiagnosticsEnvironment;
  crashes?: readonly CrashLogEntry[];
  diaryWarnings?: readonly DiaryWarningEntry[];
  syncStatus?: MobileSyncStatus | null;
  syncReports?: readonly S3v3DiagnosticReport[];
}

export interface MobileDiagnosticsCrashEntry {
  at: string;
  scope: string;
  /** 崩溃自由文本可能夹带标题/路径/密钥 ⇒ 只落固定分类，不落原文。 */
  messageClass: string;
  messageChars: number;
  hasStack: boolean;
}

export interface MobileDiagnosticsSyncStatus {
  at: string;
  ok: boolean;
  lastSuccessAt?: string;
  durationMs?: number;
  autoMerged?: number;
  uploadedDocuments?: number;
  downloadedDocuments?: number;
  uploadedQuickNotes?: number;
  downloadedQuickNotes?: number;
  uploadedFolders?: number;
  downloadedFolders?: number;
  uploadedBytes?: number;
  downloadedBytes?: number;
  uploadedTags?: number;
  downloadedTags?: number;
  uploadedTagLinks?: number;
  downloadedTagLinks?: number;
  warningSummary?: { total: number; needsAction: number; retryable: number };
  skippedByKind?: Array<{ kind: string; count: number }>;
  supersededCount?: number;
}

export interface MobileDiagnosticsSyncRound {
  at: string;
  ok: boolean;
  durationMs: number;
  generation: number | null;
  published: boolean;
  uploaded: number;
  downloaded: number;
  deleted: number;
  conflicts: number;
  warningCount: number;
  uploadedBytes?: number;
  downloadedBytes?: number;
  requests?: { total: number; get: number; put: number; list: number; del: number; getRange?: number; getToFile?: number; putFromFile?: number };
  retries?: { publish: number; lockBusy: number; cloudRace: number };
  skipped?: Array<{ reason: string; count: number }>;
  phases?: Array<{ phase: string; ms: number; objects?: number; totalObjects?: number; bytes?: number; totalBytes?: number }>;
  error?: { code: string; errorClass: string };
}

export interface MobileDiagnosticsReport {
  schemaVersion: number;
  kind: string;
  generatedAt: string;
  app: { name: string; version: string; build: string; platform: string; protocolVersion: string };
  environment: { userAgent: string; language: string; online?: boolean };
  data: MobileDiagnostics;
  crashes: MobileDiagnosticsCrashEntry[];
  diaryWarnings: Array<{ at: string; code: string; message: string }>;
  sync: { lastStatus: MobileDiagnosticsSyncStatus | null; recentRounds: MobileDiagnosticsSyncRound[] };
  redaction: { excludes: string[]; freeTextRedacted: true; maxTextChars: number };
}

function nonNegativeInt(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? Math.round(value) : 0;
}

function optionalInt(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? Math.round(value) : undefined;
}

function clip(value: unknown, max = MAX_REPORT_TEXT_CHARS): string {
  const text = typeof value === "string" ? value : value == null ? "" : String(value);
  return text.length > max ? text.slice(0, max) + "…" : text;
}

const SAFE_TOKEN = /^[A-Za-z0-9_.:-]{1,80}$/;

function safeToken(value: unknown, fallback = "unknown"): string {
  if (typeof value !== "string") return fallback;
  const trimmed = value.trim();
  return trimmed && SAFE_TOKEN.test(trimmed) ? trimmed : fallback;
}

/** 崩溃消息 → 固定分类 token（不输出任何原文）。 */
export function classifyCrashMessage(message: unknown): string {
  const text = typeof message === "string" ? message : message == null ? "" : String(message);
  if (/ChunkLoadError|Loading chunk|Importing a module script failed/i.test(text)) return "chunk-load";
  if (/QuotaExceeded|quota/i.test(text)) return "quota";
  if (/TypeError/.test(text)) return "type-error";
  if (/ReferenceError/.test(text)) return "reference-error";
  if (/RangeError/.test(text)) return "range-error";
  if (/SyntaxError/.test(text)) return "syntax-error";
  if (/NetworkError|Failed to fetch|Network request failed/i.test(text)) return "network";
  if (/AbortError/.test(text)) return "abort";
  if (/SQLite|database|disk|ENOSPC/i.test(text)) return "storage";
  return "unknown";
}

/** 脱敏单个文本：密钥/token/Bearer/URL 参数/迁移码/data URL/长随机串/用户目录/移动私有路径。 */
export function redactDiagnosticText(input: unknown, maxChars = MAX_REPORT_TEXT_CHARS): string {
  let text = typeof input === "string" ? input : input == null ? "" : String(input);
  text = text.replace(/data:[a-z0-9.+-]+\/[a-z0-9.+-]+;base64,[A-Za-z0-9+/=]+/gi, "data:<omitted>");
  text = text.replace(/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]+/gi, "$1 <redacted>");
  text = text.replace(/\bsk-[A-Za-z0-9_-]{6,}\b/g, "sk-<redacted>");
  text = text.replace(/\bLLN1\.[A-Za-z0-9+/=_-]+/g, "LLN1.<redacted>");
  text = text.replace(
    /(["']?(?:api[_-]?key|access[_-]?key(?:[_-]?id)?|secret(?:[_-]?key)?|client[_-]?secret|token|password|passwd|authorization|x-lake-token|lake_web_token|cookie|set-cookie|session[_-]?id|signature|credentials?)["']?\s*[=:]\s*)("[^"]*"|'[^']*'|[^\s,;&]+)/gi,
    "$1<redacted>",
  );
  text = text.replace(/([?&](?:token|access_token|refresh_token|signature|sig|X-Amz-Signature|X-Amz-Credential|X-Amz-Security-Token)=)[^&\s]+/gi, "$1<redacted>");
  text = text.replace(/(\/Users\/|\/home\/)[^/\s"'`]+/g, "$1<user>");
  text = text.replace(/([A-Za-z]:\\Users\\)[^\\\s"'`]+/g, "$1<user>");
  text = text.replace(/(\/data\/(?:user\/\d+|data)\/)[^/\s"'`]+/g, "$1<pkg>");
  text = text.replace(/(\/storage\/emulated\/\d+\/Android\/data\/)[^/\s"'`]+/g, "$1<pkg>");
  text = text.replace(/(file:\/\/)[^\s"'`]+/g, "$1<path>");
  // 不把 `/` 纳入随机串字符集：路径已先归一成占位符，避免把整段路径再吞掉。
  text = text.replace(/[A-Za-z0-9+_-]{32,}={0,2}/g, (match) => (/[A-Z]/.test(match) && /[a-z]/.test(match) && /\d/.test(match) ? "<redacted>" : match));
  return clip(text, maxChars);
}

export function summarizeSyncWarningKinds(warnings: readonly { kind: string }[] | undefined): Array<{ kind: string; count: number }> {
  const counts = new Map<string, number>();
  for (const warning of warnings ?? []) {
    const kind = typeof warning?.kind === "string" && warning.kind in SYNC_WARNING_COPY ? warning.kind : "other";
    counts.set(kind, (counts.get(kind) ?? 0) + 1);
  }
  return [...counts.entries()]
    .map(([kind, count]) => ({ kind, count }))
    .sort((a, b) => b.count - a.count || (a.kind < b.kind ? -1 : a.kind > b.kind ? 1 : 0));
}

function buildSyncStatus(status: MobileSyncStatus | null | undefined): MobileDiagnosticsSyncStatus | null {
  if (!status || typeof status.at !== "string") return null;
  const counts = {
    durationMs: optionalInt(status.durationMs),
    autoMerged: optionalInt(status.autoMerged),
    uploadedDocuments: optionalInt(status.uploadedDocuments),
    downloadedDocuments: optionalInt(status.downloadedDocuments),
    uploadedQuickNotes: optionalInt(status.uploadedQuickNotes),
    downloadedQuickNotes: optionalInt(status.downloadedQuickNotes),
    uploadedFolders: optionalInt(status.uploadedFolders),
    downloadedFolders: optionalInt(status.downloadedFolders),
    uploadedBytes: optionalInt(status.uploadedBytes),
    downloadedBytes: optionalInt(status.downloadedBytes),
    uploadedTags: optionalInt(status.uploadedTags),
    downloadedTags: optionalInt(status.downloadedTags),
    uploadedTagLinks: optionalInt(status.uploadedTagLinks),
    downloadedTagLinks: optionalInt(status.downloadedTagLinks),
  };
  const warningSummary = status.warningSummary
    ? { total: nonNegativeInt(status.warningSummary.total), needsAction: nonNegativeInt(status.warningSummary.needsAction), retryable: nonNegativeInt(status.warningSummary.retryable) }
    : undefined;
  const skippedByKind = summarizeSyncWarningKinds(status.warnings);
  const supersededCount = Array.isArray(status.supersededNotes) ? status.supersededNotes.length : undefined;
  return {
    at: clip(status.at, 60),
    ok: Boolean(status.ok),
    ...(typeof status.lastSuccessAt === "string" && status.lastSuccessAt ? { lastSuccessAt: clip(status.lastSuccessAt, 60) } : {}),
    ...(Object.fromEntries(Object.entries(counts).filter(([, value]) => value !== undefined)) as Partial<typeof counts>),
    ...(warningSummary ? { warningSummary } : {}),
    ...(skippedByKind.length > 0 ? { skippedByKind } : {}),
    ...(supersededCount ? { supersededCount } : {}),
  };
}

function buildSyncRound(report: S3v3DiagnosticReport): MobileDiagnosticsSyncRound {
  const uploadedBytes = optionalInt(report.uploadedBytes);
  const downloadedBytes = optionalInt(report.downloadedBytes);
  return {
    at: clip(report.at, 60),
    ok: Boolean(report.ok),
    durationMs: nonNegativeInt(report.durationMs),
    generation: typeof report.generation === "number" && Number.isFinite(report.generation) ? Math.round(report.generation) : null,
    published: Boolean(report.published),
    uploaded: nonNegativeInt(report.uploaded),
    downloaded: nonNegativeInt(report.downloaded),
    deleted: nonNegativeInt(report.deleted),
    conflicts: nonNegativeInt(report.conflicts),
    warningCount: nonNegativeInt(report.warningCount),
    ...(uploadedBytes !== undefined ? { uploadedBytes } : {}),
    ...(downloadedBytes !== undefined ? { downloadedBytes } : {}),
    ...(report.requests ? {
      requests: {
        total: nonNegativeInt(report.requests.total),
        get: nonNegativeInt(report.requests.get),
        put: nonNegativeInt(report.requests.put),
        list: nonNegativeInt(report.requests.list),
        del: nonNegativeInt(report.requests.del),
        ...(optionalInt(report.requests.getRange) !== undefined ? { getRange: optionalInt(report.requests.getRange) } : {}),
        ...(optionalInt(report.requests.getToFile) !== undefined ? { getToFile: optionalInt(report.requests.getToFile) } : {}),
        ...(optionalInt(report.requests.putFromFile) !== undefined ? { putFromFile: optionalInt(report.requests.putFromFile) } : {}),
      },
    } : {}),
    ...(report.retries ? {
      retries: {
        publish: nonNegativeInt(report.retries.publish),
        lockBusy: nonNegativeInt(report.retries.lockBusy),
        cloudRace: nonNegativeInt(report.retries.cloudRace),
      },
    } : {}),
    ...(report.skipped && report.skipped.length > 0 ? {
      skipped: report.skipped
        .filter((item) => item && typeof item.reason === "string" && nonNegativeInt(item.count) > 0)
        .map((item) => ({ reason: safeToken(item.reason, "other"), count: nonNegativeInt(item.count) })),
    } : {}),
    ...(report.phases && report.phases.length > 0 ? {
      phases: report.phases.slice(-24).map((phase) => ({
        phase: safeToken(phase.phase, "unknown"),
        ms: nonNegativeInt(phase.ms),
        ...(optionalInt(phase.objects) !== undefined ? { objects: optionalInt(phase.objects) } : {}),
        ...(optionalInt(phase.totalObjects) !== undefined ? { totalObjects: optionalInt(phase.totalObjects) } : {}),
        ...(optionalInt(phase.bytes) !== undefined ? { bytes: optionalInt(phase.bytes) } : {}),
        ...(optionalInt(phase.totalBytes) !== undefined ? { totalBytes: optionalInt(phase.totalBytes) } : {}),
      })),
    } : {}),
    ...(report.error ? { error: { code: safeToken(report.error.code), errorClass: safeToken(report.error.errorClass) } } : {}),
  };
}

/** 组装隐私安全的移动端诊断 JSON 对象（绝不含正文、标题、ID、文件名、密钥、token、路径）。 */
export function buildMobileDiagnosticsReport(input: MobileDiagnosticsReportInput): MobileDiagnosticsReport {
  const now = input.now ?? new Date();
  const appInfo = input.appInfo;
  const diag = input.diagnostics;
  const crashes = (input.crashes ?? []).slice(-MAX_REPORT_CRASHES).map((entry) => ({
    at: clip(entry.at, 60),
    scope: safeToken(entry.scope),
    messageClass: classifyCrashMessage(entry.message),
    messageChars: nonNegativeInt(entry.message.length),
    hasStack: typeof entry.stack === "string" && entry.stack.length > 0,
  }));
  const diaryWarnings = (input.diaryWarnings ?? [])
    .filter((entry) => entry && isDiaryWarningCode(entry.code))
    .slice(-MAX_REPORT_DIARY_WARNINGS)
    .map((entry) => ({ at: clip(entry.at, 60), code: entry.code, message: DIARY_WARNING_TEXT[entry.code] }));
  const rounds = (input.syncReports ?? []).slice(-MAX_REPORT_SYNC_ROUNDS).map(buildSyncRound);
  const env = input.environment ?? {};
  return {
    schemaVersion: MOBILE_DIAGNOSTICS_SCHEMA_VERSION,
    kind: MOBILE_DIAGNOSTICS_KIND,
    generatedAt: now.toISOString(),
    app: {
      name: clip(appInfo?.name ?? "LakexLocalNote", 80),
      version: clip(appInfo?.version ?? "unknown", 40),
      build: clip(appInfo?.build ?? "", 40),
      platform: safeToken(appInfo?.platform),
      protocolVersion: clip(appInfo?.protocolVersion ?? "", 20),
    },
    environment: {
      userAgent: redactDiagnosticText(env.userAgent ?? ""),
      language: safeToken(env.language),
      ...(typeof env.online === "boolean" ? { online: env.online } : {}),
    },
    data: {
      noteCount: nonNegativeInt(diag?.noteCount),
      folderCount: nonNegativeInt(diag?.folderCount),
      quickNoteCount: nonNegativeInt(diag?.quickNoteCount),
      resourceCount: nonNegativeInt(diag?.resourceCount),
      orphanCount: nonNegativeInt(diag?.orphanCount),
      gcPendingCount: nonNegativeInt(diag?.gcPendingCount),
      snapshotCount: nonNegativeInt(diag?.snapshotCount),
      dbBytes: nonNegativeInt(diag?.dbBytes),
    },
    crashes,
    diaryWarnings,
    sync: { lastStatus: buildSyncStatus(input.syncStatus), recentRounds: rounds },
    redaction: {
      excludes: ["note-bodies", "note-titles", "note-ids", "filenames", "secrets", "tokens", "file-paths", "crash-messages", "crash-stacks", "sync-warning-text", "sync-error-messages"],
      freeTextRedacted: true,
      maxTextChars: MAX_REPORT_TEXT_CHARS,
    },
  };
}
