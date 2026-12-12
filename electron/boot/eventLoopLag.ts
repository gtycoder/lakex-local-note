/**
 * 主进程事件循环延迟观测（261212）：只在 p99 超过阈值时写 warn，避免刷日志。
 * 与 IPC slow 日志互补：IPC 日志看到的是单个 handler 耗时，这里看的是主进程被阻塞的整体情况。
 */
import { monitorEventLoopDelay } from "node:perf_hooks";

export interface EventLoopLagOptions {
  intervalMs?: number;
  warnMs?: number;
  warn: (message: string) => void;
}

/** 纯判据：返回 null = 未超阈值；便于单测，不启动计时器。 */
export function eventLoopLagWarning(p99Ms: number, warnMs = 100): string | null {
  if (!Number.isFinite(p99Ms) || p99Ms < warnMs) return null;
  return "[perf] event-loop-lag p99=" + Math.round(p99Ms) + "ms threshold=" + warnMs + "ms";
}

/** 启动后返回 stop；timer 已 unref，不阻止 Electron 退出。 */
export function startEventLoopLagMonitor(options: EventLoopLagOptions): () => void {
  const intervalMs = options.intervalMs ?? 60_000;
  const warnMs = options.warnMs ?? 100;
  if (typeof intervalMs !== "number" || intervalMs <= 0) throw new Error("event-loop-lag intervalMs 无效");
  const histogram = monitorEventLoopDelay({ resolution: 20 });
  histogram.enable();
  const timer = setInterval(() => {
    const p99 = histogram.percentile(99) / 1e6;
    histogram.reset();
    const message = eventLoopLagWarning(p99, warnMs);
    if (message) options.warn(message);
  }, intervalMs);
  timer.unref();
  return () => {
    clearInterval(timer);
    histogram.disable();
  };
}
