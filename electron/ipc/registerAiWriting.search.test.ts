import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * A9（261231）`ai_writing_search` handler 级护栏：
 * 通道已注册、查询原样交给仓库（空查询也放行，由仓库安全返回 []）、非字符串/超长拒绝；
 * 同时钉住 argValidation 对空查询放行与非字符串/超长拒绝（不靠主进程只有 handler 校验）。
 */
const state = vi.hoisted(() => ({
  userData: "",
  queries: [] as string[],
  hits: [] as Array<{ conversationId: string; snippet: string }>,
}));

vi.mock("electron", () => ({
  app: { getPath: () => state.userData, getVersion: () => "0.0.0-test" },
  BrowserWindow: { getFocusedWindow: () => null, getAllWindows: () => [] },
  dialog: { showOpenDialog: async () => ({ canceled: true, filePaths: [] }) },
}));

import type { IpcMainInvokeEvent } from "electron";
import { registerAiWritingIpc } from "./registerAiWriting.js";
import { validateIpcArgs } from "./argValidation.js";
import type { IpcRegistrar } from "./registrar.js";

interface Captured {
  handler: (event: IpcMainInvokeEvent, ...args: unknown[]) => unknown;
  withEvent: boolean;
}

function build() {
  const handlers = new Map<string, Captured>();
  const ipc = {
    handle: (channel: string, handler: Captured["handler"]) => { handlers.set(channel, { handler, withEvent: false }); },
    handleEvent: (channel: string, handler: Captured["handler"]) => { handlers.set(channel, { handler, withEvent: true }); },
    registry: new Map(),
  } as unknown as IpcRegistrar;
  const repo = {
    listPastedAttachmentTokens: () => new Set<string>(),
    searchFirstQuestion: (query: string) => {
      state.queries.push(query);
      return state.hits;
    },
  };
  registerAiWritingIpc(ipc, { getAiWritingRepository: () => repo } as unknown as import("../store.js").Store);
  const call = async (channel: string, ...args: unknown[]) => {
    const entry = handlers.get(channel);
    if (!entry) throw new Error("channel not registered: " + channel);
    const event = { sender: { send: () => {} } } as unknown as IpcMainInvokeEvent;
    return entry.withEvent ? entry.handler(event, ...args) : (entry.handler as (...a: unknown[]) => unknown)(...args);
  };
  return { call, handlers };
}

beforeEach(() => {
  state.userData = fs.mkdtempSync(path.join(os.tmpdir(), "lake-ai-search-"));
  state.queries = [];
  state.hits = [{ conversationId: "c1", snippet: "…命中片段…" }];
});
afterEach(() => {
  fs.rmSync(state.userData, { recursive: true, force: true });
});

describe("ai_writing_search（A9 首条提问检索）", () => {
  it("通道已注册；查询原样交给仓库并返回命中 id + 片段", async () => {
    const { call, handlers } = build();
    expect(handlers.has("ai_writing_search")).toBe(true);
    const result = await call("ai_writing_search", "完整首条提问");
    expect(state.queries).toEqual(["完整首条提问"]);
    expect(result).toEqual([{ conversationId: "c1", snippet: "…命中片段…" }]);
  });

  it("空查询放行（由仓库安全返回 []）；非字符串 / 超长拒绝", async () => {
    const { call } = build();
    state.hits = [];
    await expect(call("ai_writing_search", "")).resolves.toEqual([]);
    expect(state.queries).toEqual([""]);
    await expect(call("ai_writing_search", 42)).rejects.toThrow(/搜索词/);
    await expect(call("ai_writing_search", "x".repeat(10_001))).rejects.toThrow(/搜索词 超长/);
  });

  it("argValidation：字符串（含空串）放行；非字符串 / 超长 / 缺参拒绝", () => {
    expect(() => validateIpcArgs("ai_writing_search", ["周报"])).not.toThrow();
    expect(() => validateIpcArgs("ai_writing_search", [""])).not.toThrow();
    expect(() => validateIpcArgs("ai_writing_search", [42])).toThrow();
    expect(() => validateIpcArgs("ai_writing_search", [null])).toThrow();
    expect(() => validateIpcArgs("ai_writing_search", [])).toThrow();
    expect(() => validateIpcArgs("ai_writing_search", ["x".repeat(10_001)])).toThrow();
  });
});
