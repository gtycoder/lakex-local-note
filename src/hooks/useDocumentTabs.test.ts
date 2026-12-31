// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useDocumentTabs, type DocumentTabLike } from "./useDocumentTabs";
import type { PersistOutcome } from "./useSavePipeline";

type Tab = DocumentTabLike;
let closeTab: ((id: string) => Promise<boolean>) | null = null;
let setActiveSpy: ReturnType<typeof vi.fn> = vi.fn();
const refs: { current: Tab[] } = { current: [] };
const saveTimersRef = { current: new Map<string, number>() };

function Harness({ persistTab, activeNoteId = "a" }: { persistTab: (id: string, title?: string, content?: string) => Promise<PersistOutcome>; activeNoteId?: string | null }) {
  const api = useDocumentTabs<Tab>({
    tabsRef: refs,
    activeNoteId,
    setTabs: ((updater: unknown) => {
      refs.current = typeof updater === "function" ? (updater as (t: Tab[]) => Tab[])(refs.current) : (updater as Tab[]);
    }) as never,
    setActiveNoteId: setActiveSpy as never,
    setSaveState: () => {},
    saveTimers: saveTimersRef,
    persistTab,
    clearScrollMemory: () => {},
  });
  closeTab = api.closeTab;
  return null;
}

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
  refs.current = [{ noteId: "a", title: "A", content: "va", dirty: true, lastAccessedAt: 1 }];
  setActiveSpy = vi.fn();
});
afterEach(() => { act(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); closeTab = null; });

describe("useDocumentTabs 关闭契约（审计 F01）", () => {
  it("persistTab 失败 → 脏标签留在原文档，不关闭", async () => {
    const persistTab = vi.fn(async (): Promise<PersistOutcome> => ({ ok: false }));
    act(() => root.render(createElement(Harness, { persistTab })));
    let closed = true;
    await act(async () => { closed = await closeTab!("a"); });
    expect(closed).toBe(false);
    expect(persistTab).toHaveBeenCalledTimes(1);
    expect(refs.current.map((t) => t.noteId)).toEqual(["a"]);
  });

  it("persistTab 成功 → 关闭", async () => {
    const persistTab = vi.fn(async (): Promise<PersistOutcome> => ({ ok: true }));
    act(() => root.render(createElement(Harness, { persistTab })));
    let closed = false;
    await act(async () => { closed = await closeTab!("a"); });
    expect(closed).toBe(true);
    expect(refs.current).toEqual([]);
  });

  it("blocked（文档已在回收站，只读）→ 允许关闭", async () => {
    const persistTab = vi.fn(async (): Promise<PersistOutcome> => ({ ok: false, blocked: true }));
    act(() => root.render(createElement(Harness, { persistTab })));
    let closed = false;
    await act(async () => { closed = await closeTab!("a"); });
    expect(closed).toBe(true);
    expect(refs.current).toEqual([]);
  });
});

describe("261221 多标签切换空白排查：关闭标签只选同空间邻居", () => {
  it("library 与 diary 混开：关闭 active library 标签不会把 active 选到 diary", async () => {
    refs.current = [
      { noteId: "a", title: "A", content: "", dirty: false, lastAccessedAt: 1, space: "library" },
      { noteId: "d", title: "D", content: "", dirty: false, lastAccessedAt: 2, space: "diary" },
      { noteId: "b", title: "B", content: "", dirty: false, lastAccessedAt: 3, space: "library" },
    ];
    const persistTab = vi.fn(async (): Promise<PersistOutcome> => ({ ok: true }));
    act(() => root.render(createElement(Harness, { persistTab, activeNoteId: "a" })));
    await act(async () => { await closeTab!("a"); });
    expect(setActiveSpy).toHaveBeenLastCalledWith("b");
  });

  it("没有同空间邻居时把 active 清空（不能留旧 id 或选别空间的 tab）", async () => {
    refs.current = [
      { noteId: "a", title: "A", content: "", dirty: false, lastAccessedAt: 1, space: "library" },
      { noteId: "d", title: "D", content: "", dirty: false, lastAccessedAt: 2, space: "diary" },
    ];
    const persistTab = vi.fn(async (): Promise<PersistOutcome> => ({ ok: true }));
    act(() => root.render(createElement(Harness, { persistTab, activeNoteId: "a" })));
    await act(async () => { await closeTab!("a"); });
    expect(setActiveSpy).toHaveBeenLastCalledWith(null);
  });
});
