import { describe, expect, it } from "vitest";
import { eventLoopLagWarning, startEventLoopLagMonitor } from "./eventLoopLag.js";

describe("event-loop lag 观测", () => {
  it("低于阈值不告警，达到阈值给 p99 与阈值", () => {
    expect(eventLoopLagWarning(99.9, 100)).toBeNull();
    expect(eventLoopLagWarning(100, 100)).toContain("p99=100ms");
    expect(eventLoopLagWarning(Number.NaN, 100)).toBeNull();
  });

  it("非法间隔直接失败，避免静默创建 0ms 定时器", () => {
    expect(() => startEventLoopLagMonitor({ intervalMs: 0, warn: () => {} })).toThrow();
  });

  it("start 返回 stop，可重复调用而不抛错", () => {
    const stop = startEventLoopLagMonitor({ intervalMs: 60_000, warn: () => {} });
    expect(stop).toBeTypeOf("function");
    expect(() => stop()).not.toThrow();
  });
});
