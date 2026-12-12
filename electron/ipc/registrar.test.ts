import { describe, expect, it, vi } from "vitest";

vi.mock("electron", () => ({ ipcMain: { handle: vi.fn() } }));

import { createIpcRegistrar } from "./registrar.js";

/**
 * 浏览器端（HTTP 调用方）的 handleEvent 通道：event.sender.send 必须转到注入的 httpSend
 *（main.ts 里 = webServerController.broadcast），否则 AI 流式 / 同步进度在浏览器端是 no-op。
 */
describe("IPC registrar：HTTP 调用方的事件转发", () => {
  it("handleEvent 里的 event.sender.send 走 httpSend（AI 流式）", async () => {
    const sent: Array<[string, unknown]> = [];
    const ipc = createIpcRegistrar(() => {}, undefined, (channel, payload) => { sent.push([channel, payload]); });
    ipc.handleEvent("ai_chat", async (event) => {
      event.sender.send("ai:stream", { requestId: "r1", delta: "hi" });
      return { ok: true };
    });
    const call = ipc.registry.get("ai_chat")!;
    await expect(call(["r1", []])).resolves.toEqual({ ok: true });
    expect(sent).toEqual([["ai:stream", { requestId: "r1", delta: "hi" }]]);
  });

  it("运行时入参校验在 handler 之前拦截非法形状", async () => {
    const handler = vi.fn(async () => "ok");
    const ipc = createIpcRegistrar(() => {});
    ipc.handle("read_note", handler);
    await expect(ipc.registry.get("read_note")!([42])).rejects.toMatchObject({ code: "INVALID_INPUT" });
    expect(handler).not.toHaveBeenCalled();
    await expect(ipc.registry.get("read_note")!(["note-1"])).resolves.toBe("ok");
    expect(handler).toHaveBeenCalledWith("note-1");
  });

  it("未注入 httpSend 时 send 是 no-op（不抛错，调用照常返回）", async () => {
    const ipc = createIpcRegistrar(() => {});
    ipc.handleEvent("sync_now", async (event) => {
      event.sender.send("sync-progress", { phase: "done" });
      return 1;
    });
    await expect(ipc.registry.get("sync_now")!([])).resolves.toBe(1);
  });
});
