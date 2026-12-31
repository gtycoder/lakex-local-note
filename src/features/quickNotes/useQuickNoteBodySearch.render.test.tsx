// @vitest-environment jsdom
import { act, createElement, useState } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { QuickNoteBodySearchHit } from "../../core/quickNoteSearch";

const api = vi.hoisted(() => ({ searchQuickNotes: vi.fn() }));
vi.mock("../../lib/native", () => ({ native: api }));

import { useQuickNoteBodySearch } from "./useQuickNoteBodySearch";
import type { QuickNoteBodySearchState } from "./useQuickNoteBodySearch";

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
const stateRef: { current: QuickNoteBodySearchState | null } = { current: null };
let setQuery: (value: string) => void = () => undefined;

function QueryHarness({ initial }: { initial: string }) {
  const [value, setValue] = useState(initial);
  setQuery = setValue;
  stateRef.current = useQuickNoteBodySearch(value);
  return createElement("div", null, value);
}

const deferred = <T,>() => {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
};

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); vi.clearAllMocks(); vi.unstubAllGlobals(); });

async function mount(initial = "") {
  await act(async () => { root.render(createElement(QueryHarness, { initial })); await Promise.resolve(); });
}
async function change(value: string) {
  await act(async () => { setQuery(value); await Promise.resolve(); });
}
async function flush() { await act(async () => { await Promise.resolve(); await Promise.resolve(); }); }

describe("useQuickNoteBodySearch（Q6b 正文搜索）", () => {
  it("空查询 idle 不发起 IPC；查询发起 loading，成功后给出 hits（id → snippet）", async () => {
    const pending = deferred<QuickNoteBodySearchHit[]>();
    api.searchQuickNotes.mockImplementationOnce(() => pending.promise);
    await mount("");
    expect(api.searchQuickNotes).not.toHaveBeenCalled();
    expect(stateRef.current).toMatchObject({ status: "idle", pending: false, error: null });

    await change("牛奶");
    // 刚提交查询的第一帧：pending=true（空态不得误报「无结果」）
    expect(stateRef.current!.pending).toBe(true);
    expect(stateRef.current!.status).toBe("loading");
    await act(async () => { pending.resolve([{ id: "q1", snippet: "买 <mark>牛奶</mark>" }]); await Promise.resolve(); });
    await flush();
    expect(api.searchQuickNotes).toHaveBeenCalledWith("牛奶", 200);
    expect(stateRef.current!.status).toBe("ready");
    expect(stateRef.current!.pending).toBe(false);
    expect(stateRef.current!.hits.get("q1")).toBe("买 <mark>牛奶</mark>");
    expect(stateRef.current!.error).toBeNull();
  });

  it("过期响应丢弃：旧查询晚回不覆盖新查询结果", async () => {
    const first = deferred<QuickNoteBodySearchHit[]>();
    const second = deferred<QuickNoteBodySearchHit[]>();
    api.searchQuickNotes.mockImplementationOnce(() => first.promise).mockImplementationOnce(() => second.promise);
    await mount("");
    await change("旧词");
    await flush();
    await change("新词");
    await flush();
    await act(async () => { second.resolve([{ id: "q2", snippet: "新" }]); await Promise.resolve(); });
    expect(stateRef.current!.hits.get("q2")).toBe("新");
    await act(async () => { first.resolve([{ id: "q1", snippet: "旧" }]); await Promise.resolve(); });
    expect(stateRef.current!.hits.has("q1")).toBe(false);
    expect(stateRef.current!.hits.get("q2")).toBe("新");
  });

  it("失败：状态 error + 可读原因、清空 hits（降级由工作区展示）；retry 重发当前查询并恢复", async () => {
    api.searchQuickNotes.mockRejectedValueOnce(new Error("索引坏了"));
    await mount("");
    await change("牛奶");
    await flush();
    expect(stateRef.current!.status).toBe("error");
    expect(stateRef.current!.pending).toBe(false);
    expect(stateRef.current!.hits.size).toBe(0);
    expect(stateRef.current!.error).toContain("索引坏了");
    const retried = deferred<QuickNoteBodySearchHit[]>();
    api.searchQuickNotes.mockImplementationOnce(() => retried.promise);
    await act(async () => { stateRef.current!.retry(); await Promise.resolve(); });
    expect(stateRef.current!.pending).toBe(true);
    await act(async () => { retried.resolve([{ id: "q1", snippet: "<mark>牛奶</mark>" }]); await Promise.resolve(); });
    await flush();
    expect(api.searchQuickNotes).toHaveBeenCalledTimes(2);
    expect(stateRef.current!.status).toBe("ready");
    expect(stateRef.current!.hits.get("q1")).toBe("<mark>牛奶</mark>");
  });

  it("超长查询（>500 字）不发起 IPC：status=skipped、hits 为空、不报错", async () => {
    await mount("");
    await change("字".repeat(501));
    await flush();
    expect(api.searchQuickNotes).not.toHaveBeenCalled();
    expect(stateRef.current!.status).toBe("skipped");
    expect(stateRef.current!.pending).toBe(false);
    expect(stateRef.current!.hits.size).toBe(0);
    expect(stateRef.current!.error).toBeNull();
  });

  it("清空查询：立即 idle、清空 hits；在途响应作废", async () => {
    const pending = deferred<QuickNoteBodySearchHit[]>();
    api.searchQuickNotes.mockImplementationOnce(() => pending.promise);
    await mount("");
    await change("牛奶");
    await flush();
    expect(stateRef.current!.pending).toBe(true);
    await change("");
    expect(stateRef.current!.status).toBe("idle");
    expect(stateRef.current!.pending).toBe(false);
    expect(stateRef.current!.hits.size).toBe(0);
    await act(async () => { pending.resolve([{ id: "q1", snippet: "迟到" }]); await Promise.resolve(); });
    expect(stateRef.current!.hits.size).toBe(0);
  });
});
