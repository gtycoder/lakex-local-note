import { describe, expect, it, vi } from "vitest";
import { startAiWritingTurn, type AiWritingTurnDeps } from "./aiWritingTurn";

function makeDeps(overrides: Partial<AiWritingTurnDeps> = {}): AiWritingTurnDeps & { cancel: ReturnType<typeof vi.fn> } {
  return {
    run: async (_id, _messages, onDelta) => {
      onDelta?.("答");
      onDelta?.("案");
      return { ok: true, reasoning: "先想再想" };
    },
    cancel: vi.fn(async () => undefined),
    ...overrides,
  } as AiWritingTurnDeps & { cancel: ReturnType<typeof vi.fn> };
}

const MSGS = [{ role: "user" as const, content: "hi" }];
const NOW = () => 1000;

describe("startAiWritingTurn", () => {
  it("生成中只交付正文增量，思考内容随最终结果交付", async () => {
    const partials: string[] = [];
    const turn = startAiWritingTurn({
      requestId: "r1", messages: MSGS, deps: makeDeps(), now: NOW,
      onPartial: (content) => partials.push(content),
    });
    const result = await turn.result;
    expect(result).toMatchObject({ content: "答案", reasoning: "先想再想", stopped: false, error: null, durationMs: 0 });
    expect(partials).toEqual(["答", "答案"]);
  });

  it("供应商把正文放进最终结果时以结果为准（增量兜底）", async () => {
    const deps = makeDeps({ run: async () => ({ ok: true, text: "最终正文", reasoning: "最终思考" }) });
    const result = await startAiWritingTurn({ requestId: "r1", messages: MSGS, deps, now: NOW }).result;
    expect(result.content).toBe("最终正文");
    expect(result.reasoning).toBe("最终思考");
  });

  it("用户停止：置 stopped、保留已生成片段、只取消一次", async () => {
    const gate: { release: null | (() => void) } = { release: null };
    const cancel = vi.fn(async () => undefined);
    const deps: AiWritingTurnDeps = {
      run: async (_id, _messages, onDelta) => {
        onDelta?.("半截");
        await new Promise<void>((resolve) => { gate.release = resolve; });
        // abort 后部分供应商会**正常结束**流：这里模拟不抛错。
        return { ok: true };
      },
      cancel,
    };
    const turn = startAiWritingTurn({ requestId: "r-stop", messages: MSGS, deps, now: NOW });
    await Promise.resolve();
    turn.stop();
    turn.stop();
    gate.release?.();
    const result = await turn.result;
    expect(result).toMatchObject({ content: "半截", stopped: true, error: null });
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(cancel).toHaveBeenCalledWith("r-stop");
  });

  it("主进程返回 { ok:false, error }：按失败落 error（不是空气泡/生成中断）", async () => {
    const deps = makeDeps({ run: async (_id, _m, onDelta) => { onDelta?.("先到的半句"); return { ok: false, error: "400 Invalid content type. image_url is only supported by certain models." }; } });
    const result = await startAiWritingTurn({ requestId: "r1", messages: MSGS, deps, now: NOW }).result;
    expect(result.content).toBe("先到的半句");
    expect(result.error).toContain("400");
    expect(result.error).toContain("image_url");
    expect(result.stopped).toBe(false);
  });

  it("失败：error 落到结果，已生成片段保留", async () => {
    const deps = makeDeps({ run: async (_id, _m, onDelta) => { onDelta?.("片段"); throw new Error("网络不可达"); } });
    const result = await startAiWritingTurn({ requestId: "r1", messages: MSGS, deps, now: NOW }).result;
    expect(result.content).toBe("片段");
    expect(result.error).toBe("网络不可达");
    expect(result.stopped).toBe(false);
  });

  it("请求级选项（深度思考）原样透传给 run（不传 = 不覆盖供应商默认值）", async () => {
    const seen: unknown[] = [];
    const deps: AiWritingTurnDeps = {
      run: async (_id, _m, _d, _r, options) => { seen.push(options); return { ok: true }; },
      cancel: vi.fn(async () => undefined),
    };
    await startAiWritingTurn({ requestId: "r1", messages: MSGS, deps, now: NOW, thinking: "disabled" }).result;
    await startAiWritingTurn({ requestId: "r2", messages: MSGS, deps, now: NOW }).result;
    expect(seen).toEqual([{ thinking: "disabled", streamReasoning: false }, { thinking: undefined, streamReasoning: false }]);
  });

  it("非 Error 抛出也给出可读错误", async () => {
    const deps = makeDeps({ run: async () => { throw "boom"; } });
    const result = await startAiWritingTurn({ requestId: "r1", messages: MSGS, deps, now: NOW }).result;
    expect(result.error).toBe("boom");
  });

  it("请求级模型覆盖：传 model 时透传给 run，不传时 options 不出现 model 键（行为逐字节不变）", async () => {
    const seen: Array<Record<string, unknown>> = [];
    const deps: AiWritingTurnDeps = {
      run: async (_id, _m, _d, _r, options) => { seen.push(options as unknown as Record<string, unknown>); return { ok: true }; },
      cancel: vi.fn(async () => undefined),
    };
    await startAiWritingTurn({ requestId: "r1", messages: MSGS, deps, now: NOW, model: "deepseek-v4-pro" }).result;
    await startAiWritingTurn({ requestId: "r2", messages: MSGS, deps, now: NOW }).result;
    expect(seen[0]).toEqual({ thinking: undefined, streamReasoning: false, model: "deepseek-v4-pro" });
    expect(seen[1]).toEqual({ thinking: undefined, streamReasoning: false });
    expect(Object.prototype.hasOwnProperty.call(seen[1], "model")).toBe(false);
  });
});
