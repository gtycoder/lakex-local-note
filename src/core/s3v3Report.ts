/**
 * v3 同步诊断报告（SD-13）：把一轮同步的「阶段耗时 / 对象数 / 字节 / 失败对象 / warnings」
 * 固化成**可落盘、可一键复制**的纯数据；桌面与移动各存最近 3 轮（桌面 `device_state.sync_v3_reports`，
 * 移动 `device_state` 同键），设置页「同步诊断」直接复制这段文本去排障。
 *
 * 纯逻辑、无平台依赖：两端共用同一份结构/格式化，避免又写出两套口径。
 */

/** 环形保留轮数（用户 261028 定：最近 3 轮足够定位「刚才那次为什么慢/失败」）。 */
export const S3V3_DIAGNOSTIC_KEEP = 3;
/** 单轮最多保留的阶段数（防异常路径把数组撑大）。 */
export const S3V3_DIAGNOSTIC_PHASE_KEEP = 24;
/** 单轮最多保留的失败对象数（诊断要短到能贴进聊天窗口）。 */
export const S3V3_DIAGNOSTIC_FAILED_KEEP = 20;

export interface S3v3DiagnosticPhase {
  phase: string;
  /** 该阶段耗时（ms，距上一阶段）。 */
  ms: number;
  /** 阶段内已完成对象数（流水线/应用阶段才有）。 */
  objects?: number;
  totalObjects?: number;
  /** 阶段内已完成字节数（正文/附件阶段才有）。 */
  bytes?: number;
  totalBytes?: number;
}

export interface S3v3DiagnosticFailure {
  kind: string;
  message: string;
  id?: string;
  title?: string;
  filename?: string;
}

/** 一轮同步的远端请求分类计数（只含次数，不含 key/正文；delete = deleteMany + deleteByPrefix）。 */
export interface S3v3RoundRequests {
  total: number;
  get: number;
  put: number;
  list: number;
  del: number;
  getRange?: number;
  getToFile?: number;
  putFromFile?: number;
}

/** 一轮同步内部的重试次数（发布冲突/锁忙/云端竞态）。 */
export interface S3v3RoundRetries {
  publish: number;
  lockBusy: number;
  cloudRace: number;
}

/** 跳过/失败/冲突原因聚合（按结构化 warning kind 计数，不含 id/标题/正文/密钥）。 */
export interface S3v3SkippedReason {
  reason: string;
  count: number;
}

/** SyncResult 上的结构化轮次摘要（纯数据、可序列化；不含任何敏感内容）。 */
export interface S3v3RoundSummary {
  durationMs: number;
  phases: S3v3DiagnosticPhase[];
  uploadedBytes: number;
  downloadedBytes: number;
  conflicts: number;
  requests?: S3v3RoundRequests;
  retries?: S3v3RoundRetries;
  skipped: S3v3SkippedReason[];
}

export interface S3v3DiagnosticReport {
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
  /** 警告原文（最多 20 条；失败对象之外的「跳过/降级」也在这里，便于逐字贴给维护者）。 */
  warnings: string[];
  phases: S3v3DiagnosticPhase[];
  /** 失败/被跳过的对象（来自结构化 warning，只保留有 id/filename 的条目）。 */
  failed: S3v3DiagnosticFailure[];
  /** 失败轮的错误摘要（成功轮缺省）。 */
  error?: { code: string; errorClass: string; message: string };
  /** 本轮上传/下载的正文+附件字节数（与 SyncResult 同口径；旧记录/未提供时缺省）。 */
  uploadedBytes?: number;
  downloadedBytes?: number;
  /** 远端请求分类计数（旧记录/未提供时缺省）。 */
  requests?: S3v3RoundRequests;
  /** 内部重试次数（旧记录/未提供时缺省）。 */
  retries?: S3v3RoundRetries;
  /** 跳过/失败/冲突按 kind 聚合（可选；由结构化 warnings 归并而来）。 */
  skipped?: S3v3SkippedReason[];
}

export interface S3v3DiagnosticWarning {
  kind?: string;
  message: string;
  noteId?: string;
  title?: string;
  filename?: string;
}

export interface S3v3DiagnosticInput {
  at: string;
  ok: boolean;
  durationMs: number;
  generation?: number | null;
  published?: boolean;
  uploaded?: number;
  downloaded?: number;
  deleted?: number;
  conflicts?: number;
  warnings?: ReadonlyArray<S3v3DiagnosticWarning>;
  /** 仅解析回读时用：保留原始 warningCount 与警告原文。 */
  warningCount?: number;
  warningMessages?: readonly string[];
  phases?: ReadonlyArray<S3v3DiagnosticPhase>;
  error?: { code?: string; errorClass?: string; message: string };
  uploadedBytes?: number;
  downloadedBytes?: number;
  requests?: S3v3RoundRequests;
  retries?: S3v3RoundRetries;
  /** 显式传入已聚合的跳过原因（parse 回读时保留原样）；缺省从 warnings 归并。 */
  skipped?: ReadonlyArray<S3v3SkippedReason>;
}

export interface S3v3RoundSummaryInput {
  durationMs: number;
  phases?: ReadonlyArray<S3v3DiagnosticPhase>;
  uploadedBytes?: number;
  downloadedBytes?: number;
  conflicts?: number;
  requests?: S3v3RoundRequests;
  retries?: S3v3RoundRetries;
  warnings?: ReadonlyArray<S3v3DiagnosticWarning>;
}

export interface S3v3ProgressSnapshot {
  phase: string;
  done?: number;
  total?: number;
  bytesDone?: number;
  bytesTotal?: number;
}

interface PhaseAccumulator {
  phase: string;
  ms: number;
  hasProgress: boolean;
  /** 已结算批次（同一阶段可能被多条流水线复用，如 assets 分三批下载）。 */
  settledObjects: number;
  settledBytes: number;
  /** 当前批次（done 回退 = 新批次开始）。 */
  lastDone: number;
  lastTotal: number;
  lastBytes: number;
  lastTotalBytes: number;
}

export interface S3v3PhaseCollector {
  /** 记录阶段切换（引擎 onPhase 回调）。 */
  phase(name: string, ms: number): void;
  /** 记录进度回调（引擎 onProgress；同一阶段可能多批）。 */
  progress(p: S3v3ProgressSnapshot): void;
  snapshot(): S3v3DiagnosticPhase[];
}

/** 收集器：把「阶段切换 + 进度回调」整理成每阶段一行（含多批累加），供诊断落盘。 */
export function createS3v3PhaseCollector(maxPhases: number = S3V3_DIAGNOSTIC_PHASE_KEEP): S3v3PhaseCollector {
  const accs: PhaseAccumulator[] = [];
  const find = (phase: string): PhaseAccumulator => {
    let acc = accs.find((a) => a.phase === phase);
    if (!acc) {
      acc = { phase, ms: 0, hasProgress: false, settledObjects: 0, settledBytes: 0, lastDone: 0, lastTotal: 0, lastBytes: 0, lastTotalBytes: 0 };
      accs.push(acc);
    }
    return acc;
  };
  return {
    phase(name, ms) {
      const acc = find(name);
      acc.ms = Number.isFinite(ms) && ms >= 0 ? Math.round(ms) : 0;
    },
    progress(p) {
      const acc = find(p.phase);
      acc.hasProgress = true;
      if (typeof p.done === "number") {
        if (p.done < acc.lastDone) {
          // done 回退 ⇒ 上一批结束、新一批开始：按上一批的 total 结算，避免多批只记最后一批。
          acc.settledObjects += acc.lastTotal > 0 ? acc.lastTotal : acc.lastDone;
          acc.settledBytes += acc.lastTotalBytes > 0 ? acc.lastTotalBytes : acc.lastBytes;
          acc.lastDone = 0;
          acc.lastTotal = 0;
          acc.lastBytes = 0;
          acc.lastTotalBytes = 0;
        }
        acc.lastDone = Math.max(acc.lastDone, p.done);
      }
      if (typeof p.total === "number" && p.total >= 0) acc.lastTotal = Math.max(acc.lastTotal, p.total);
      if (typeof p.bytesDone === "number" && p.bytesDone >= 0) acc.lastBytes = Math.max(acc.lastBytes, p.bytesDone);
      if (typeof p.bytesTotal === "number" && p.bytesTotal >= 0) acc.lastTotalBytes = Math.max(acc.lastTotalBytes, p.bytesTotal);
    },
    snapshot() {
      const out: S3v3DiagnosticPhase[] = [];
      for (const acc of accs) {
        const item: S3v3DiagnosticPhase = { phase: acc.phase, ms: acc.ms };
        if (acc.hasProgress) {
          const objects = acc.settledObjects + acc.lastDone;
          const totalObjects = acc.settledObjects + (acc.lastTotal > 0 ? acc.lastTotal : acc.lastDone);
          if (totalObjects > 0) { item.objects = objects; item.totalObjects = totalObjects; }
          const bytes = acc.settledBytes + acc.lastBytes;
          const totalBytes = acc.settledBytes + (acc.lastTotalBytes > 0 ? acc.lastTotalBytes : acc.lastBytes);
          if (totalBytes > 0) { item.bytes = bytes; item.totalBytes = totalBytes; }
        }
        out.push(item);
      }
      return out.slice(-Math.max(1, maxPhases));
    },
  };
}

const num = (v: number | undefined): number => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.round(v) : 0);
const sanitizePhase = (p: S3v3DiagnosticPhase): S3v3DiagnosticPhase => ({
  phase: String(p.phase),
  ms: num(p.ms),
  ...(typeof p.objects === "number" ? { objects: num(p.objects) } : {}),
  ...(typeof p.totalObjects === "number" ? { totalObjects: num(p.totalObjects) } : {}),
  ...(typeof p.bytes === "number" ? { bytes: num(p.bytes) } : {}),
  ...(typeof p.totalBytes === "number" ? { totalBytes: num(p.totalBytes) } : {}),
});

const optionalCount = (value: unknown): number | undefined =>
  typeof value === "number" && Number.isFinite(value) && value >= 0 ? Math.round(value) : undefined;

/** 请求计数白名单化：只留已知分类，total 缺失时按分类和补齐；负值/非数值当 0。 */
function sanitizeRequests(raw: S3v3RoundRequests | null | undefined): S3v3RoundRequests | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const get = optionalCount(raw.get) ?? 0;
  const put = optionalCount(raw.put) ?? 0;
  const list = optionalCount(raw.list) ?? 0;
  const del = optionalCount(raw.del) ?? 0;
  const getRange = optionalCount(raw.getRange);
  const getToFile = optionalCount(raw.getToFile);
  const putFromFile = optionalCount(raw.putFromFile);
  return {
    total: optionalCount(raw.total) ?? get + put + list + del + (getRange ?? 0) + (getToFile ?? 0) + (putFromFile ?? 0),
    get, put, list, del,
    ...(getRange ? { getRange } : {}),
    ...(getToFile ? { getToFile } : {}),
    ...(putFromFile ? { putFromFile } : {}),
  };
}

function sanitizeRetries(raw: S3v3RoundRetries | null | undefined): S3v3RoundRetries | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  return {
    publish: optionalCount(raw.publish) ?? 0,
    lockBusy: optionalCount(raw.lockBusy) ?? 0,
    cloudRace: optionalCount(raw.cloudRace) ?? 0,
  };
}

const skippedOrder = (a: S3v3SkippedReason, b: S3v3SkippedReason): number =>
  b.count - a.count || (a.reason < b.reason ? -1 : a.reason > b.reason ? 1 : 0);

/** 按 kind 聚合结构化 warnings；没有 kind 的归入 remote_incomplete（与 failed 清单同口径）。 */
export function summarizeSkippedReasons(warnings: ReadonlyArray<S3v3DiagnosticWarning>): S3v3SkippedReason[] {
  const counts = new Map<string, number>();
  for (const warning of warnings) {
    const reason = typeof warning.kind === "string" && warning.kind ? warning.kind : "remote_incomplete";
    counts.set(reason, (counts.get(reason) ?? 0) + 1);
  }
  return [...counts.entries()].map(([reason, count]) => ({ reason, count })).sort(skippedOrder);
}

function sanitizeSkipped(raw: ReadonlyArray<S3v3SkippedReason> | null | undefined): S3v3SkippedReason[] {
  if (!Array.isArray(raw)) return [];
  const counts = new Map<string, number>();
  for (const item of raw) {
    if (!item || typeof item.reason !== "string" || !item.reason) continue;
    const count = optionalCount(item.count) ?? 0;
    if (count > 0) counts.set(item.reason, (counts.get(item.reason) ?? 0) + count);
  }
  return [...counts.entries()].map(([reason, count]) => ({ reason, count })).sort(skippedOrder);
}

/** 一轮同步结束（成功/失败）都构造一份；纯函数，便于测试与两端共用。 */
export function buildS3v3DiagnosticReport(input: S3v3DiagnosticInput): S3v3DiagnosticReport {
  const warnings = input.warnings ?? [];
  const failed: S3v3DiagnosticFailure[] = [];
  for (const w of warnings) {
    if (failed.length >= S3V3_DIAGNOSTIC_FAILED_KEEP) break;
    if (!w.noteId && !w.filename) continue; // 没有对象指向的警告只计数，不占失败清单
    failed.push({
      kind: w.kind ?? "remote_incomplete",
      message: w.message,
      ...(w.noteId ? { id: w.noteId } : {}),
      ...(w.title ? { title: w.title } : {}),
      ...(w.filename ? { filename: w.filename } : {}),
    });
  }
  const uploadedBytes = optionalCount(input.uploadedBytes);
  const downloadedBytes = optionalCount(input.downloadedBytes);
  const requests = sanitizeRequests(input.requests);
  const retries = sanitizeRetries(input.retries);
  const skipped = input.skipped !== undefined ? sanitizeSkipped(input.skipped) : summarizeSkippedReasons(warnings);
  return {
    at: input.at,
    ok: input.ok,
    durationMs: num(input.durationMs),
    generation: typeof input.generation === "number" ? input.generation : null,
    published: input.published === true,
    uploaded: num(input.uploaded),
    downloaded: num(input.downloaded),
    deleted: num(input.deleted),
    conflicts: num(input.conflicts),
    warningCount: typeof input.warningCount === "number" ? num(input.warningCount) : warnings.length,
    warnings: [...(input.warningMessages ?? warnings.map((w) => w.message))].slice(0, S3V3_DIAGNOSTIC_FAILED_KEEP),
    phases: (input.phases ?? []).map(sanitizePhase).slice(-S3V3_DIAGNOSTIC_PHASE_KEEP),
    failed,
    ...(uploadedBytes !== undefined ? { uploadedBytes } : {}),
    ...(downloadedBytes !== undefined ? { downloadedBytes } : {}),
    ...(requests ? { requests } : {}),
    ...(retries ? { retries } : {}),
    ...(skipped.length > 0 ? { skipped } : {}),
    ...(input.error ? {
      error: {
        code: input.error.code ?? "unknown",
        errorClass: input.error.errorClass ?? "retryable",
        message: input.error.message,
      },
    } : {}),
  };
}

/** 结构化轮次摘要（给 SyncResult / sync 日志用；与诊断报告同一套清洗口径）。 */
export function buildS3v3RoundSummary(input: S3v3RoundSummaryInput): S3v3RoundSummary {
  const requests = sanitizeRequests(input.requests);
  const retries = sanitizeRetries(input.retries);
  return {
    durationMs: num(input.durationMs),
    phases: (input.phases ?? []).map(sanitizePhase).slice(-S3V3_DIAGNOSTIC_PHASE_KEEP),
    uploadedBytes: num(input.uploadedBytes),
    downloadedBytes: num(input.downloadedBytes),
    conflicts: num(input.conflicts),
    ...(requests ? { requests } : {}),
    ...(retries ? { retries } : {}),
    skipped: summarizeSkippedReasons(input.warnings ?? []),
  };
}

/** 环形保留最近 keep 轮（默认 3）：写入方只需 push，不关心淘汰。 */
export function pushS3v3DiagnosticReport(
  list: readonly S3v3DiagnosticReport[],
  report: S3v3DiagnosticReport,
  keep: number = S3V3_DIAGNOSTIC_KEEP,
): S3v3DiagnosticReport[] {
  const limit = Math.max(1, Math.floor(keep));
  const next = [...list, report];
  return next.length > limit ? next.slice(next.length - limit) : next;
}

/** 从 device_state/存储里读回的 JSON 复原（坏数据一律丢弃，不抛错）。 */
export function parseS3v3DiagnosticReports(raw: unknown): S3v3DiagnosticReport[] {
  if (!Array.isArray(raw)) return [];
  const out: S3v3DiagnosticReport[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const r = item as Partial<S3v3DiagnosticReport>;
    if (typeof r.at !== "string" || typeof r.ok !== "boolean") continue;
    out.push(buildS3v3DiagnosticReport({
      at: r.at,
      ok: r.ok,
      durationMs: typeof r.durationMs === "number" ? r.durationMs : 0,
      generation: typeof r.generation === "number" ? r.generation : null,
      published: r.published === true,
      uploaded: r.uploaded,
      downloaded: r.downloaded,
      deleted: r.deleted,
      conflicts: r.conflicts,
      warnings: Array.isArray(r.failed) ? r.failed.map((f) => ({ kind: f.kind, message: f.message, noteId: f.id, title: f.title, filename: f.filename })) : [],
      warningCount: typeof r.warningCount === "number" ? r.warningCount : undefined,
      warningMessages: Array.isArray(r.warnings) ? r.warnings.filter((w): w is string => typeof w === "string") : undefined,
      phases: Array.isArray(r.phases) ? r.phases : [],
      uploadedBytes: typeof r.uploadedBytes === "number" ? r.uploadedBytes : undefined,
      downloadedBytes: typeof r.downloadedBytes === "number" ? r.downloadedBytes : undefined,
      requests: r.requests && typeof r.requests === "object" ? r.requests as S3v3RoundRequests : undefined,
      retries: r.retries && typeof r.retries === "object" ? r.retries as S3v3RoundRetries : undefined,
      // 旧记录没有跳过摘要：传空数组，避免拿 failed 子集冒充完整原因分布。
      skipped: Array.isArray(r.skipped) ? r.skipped as S3v3SkippedReason[] : [],
      ...(r.error ? { error: r.error } : {}),
    }));
  }
  return out.slice(-S3V3_DIAGNOSTIC_KEEP);
}

function formatMs(ms: number): string {
  if (ms < 1000) return ms + "ms";
  return (ms / 1000).toFixed(ms < 10_000 ? 1 : 0) + "s";
}

function formatBytesShort(bytes: number): string {
  if (bytes < 1024) return bytes + "B";
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + "KiB";
  return (bytes / (1024 * 1024)).toFixed(1) + "MiB";
}

/** 一键复制的纯文本（设置页「同步诊断」）；空列表返回空串（UI 据此提示「还没有记录」）。 */
export function formatS3v3Diagnostics(reports: readonly S3v3DiagnosticReport[]): string {
  if (reports.length === 0) return "";
  const lines: string[] = ["Lakex 同步诊断（最近 " + reports.length + " 轮，本机记录）"];
  reports.forEach((r, index) => {
    const head = [
      "#" + (index + 1),
      r.at,
      r.ok ? "成功" : "失败",
      formatMs(r.durationMs),
      "gen " + (r.generation === null ? "-" : String(r.generation)),
      "发布 " + (r.published ? "是" : "否"),
      "↑" + r.uploaded + " ↓" + r.downloaded,
      "删除 " + r.deleted,
      "冲突 " + r.conflicts,
      "警告 " + r.warningCount,
    ].join("，");
    lines.push(head);
    const byteParts: string[] = [];
    if (r.uploadedBytes !== undefined) byteParts.push("↑" + formatBytesShort(r.uploadedBytes));
    if (r.downloadedBytes !== undefined) byteParts.push("↓" + formatBytesShort(r.downloadedBytes));
    if (byteParts.length > 0) lines.push("  字节：" + byteParts.join(" "));
    if (r.requests) {
      const req = r.requests;
      const parts = ["get " + req.get, "put " + req.put];
      if (req.list > 0) parts.push("list " + req.list);
      if (req.del > 0) parts.push("del " + req.del);
      if (req.getRange) parts.push("range " + req.getRange);
      if (req.getToFile) parts.push("getToFile " + req.getToFile);
      if (req.putFromFile) parts.push("putFromFile " + req.putFromFile);
      lines.push("  请求 " + req.total + "（" + parts.join("，") + "）");
    }
    if (r.retries && (r.retries.publish > 0 || r.retries.lockBusy > 0 || r.retries.cloudRace > 0)) {
      lines.push("  重试：发布冲突 " + r.retries.publish + "，锁忙 " + r.retries.lockBusy + "，云端竞态 " + r.retries.cloudRace);
    }
    if (r.skipped && r.skipped.length > 0) {
      lines.push("  跳过：" + r.skipped.map((item) => item.reason + "×" + item.count).join("；"));
    }
    if (r.phases.length > 0) {
      lines.push("  阶段：" + r.phases.map((p) => {
        const counts = p.totalObjects !== undefined ? " [" + (p.objects ?? 0) + "/" + p.totalObjects + (p.totalBytes !== undefined ? "，" + formatBytesShort(p.bytes ?? 0) + "/" + formatBytesShort(p.totalBytes) : "") + "]" : "";
        return p.phase + " " + formatMs(p.ms) + counts;
      }).join("；"));
    }
    if (r.failed.length > 0) {
      lines.push("  失败对象：" + r.failed.map((f) => (f.id ?? f.filename ?? "?") + " [" + f.kind + "] " + f.message).join("；"));
    }
    if (r.warnings.length > 0) {
      const shown = r.warnings.slice(0, 8);
      const more = r.warnings.length - shown.length;
      lines.push("  警告：" + shown.join("；") + (more > 0 ? "；…另 " + more + " 条" : ""));
    }
    if (r.error) lines.push("  错误：" + r.error.errorClass + "（" + r.error.code + "）：" + r.error.message);
  });
  return lines.join("\n");
}
