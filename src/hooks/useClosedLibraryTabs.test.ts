// @vitest-environment jsdom
/** K2 状态机：重开跳过 gone、聚焦已打开页签、切空间被取消时放回栈顶、没得重开要明说。 */
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MutableRefObject } from "react";
import type { OpenTab } from "../desktop/desktopTypes";
import { useClosedLibraryTabs, type ClosedTabNoteState, type UseClosedLibraryTabsOptions } from "./useClosedLibraryTabs";

type Api = ReturnType<typeof useClosedLibraryTabs>;
let host: HTMLDivElement;
let root: Root;
let api: Api;

function Harness(props: UseClosedLibraryTabsOptions) {
  api = useClosedLibraryTabs(props);
  return null;
}

const tab = (noteId: string): OpenTab => ({ noteId, title: noteId, content: "", dirty: false, lastAccessedAt: 0 });
const openTabsRef = (tabs: OpenTab[] = []): MutableRefObject<OpenTab[]> => ({ current: tabs });
const noteState = (over: Partial<ClosedTabNoteState> = {}): ClosedTabNoteState => ({ parentId: "nb", ...over });

function mount(over: Partial<UseClosedLibraryTabsOptions> = {}) {
  const options: UseClosedLibraryTabsOptions = {
    openTabsRef: openTabsRef(),
    readNote: vi.fn(async () => noteState()),
    openNote: vi.fn(async () => true),
    focusOpenTab: vi.fn(),
    ensureLibrary: vi.fn(async () => true),
    showNotice: vi.fn(),
    ...over,
  };
  act(() => { root.render(createElement(Harness, options)); });
  return options;
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.clearAllMocks();
});

describe("K2 useClosedLibraryTabs", () => {
  it("连续触发按最近到更早恢复；回收站/已删的跳过，不打开", async () => {
    const readNote = vi.fn(async (noteId: string) => noteId === "gone" ? noteState({ trashedAt: "2026-12-31" }) : noteState());
    const openNote = vi.fn(async () => true);
    mount({ readNote, openNote });
    act(() => {
      api.rememberClosedTab({ noteId: "ok", title: "正常" });
      api.rememberClosedTab({ noteId: "gone", title: "回收站" });
    });
    expect(api.closedTabCount).toBe(2);
    let result = false;
    await act(async () => { result = await api.reopenLastClosedTab(); });
    expect(result).toBe(true);
    expect(readNote.mock.calls.map((call) => call[0])).toEqual(["gone", "ok"]);
    expect(openNote).toHaveBeenCalledTimes(1);
    expect(openNote).toHaveBeenCalledWith("ok");
    expect(api.closedTabCount).toBe(0);
  });

  it("文档已打开：只聚焦现有页签，不重读、不重复打开", async () => {
    const ref = openTabsRef([tab("a")]);
    const focusOpenTab = vi.fn();
    const readNote = vi.fn(async () => noteState());
    const openNote = vi.fn(async () => true);
    mount({ openTabsRef: ref, focusOpenTab, readNote, openNote });
    act(() => { api.rememberClosedTab({ noteId: "a", title: "A" }); });
    await act(async () => { await api.reopenLastClosedTab(); });
    expect(focusOpenTab).toHaveBeenCalledWith("a");
    expect(readNote).not.toHaveBeenCalled();
    expect(openNote).not.toHaveBeenCalled();
    expect(api.closedTabCount).toBe(0);
  });

  it("切回知识库被取消（如小记确认被拒）：不打开、条目放回栈顶", async () => {
    const ensureLibrary = vi.fn(async () => false);
    const openNote = vi.fn(async () => true);
    mount({ ensureLibrary, openNote });
    act(() => { api.rememberClosedTab({ noteId: "a", title: "A" }); });
    let result = true;
    await act(async () => { result = await api.reopenLastClosedTab(); });
    expect(result).toBe(false);
    expect(openNote).not.toHaveBeenCalled();
    expect(api.closedTabCount).toBe(1);
  });

  it("栈里全是已删文档：全部跳过并明确提示", async () => {
    const readNote = vi.fn(async () => noteState({ isPurged: true }));
    const showNotice = vi.fn();
    mount({ readNote, showNotice });
    act(() => {
      api.rememberClosedTab({ noteId: "x", title: "X" });
      api.rememberClosedTab({ noteId: "y", title: "Y" });
    });
    let result = true;
    await act(async () => { result = await api.reopenLastClosedTab(); });
    expect(result).toBe(false);
    expect(showNotice).toHaveBeenCalledWith(expect.stringContaining("没有可重新打开的页签"));
    expect(api.closedTabCount).toBe(0);
  });

  it("保存闸拦下关闭：forgetClosedTab 撤回乐观记录", () => {
    mount();
    act(() => { api.rememberClosedTab({ noteId: "a", title: "A" }); });
    expect(api.closedTabCount).toBe(1);
    act(() => { api.forgetClosedTab("a"); });
    expect(api.closedTabCount).toBe(0);
  });
});
