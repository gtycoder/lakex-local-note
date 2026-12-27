import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AI_STREAM_FRAME_MS, createAiStreamFramer, type AiStreamPacket } from "./aiStreamFramer.js";

function harness(overrides: Partial<Parameters<typeof createAiStreamFramer>[0]> = {}) {
  const sent: AiStreamPacket[] = [];
  const framer = createAiStreamFramer({
    requestId: "req-1",
    send: (packet) => { sent.push(packet); },
    ...overrides,
  });
  return { sent, framer };
}

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe("AI 流式合帧器（~16ms/帧）", () => {
  it("首个 delta 立即发，后续在帧边界聚合成一条", () => {
    const { sent, framer } = harness();
    framer.pushText("a");
    expect(sent).toEqual([{ requestId: "req-1", delta: "a" }]);
    framer.pushText("b");
    framer.pushText("c");
    framer.pushText("d");
    expect(sent).toHaveLength(1);
    vi.advanceTimersByTime(AI_STREAM_FRAME_MS - 1);
    expect(sent).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(sent).toEqual([
      { requestId: "req-1", delta: "a" },
      { requestId: "req-1", delta: "bcd" },
    ]);
    vi.advanceTimersByTime(AI_STREAM_FRAME_MS * 4);
    expect(sent).toHaveLength(2);
  });

  it("reasoning 与正文分别聚合，帧内保持到达顺序", () => {
    const { sent, framer } = harness();
    framer.pushReasoning("先");
    framer.pushReasoning("想");
    framer.pushText("答");
    framer.pushText("案");
    framer.pushReasoning("再想");
    expect(sent).toEqual([{ requestId: "req-1", delta: "先", reasoning: true }]);
    vi.advanceTimersByTime(AI_STREAM_FRAME_MS);
    expect(sent).toEqual([
      { requestId: "req-1", delta: "先", reasoning: true },
      { requestId: "req-1", delta: "想", reasoning: true },
      { requestId: "req-1", delta: "答案" },
      { requestId: "req-1", delta: "再想", reasoning: true },
    ]);
  });

  it("flush 强制发出待发片段（完成/错误/取消前）；close 后忽略新 delta", () => {
    const { sent, framer } = harness();
    framer.pushText("a");
    framer.pushText("b");
    framer.pushText("c");
    framer.flush();
    expect(sent).toEqual([
      { requestId: "req-1", delta: "a" },
      { requestId: "req-1", delta: "bc" },
    ]);
    framer.pushText("d");
    framer.close();
    expect(sent.at(-1)).toEqual({ requestId: "req-1", delta: "d" });
    const count = sent.length;
    framer.pushText("e");
    framer.pushReasoning("f");
    vi.advanceTimersByTime(AI_STREAM_FRAME_MS * 4);
    expect(sent).toHaveLength(count);
  });

  it("稀疏流（间隔 ≥ 一帧）每个 delta 立即发，不额外等待", () => {
    const { sent, framer } = harness();
    framer.pushText("a");
    vi.advanceTimersByTime(AI_STREAM_FRAME_MS * 2);
    framer.pushReasoning("r");
    expect(sent).toEqual([
      { requestId: "req-1", delta: "a" },
      { requestId: "req-1", delta: "r", reasoning: true },
    ]);
  });

  it("空 delta 忽略；send 抛错（窗口已关）不影响后续", () => {
    const sent: AiStreamPacket[] = [];
    let calls = 0;
    const framer = createAiStreamFramer({
      requestId: "req-2",
      send: (packet) => { calls += 1; if (calls === 1) throw new Error("closed"); sent.push(packet); },
    });
    framer.pushText("");
    expect(calls).toBe(0);
    framer.pushText("a");
    framer.pushText("b");
    vi.advanceTimersByTime(AI_STREAM_FRAME_MS);
    expect(sent).toEqual([{ requestId: "req-2", delta: "b" }]);
  });
});
