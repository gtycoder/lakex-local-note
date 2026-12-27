import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const ipcLog = vi.hoisted(() => ({ debug: vi.fn(), warn: vi.fn(), error: vi.fn() }));
vi.mock("../logger.js", () => ({ log: { ipc: ipcLog } }));
vi.mock("electron", () => ({ ipcMain: { handle: vi.fn() } }));

import { createIpcRegistrar } from "./registrar.js";

const lastCall = (fn: typeof ipcLog.debug): string => String(fn.mock.calls.at(-1)?.[0] ?? "");

beforeEach(() => { vi.clearAllMocks(); });
afterEach(() => { vi.useRealTimers(); });

describe("IPC registrar：耗时 + 通道 + 载荷体量观测", () => {
  it("成功：debug 行带通道名、耗时、bytes、args，且不记录入参内容", async () => {
    const ipc = createIpcRegistrar(() => {});
    ipc.handle("echo_secret", async (value: unknown) => value);
    await ipc.registry.get("echo_secret")!(["top-secret-note-body"]);
    const line = lastCall(ipcLog.debug);
    expect(line).toMatch(/^\[perf\] ipc\.echo_secret \d+ms bytes=20 args=1$/);
    expect(line).not.toContain("top-secret-note-body");
  });

  it("慢调用：≥SLOW_IPC_MS 升 warn，带 bytes/args/耗时/通道名", async () => {
    vi.useFakeTimers();
    const ipc = createIpcRegistrar(() => {});
    ipc.handleEvent("slow_channel", async () => {
      await new Promise((resolve) => setTimeout(resolve, 250));
      return "ok";
    });
    const pending = ipc.registry.get("slow_channel")!([new Uint8Array(256), "x"]);
    await vi.advanceTimersByTimeAsync(250);
    await expect(pending).resolves.toBe("ok");
    expect(ipcLog.warn).toHaveBeenCalledTimes(1);
    expect(lastCall(ipcLog.warn)).toBe("[perf] ipc.slow slow_channel 250ms bytes=257 args=2");
    expect(ipcLog.debug).not.toHaveBeenCalled();
  });

  it("失败：error 行带通道/耗时/体量/错误摘要，不带入参内容", async () => {
    const ipc = createIpcRegistrar(() => {});
    ipc.handle("fail_secret", async () => { throw new Error("boom"); });
    await expect(ipc.registry.get("fail_secret")!(["private-note-body"])).rejects.toThrow("boom");
    const line = lastCall(ipcLog.error);
    expect(line).toContain("[ipc] fail_secret 失败 ");
    expect(line).toContain("bytes=17 args=1");
    expect(line).toContain("Error: boom");
    expect(line).not.toContain("private-note-body");
  });

  it("巨大 payload：只估算一次（不触发 getter 反复读、不 JSON.stringify），日志封顶+capped", async () => {
    const ipc = createIpcRegistrar(() => {});
    ipc.handle("huge", async () => "ok");
    let reads = 0;
    const payload = { get content(): Uint8Array { reads += 1; return new Uint8Array(2_000_000); } };
    const stringify = vi.spyOn(JSON, "stringify");
    await ipc.registry.get("huge")!([payload]);
    expect(stringify).not.toHaveBeenCalled();
    stringify.mockRestore();
    expect(reads).toBe(1);
    const line = lastCall(ipcLog.debug);
    expect(line).toContain("bytes=1048576 args=1 capped=true");
  });
});
