import { describe, expect, it } from "vitest";
import { ABORT_ERROR_MARKER, createTaskId, isTaskAbortError, TaskCancelledError, throwIfTaskAborted } from "./taskControl.js";

describe("长任务统一控制契约（taskControl）", () => {
  it("取消错误统一 name=AbortError（跨进程/跨实现按 name 识别）", () => {
    const error = new TaskCancelledError("已取消");
    expect(error.name).toBe("AbortError");
    expect(error.message).toBe("已取消");
    expect(isTaskAbortError(error)).toBe(true);
    expect(isTaskAbortError(Object.assign(new Error("x"), { name: "AbortError" }))).toBe(true);
    expect(isTaskAbortError(new Error("x"))).toBe(false);
    expect(isTaskAbortError(null)).toBe(false);
  });

  it("contextBridge 只保留 message（name 丢失）时用 preload 标记兜底识别", () => {
    const wrapped = new Error("[LAKE_IPC_CODE:INTERNAL] 便携包导出已取消 " + ABORT_ERROR_MARKER);
    expect(wrapped.name).toBe("Error");
    expect(isTaskAbortError(wrapped)).toBe(true);
    expect(isTaskAbortError(new Error("普通失败"))).toBe(false);
  });

  it("throwIfTaskAborted：未取消放行，已取消抛 AbortError", () => {
    expect(() => throwIfTaskAborted(undefined)).not.toThrow();
    const controller = new AbortController();
    expect(() => throwIfTaskAborted(controller.signal)).not.toThrow();
    controller.abort();
    expect(() => throwIfTaskAborted(controller.signal, "导出已取消")).toThrowError(TaskCancelledError);
    try { throwIfTaskAborted(controller.signal, "导出已取消"); } catch (error) {
      expect(isTaskAbortError(error)).toBe(true);
      expect((error as Error).message).toBe("导出已取消");
    }
  });

  it("createTaskId：带前缀且每次唯一", () => {
    const a = createTaskId("export");
    const b = createTaskId("export");
    expect(a).toMatch(/^export-/);
    expect(a).not.toBe(b);
  });
});
