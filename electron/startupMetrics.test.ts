import { describe, expect, it } from "vitest";
import { memoryLogFields, StartupTimeline, summarizeAppMetrics } from "./startupMetrics.js";

describe("StartupTimeline", () => {
  it("记录累计耗时与阶段 delta，snapshot 是拷贝", () => {
    let now = 1000;
    const timeline = new StartupTimeline(1000, () => now);
    now = 1050;
    expect(timeline.mark("store-open")).toEqual({ name: "store-open", sinceStartMs: 50, deltaMs: 50 });
    now = 1300;
    expect(timeline.mark("ipc-registered")).toEqual({ name: "ipc-registered", sinceStartMs: 300, deltaMs: 250 });
    const snap = timeline.snapshot();
    expect(snap).toHaveLength(2);
    snap[0].name = "mutated";
    expect(timeline.snapshot()[0].name).toBe("store-open");
    // 时钟回拨不产生负耗时
    now = 900;
    expect(timeline.mark("back")).toEqual({ name: "back", sinceStartMs: 0, deltaMs: 0 });
  });
});

describe("summarizeAppMetrics / memoryLogFields", () => {
  it("Electron KB → 字节汇总 + 按进程类型分组", () => {
    const summary = summarizeAppMetrics([
      { pid: 1, type: "Browser", memory: { workingSetSize: 1024 * 100, peakWorkingSetSize: 1024 * 120, privateBytes: 1024 * 50 } },
      { pid: 2, type: "Tab", memory: { workingSetSize: 1024 * 200, peakWorkingSetSize: 1024 * 220 } },
      { pid: 3, type: "Tab", memory: { workingSetSize: 1024 * 50, peakWorkingSetSize: 1024 * 60 } },
      { pid: 4, type: "GPU", memory: { workingSetSize: 1024 * 80, peakWorkingSetSize: 1024 * 90 } },
      { pid: 5, type: "Utility", memory: { workingSetSize: 1024 * 20, peakWorkingSetSize: 1024 * 30 } },
      { pid: 6, type: "Zygote", memory: { workingSetSize: 1024 * 10, peakWorkingSetSize: 1024 * 12 } },
      { pid: 7 }, // 缺字段容错
    ]);
    expect(summary.processCount).toBe(7);
    expect(summary.workingSetBytes).toBe((100 + 200 + 50 + 80 + 20 + 10) * 1024 * 1024);
    expect(summary.privateBytes).toBe(50 * 1024 * 1024);
    expect(summary.byType.Tab).toEqual({ count: 2, workingSetBytes: 250 * 1024 * 1024, peakWorkingSetBytes: 280 * 1024 * 1024 });
    expect(summary.byType.Unknown.count).toBe(1);
    expect(memoryLogFields(summary)).toEqual({
      procs: 7, totalMB: 460, peakMB: 532, mainMB: 100, rendererMB: 250, gpuMB: 80, utilityMB: 20, otherMB: 10,
    });
  });

  it("空/非法输入归零", () => {
    const summary = summarizeAppMetrics([
      { type: "Browser", memory: { workingSetSize: Number.NaN, peakWorkingSetSize: -5 } },
    ]);
    expect(summary.workingSetBytes).toBe(0);
    expect(memoryLogFields(summarizeAppMetrics([])).totalMB).toBe(0);
  });
});
