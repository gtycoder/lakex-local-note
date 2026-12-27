import { describe, expect, it } from "vitest";
import { IpcInputError } from "../ipcLimits.js";
import { registerTaskControlIpc } from "./registerTaskControl.js";
import { activeTrackedTaskCount, cancelTrackedTask, startTrackedTask } from "./taskRegistry.js";

type Handler = (...args: unknown[]) => unknown;

function harness(): { call: (channel: string, ...args: unknown[]) => unknown; channels: () => string[] } {
  const handlers = new Map<string, Handler>();
  const ipc = {
    handle: (channel: string, handler: Handler) => { handlers.set(channel, handler); },
    handleEvent: (channel: string, handler: Handler) => { handlers.set(channel, handler); },
    registry: new Map(),
  };
  registerTaskControlIpc(ipc as unknown as Parameters<typeof registerTaskControlIpc>[0]);
  return {
    channels: () => [...handlers.keys()],
    call: (channel, ...args) => {
      const handler = handlers.get(channel);
      if (!handler) throw new Error("未注册通道：" + channel);
      return handler(...args);
    },
  };
}

describe("长任务注册表与 cancel_task 通道", () => {
  it("只注册 cancel_task；取消会 abort 对应 signal，结束后登记清理、重复取消返回 false", () => {
    const h = harness();
    expect(h.channels()).toEqual(["cancel_task"]);
    const before = activeTrackedTaskCount();
    const task = startTrackedTask("task-a");
    expect(activeTrackedTaskCount()).toBe(before + 1);
    expect(h.call("cancel_task", "task-a")).toBe(true);
    expect(task.signal.aborted).toBe(true);
    expect(h.call("cancel_task", "task-a")).toBe(true); // 尚未 finish 前重复取消仍幂等
    task.finish();
    expect(activeTrackedTaskCount()).toBe(before);
    expect(cancelTrackedTask("task-a")).toBe(false);
    expect(h.call("cancel_task", "not-running")).toBe(false);
  });

  it("并发重复 taskId 拒绝；省略 taskId 不进入注册表", () => {
    const task = startTrackedTask("dup");
    try {
      expect(() => startTrackedTask("dup")).toThrowError(IpcInputError);
      const anonymous = startTrackedTask(undefined);
      expect(anonymous.signal.aborted).toBe(false);
      anonymous.finish();
    } finally {
      task.finish();
    }
  });

  it("非法 taskId 拒绝（空/非字符串/超长）", () => {
    const h = harness();
    for (const bad of ["", "   ", 42, null, "x".repeat(257)]) {
      expect(() => h.call("cancel_task", bad)).toThrowError(IpcInputError);
    }
  });
});
