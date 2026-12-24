import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FRAME_FALLBACK_MS, createFrameScheduler } from "./frameScheduler";

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("createFrameScheduler（rAF 合帧 + 64ms 兜底）", () => {
  it("同一帧多次 schedule 只保留最后一次 work，只排一次 rAF", () => {
    const queue: FrameRequestCallback[] = [];
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => { queue.push(cb); return queue.length; });
    vi.stubGlobal("cancelAnimationFrame", vi.fn());
    const s = createFrameScheduler();
    const log: string[] = [];
    s.schedule(() => log.push("a"));
    s.schedule(() => log.push("b"));
    expect(queue.length).toBe(1);
    queue.shift()!(0);
    expect(log).toEqual(["b"]);
    // 下一帧还能继续排
    s.schedule(() => log.push("c"));
    expect(queue.length).toBe(1);
    queue.shift()!(0);
    expect(log).toEqual(["b", "c"]);
  });

  it("rAF 被隐藏窗口挂起时，定时器到点执行为止，并取消残留 rAF", () => {
    const cancel = vi.fn();
    vi.stubGlobal("requestAnimationFrame", () => 7);
    vi.stubGlobal("cancelAnimationFrame", cancel);
    const s = createFrameScheduler();
    const work = vi.fn();
    s.schedule(work);
    expect(work).not.toHaveBeenCalled();
    vi.advanceTimersByTime(FRAME_FALLBACK_MS - 1);
    expect(work).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(work).toHaveBeenCalledTimes(1);
    expect(cancel).toHaveBeenCalledWith(7);
  });

  it("cancel 后即便 rAF/定时器仍被触发，也不再执行 work", () => {
    const queue: FrameRequestCallback[] = [];
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => { queue.push(cb); return queue.length; });
    vi.stubGlobal("cancelAnimationFrame", vi.fn());
    const s = createFrameScheduler();
    const work = vi.fn();
    s.schedule(work);
    s.cancel();
    queue.shift()?.(0);
    vi.advanceTimersByTime(FRAME_FALLBACK_MS + 10);
    expect(work).not.toHaveBeenCalled();
  });

  it("同步 rAF 桩也能正确收尾，不会把槽位卡死", () => {
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => { cb(0); return 1; });
    vi.stubGlobal("cancelAnimationFrame", vi.fn());
    const s = createFrameScheduler();
    const log: string[] = [];
    s.schedule(() => log.push("first"));
    expect(log).toEqual(["first"]);
    s.schedule(() => log.push("second"));
    expect(log).toEqual(["first", "second"]);
  });
});
