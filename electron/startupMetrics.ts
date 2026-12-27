/**
 * 启动阶段与进程内存观测（261227）：纯函数/纯数据，不 import electron，便于单测。
 *
 * - StartupTimeline：记录每个阶段相对启动基准的累计耗时与段内 delta（只记录、不定义业务）；
 * - summarizeAppMetrics：把 app.getAppMetrics()（Electron 内存单位 KB）汇总成字节级进程摘要；
 * - memoryLogFields：一行日志字段（MB 一位小数；不记 PID/命令行/用户路径）。
 */
import type { LogFields } from "../src/core/logFormat.js";

export interface StartupPhase {
  name: string;
  /** 距启动基准的累计毫秒（整数）。 */
  sinceStartMs: number;
  /** 距上一阶段的增量毫秒（整数）。 */
  deltaMs: number;
}

export class StartupTimeline {
  private readonly phases: StartupPhase[] = [];
  private lastMs = 0;

  constructor(
    private readonly startedAt: number = Date.now(),
    private readonly now: () => number = () => Date.now(),
  ) {}

  /** 记一个阶段（幂等性由调用方保证；重复阶段名会各记一条）。 */
  mark(name: string): StartupPhase {
    const sinceStartMs = Math.max(0, Math.round(this.now() - this.startedAt));
    const deltaMs = Math.max(0, sinceStartMs - this.lastMs);
    this.lastMs = sinceStartMs;
    const phase: StartupPhase = { name, sinceStartMs, deltaMs };
    this.phases.push(phase);
    return { ...phase };
  }

  snapshot(): StartupPhase[] {
    return this.phases.map((phase) => ({ ...phase }));
  }
}

/** Electron app.getAppMetrics() 的最小结构（memory 字段单位 = KB）。 */
export interface AppMetricLike {
  pid?: number;
  type?: string;
  memory?: {
    workingSetSize?: number;
    peakWorkingSetSize?: number;
    privateBytes?: number;
    sharedBytes?: number;
  };
}

export interface ProcessMemoryTypeSummary {
  count: number;
  workingSetBytes: number;
  peakWorkingSetBytes: number;
}

export interface ProcessMemorySummary {
  processCount: number;
  workingSetBytes: number;
  peakWorkingSetBytes: number;
  privateBytes: number;
  sharedBytes: number;
  byType: Record<string, ProcessMemoryTypeSummary>;
}

const KB = 1024;

function nonNegative(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 0;
}

/** KB → 字节（防御 NaN/负数）。 */
function kbToBytes(value: unknown): number {
  return Math.round(nonNegative(value) * KB);
}

export function summarizeAppMetrics(metrics: readonly AppMetricLike[]): ProcessMemorySummary {
  const byType: Record<string, ProcessMemoryTypeSummary> = {};
  let workingSetBytes = 0;
  let peakWorkingSetBytes = 0;
  let privateBytes = 0;
  let sharedBytes = 0;
  for (const metric of metrics) {
    const type = typeof metric?.type === "string" && metric.type ? metric.type : "Unknown";
    const mem = metric?.memory ?? {};
    const working = kbToBytes(mem.workingSetSize);
    const peak = kbToBytes(mem.peakWorkingSetSize);
    workingSetBytes += working;
    peakWorkingSetBytes += peak;
    privateBytes += kbToBytes(mem.privateBytes);
    sharedBytes += kbToBytes(mem.sharedBytes);
    const entry = byType[type] ?? { count: 0, workingSetBytes: 0, peakWorkingSetBytes: 0 };
    entry.count += 1;
    entry.workingSetBytes += working;
    entry.peakWorkingSetBytes += peak;
    byType[type] = entry;
  }
  return { processCount: metrics.length, workingSetBytes, peakWorkingSetBytes, privateBytes, sharedBytes, byType };
}

function mb(bytes: number): number {
  return Math.round((nonNegative(bytes) / (1024 * 1024)) * 10) / 10;
}

/** 日志字段：总/峰值 + 主进程/渲染/GPU/utility/其它 的常驻内存（MB，一位小数）。 */
export function memoryLogFields(summary: ProcessMemorySummary): LogFields {
  const typeBytes = (type: string): number => summary.byType[type]?.workingSetBytes ?? 0;
  const known = new Set(["Browser", "Tab", "GPU", "Utility"]);
  const otherBytes = Object.entries(summary.byType)
    .filter(([type]) => !known.has(type))
    .reduce((sum, [, entry]) => sum + entry.workingSetBytes, 0);
  return {
    procs: summary.processCount,
    totalMB: mb(summary.workingSetBytes),
    peakMB: mb(summary.peakWorkingSetBytes),
    mainMB: mb(typeBytes("Browser")),
    rendererMB: mb(typeBytes("Tab")),
    gpuMB: mb(typeBytes("GPU")),
    utilityMB: mb(typeBytes("Utility")),
    otherMB: mb(otherBytes),
  };
}
