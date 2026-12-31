// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QUICK_NOTE_SEARCH_DEBOUNCE_MS, useQuickNoteSearch, type QuickNoteSearchApi } from "./useQuickNoteSearch";

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
const apiRef: { current: QuickNoteSearchApi | null } = { current: null };

function Harness() {
  const api = useQuickNoteSearch();
  apiRef.current = api;
  return createElement("input", {
    value: api.searchInput,
    "aria-label": "搜索小记",
    onChange: (event: { target: { value: string } }) => api.setSearchInput(event.target.value),
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => root.render(createElement(Harness)));
});
afterEach(() => { act(() => root.unmount()); host.remove(); vi.useRealTimers(); vi.unstubAllGlobals(); apiRef.current = null; });

const type = (value: string) => act(() => apiRef.current!.setSearchInput(value));
const advance = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });

describe("小记空间内搜索防抖（Q6）", () => {
  it("输入后 220ms 防抖才更新查询；连续输入合并为最后一次", () => {
    expect(apiRef.current!.searchQuery).toBe("");
    type("牛");
    advance(QUICK_NOTE_SEARCH_DEBOUNCE_MS - 1);
    expect(apiRef.current!.searchQuery).toBe("");
    type("牛奶"); // 重新计时
    advance(QUICK_NOTE_SEARCH_DEBOUNCE_MS - 1);
    expect(apiRef.current!.searchQuery).toBe("");
    advance(1);
    expect(apiRef.current!.searchQuery).toBe("牛奶");
    expect(apiRef.current!.searchInput).toBe("牛奶");
  });

  it("Enter 立即提交（取消防抖），不必等 220ms", () => {
    type("香蕉 ");
    act(() => apiRef.current!.commit());
    expect(apiRef.current!.searchQuery).toBe("香蕉");
    advance(QUICK_NOTE_SEARCH_DEBOUNCE_MS + 10);
    expect(apiRef.current!.searchQuery).toBe("香蕉");
  });

  it("中文输入法组合期间不提交，compositionend 后再排防抖", () => {
    type("苹果");
    advance(QUICK_NOTE_SEARCH_DEBOUNCE_MS);
    expect(apiRef.current!.searchQuery).toBe("苹果");
    act(() => apiRef.current!.onCompositionStart());
    type("苹果pi");
    advance(QUICK_NOTE_SEARCH_DEBOUNCE_MS + 50);
    expect(apiRef.current!.searchQuery).toBe("苹果"); // 组合中不打断
    act(() => apiRef.current!.onCompositionEnd());
    advance(QUICK_NOTE_SEARCH_DEBOUNCE_MS);
    expect(apiRef.current!.searchQuery).toBe("苹果pi");
  });

  it("清空只清输入与查询（搜索框保持打开）；打开回填上次查询；关闭复位", () => {
    type("牛奶");
    act(() => apiRef.current!.commit());
    act(() => apiRef.current!.open());
    expect(apiRef.current!.searchOpen).toBe(true);
    expect(apiRef.current!.searchInput).toBe("牛奶");
    act(() => apiRef.current!.clear());
    expect(apiRef.current!.searchInput).toBe("");
    expect(apiRef.current!.searchQuery).toBe("");
    expect(apiRef.current!.searchOpen).toBe(true);
    type("苹果");
    act(() => apiRef.current!.commit());
    act(() => apiRef.current!.close());
    expect(apiRef.current!.searchOpen).toBe(false);
    expect(apiRef.current!.searchInput).toBe("");
    expect(apiRef.current!.searchQuery).toBe("");
    // 关闭时的在途防抖不得把查询写回来
    type("香蕉");
    act(() => apiRef.current!.close());
    advance(QUICK_NOTE_SEARCH_DEBOUNCE_MS + 10);
    expect(apiRef.current!.searchInput).toBe("");
    expect(apiRef.current!.searchQuery).toBe("");
  });
});
