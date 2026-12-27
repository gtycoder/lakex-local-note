import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { normalizeAiSettings, type AiSettings } from "../../src/core/aiProviders.js";
import type { IpcRegistrar } from "./registrar.js";

/**
 * AI 流式 IPC 合帧（261227）：每个请求独立 ~16ms 帧缓冲，首个 delta 立即发，
 * reasoning 与正文分别聚合、保持到达顺序，完成/错误/取消前强制 flush。
 */
const aiClient = vi.hoisted(() => ({
  aiChat: vi.fn(),
  aiListModels: vi.fn(async () => [] as string[]),
  aiTestProvider: vi.fn(async () => ({ ok: true })),
}));
const resolver = vi.hoisted(() => ({ resolveAiMessages: vi.fn(async (messages: unknown[]) => messages) }));
const attachments = vi.hoisted(() => ({ registeredLocalFileReader: { statLocalFile: vi.fn(), readLocalFile: vi.fn() } }));
vi.mock("../ai/aiClient.js", () => aiClient);
vi.mock("../ai/aiContentResolver.js", () => resolver);
vi.mock("../ai/localAttachments.js", () => attachments);

import { registerAiIpc } from "./registerAi.js";

type Handler = (...args: unknown[]) => unknown;
interface ChatArgs {
  signal: AbortSignal;
  onDelta: (delta: string) => void;
  onReasoning: (delta: string) => void;
  messages: Array<{ content: string }>;
}

function settings(): AiSettings {
  return normalizeAiSettings({
    activeProviderId: "deepseek",
    providers: { deepseek: { apiKey: "sk-test", baseUrl: "https://api.deepseek.com/v1", model: "deepseek-flash" } },
  });
}

function harness() {
  const handlers = new Map<string, Handler>();
  const ipc = {
    handle: (channel: string, handler: Handler) => { handlers.set(channel, handler); },
    handleEvent: (channel: string, handler: Handler) => { handlers.set(channel, handler); },
    registry: new Map(),
  } as unknown as IpcRegistrar;
  const store = {
    settingsRepository: { getAiSettings: () => settings() },
    orphanLifecycle: {},
  } as unknown as Parameters<typeof registerAiIpc>[1];
  registerAiIpc(ipc, store);
  return { call: (channel: string, ...args: unknown[]) => handlers.get(channel)!(...args) };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

function eventRecorder() {
  const sent: Array<Record<string, unknown>> = [];
  const event = { sender: { send: vi.fn((channel: string, payload: Record<string, unknown>) => {
    if (channel === "ai:stream") sent.push(payload);
  }) } };
  return { event, sent };
}

async function settle(): Promise<void> {
  // 动态 import 的模块求值是宏任务/微任务混合：用假时钟推进 0ms 把回调队列排空。
  await vi.advanceTimersByTimeAsync(0);
  for (let i = 0; i < 8; i += 1) await Promise.resolve();
}

function userMessage(content: string) {
  return [{ role: "user", content }];
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("ai_chat 流式合帧", () => {
  it("短流：首包立即发、后续 16ms 聚合，完成前强制 flush 且不留定时器", async () => {
    const chat = deferred<string>();
    let args!: ChatArgs;
    aiClient.aiChat.mockImplementation((input: ChatArgs) => {
      args = input;
      input.onDelta("a");
      input.onDelta("b");
      input.onDelta("c");
      return chat.promise;
    });
    const { event, sent } = eventRecorder();
    const h = harness();
    const pending = h.call("ai_chat", event, "req-short", userMessage("hi"));
    await settle();
    expect(aiClient.aiChat).toHaveBeenCalledTimes(1);
    expect(sent).toEqual([{ requestId: "req-short", delta: "a" }]);
    await vi.advanceTimersByTimeAsync(16);
    expect(sent).toEqual([
      { requestId: "req-short", delta: "a" },
      { requestId: "req-short", delta: "bc" },
    ]);
    // 再推正文 + 思考，立即完成：finally 必须把待发片段按原顺序 flush 出来。
    args.onDelta("d");
    args.onReasoning("想");
    args.onReasoning("法");
    args.onDelta("e");
    chat.resolve("abcde");
    await expect(pending).resolves.toEqual({ ok: true, text: "abcde", reasoning: "想法" });
    expect(sent).toEqual([
      { requestId: "req-short", delta: "a" },
      { requestId: "req-short", delta: "bc" },
      { requestId: "req-short", delta: "d" },
      { requestId: "req-short", delta: "想法", reasoning: true },
      { requestId: "req-short", delta: "e" },
    ]);
    await vi.advanceTimersByTimeAsync(100);
    expect(sent).toHaveLength(5);
  });

  it("完成早于帧定时器：未到 16ms 的增量在 close 前仍全部发出", async () => {
    aiClient.aiChat.mockImplementation(async (input: ChatArgs) => {
      input.onDelta("x");
      input.onDelta("y");
      input.onDelta("z");
      return "xyz";
    });
    const { event, sent } = eventRecorder();
    const h = harness();
    await expect(h.call("ai_chat", event, "req-fast", userMessage("hi"))).resolves.toEqual({ ok: true, text: "xyz" });
    expect(sent).toEqual([
      { requestId: "req-fast", delta: "x" },
      { requestId: "req-fast", delta: "yz" },
    ]);
    await vi.advanceTimersByTimeAsync(100);
    expect(sent).toHaveLength(2);
  });

  it("多请求并发：各自独立合帧、事件带各自 requestId、互不串包", async () => {
    const calls = new Map<string, { args: ChatArgs; deferred: ReturnType<typeof deferred<string>> }>();
    aiClient.aiChat.mockImplementation((input: ChatArgs) => {
      const key = input.messages[0].content;
      const d = deferred<string>();
      calls.set(key, { args: input, deferred: d });
      return d.promise;
    });
    const a = eventRecorder();
    const b = eventRecorder();
    const h = harness();
    const pa = h.call("ai_chat", a.event, "req-A", userMessage("A"));
    const pb = h.call("ai_chat", b.event, "req-B", userMessage("B"));
    await settle();
    const A = calls.get("A")!;
    const B = calls.get("B")!;
    A.args.onDelta("a1");
    B.args.onDelta("b1");
    A.args.onDelta("a2");
    B.args.onDelta("b2");
    A.args.onReasoning("ra");
    expect(a.sent).toEqual([{ requestId: "req-A", delta: "a1" }]);
    expect(b.sent).toEqual([{ requestId: "req-B", delta: "b1" }]);
    await vi.advanceTimersByTimeAsync(16);
    expect(a.sent).toEqual([
      { requestId: "req-A", delta: "a1" },
      { requestId: "req-A", delta: "a2" },
      { requestId: "req-A", delta: "ra", reasoning: true },
    ]);
    expect(b.sent).toEqual([
      { requestId: "req-B", delta: "b1" },
      { requestId: "req-B", delta: "b2" },
    ]);
    // A 完成只 flush A 的待发片段；B 仍留在自己的帧缓冲里。
    A.args.onDelta("a3");
    B.args.onReasoning("rb");
    A.deferred.resolve("a1a2a3");
    await expect(pa).resolves.toMatchObject({ ok: true, text: "a1a2a3" });
    expect(a.sent.at(-1)).toEqual({ requestId: "req-A", delta: "a3" });
    expect(b.sent).toHaveLength(2);
    B.deferred.resolve("b1b2");
    await expect(pb).resolves.toMatchObject({ ok: true, text: "b1b2" });
    expect(b.sent.at(-1)).toEqual({ requestId: "req-B", delta: "rb", reasoning: true });
    await vi.advanceTimersByTimeAsync(100);
    expect(a.sent).toHaveLength(4);
    expect(b.sent).toHaveLength(3);
  });

  it("取消前强制 flush 待发增量，再 abort（顺序：send → abort）", async () => {
    const timeline: string[] = [];
    const chat = deferred<string>();
    let args!: ChatArgs;
    aiClient.aiChat.mockImplementation((input: ChatArgs) => {
      args = input;
      input.signal.addEventListener("abort", () => { timeline.push("abort"); chat.reject(new Error("已取消")); });
      return chat.promise;
    });
    const sent: Array<Record<string, unknown>> = [];
    const event = { sender: { send: (_channel: string, payload: Record<string, unknown>) => {
      sent.push(payload);
      timeline.push("send:" + String(payload.delta));
    } } };
    const h = harness();
    const pending = h.call("ai_chat", event, "req-cancel", userMessage("hi"));
    await settle();
    args.onDelta("a");
    args.onDelta("b");
    await h.call("ai_cancel", "req-cancel");
    expect(timeline).toEqual(["send:a", "send:b", "abort"]);
    await expect(pending).resolves.toMatchObject({ ok: false, error: "已取消" });
    expect(sent.map((p) => p.delta)).toEqual(["a", "b"]);
    await vi.advanceTimersByTimeAsync(100);
    expect(sent).toHaveLength(2);
  });

  it("streamReasoning=false：思考增量不上行，只发正文", async () => {
    aiClient.aiChat.mockImplementation(async (input: ChatArgs) => {
      input.onReasoning("r");
      input.onDelta("t");
      input.onReasoning("r2");
      return "t";
    });
    const { event, sent } = eventRecorder();
    const h = harness();
    await expect(h.call("ai_chat", event, "req-no-r", userMessage("hi"), { streamReasoning: false }))
      .resolves.toEqual({ ok: true, text: "t", reasoning: "rr2" });
    expect(sent).toEqual([{ requestId: "req-no-r", delta: "t" }]);
  });
});
