// @vitest-environment jsdom
/**
 * 261226 退出闸回归：beforeunload 拦下脏内容后必须「先保存，再自动续一次退出」。
 * 旧实现只 event.preventDefault() + void persistTab() ⇒ Electron 静默取消这次退出，save 完成后
 * 再也没人重发退出请求 → 窗口无响应、只能强制退出（正式版首次安装后偶发）。
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useDesktopLifecycle, type UseDesktopLifecycleOptions } from "./useDesktopLifecycle";

let host: HTMLDivElement;
let root: Root;
let quitAfterSave: ReturnType<typeof vi.fn>;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  quitAfterSave = vi.fn();
  (window as unknown as { lakeNative: { quitAfterSave: typeof quitAfterSave; saveDraftJournal: (entry: unknown) => Promise<void> } }).lakeNative = {
    quitAfterSave,
    saveDraftJournal: vi.fn(async () => undefined),
  };
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  delete (window as unknown as { lakeNative?: unknown }).lakeNative;
});

type Options = UseDesktopLifecycleOptions;

function baseOptions(overrides: Partial<Options> = {}): Options {
  return {
    syncToast: null,
    syncBtnRef: { current: null },
    setSyncAnchorRect: () => {},
    activeNoteId: null,
    conflictSnapshotCount: 0,
    historyOpen: false,
    setActiveHistoryCount: () => {},
    openTabs: [],
    setPinnedNoteIds: () => {},
    theme: "light",
    setSettings: () => {},
    setSearchPanelQuery: () => {},
    setSearchPanelOpen: () => {},
    flushTimers: () => {},
    openTabsRef: { current: [] },
    draftTimers: { current: new Map() },
    saveTimers: { current: new Map() },
    layoutWidthsRef: { current: { sidebar: 220, outline: 200 } },
    quickNotesDirty: false,
    persistTab: vi.fn(async () => ({ ok: true })),
    captureContent: () => "",
    isSaveFailed: () => false,
    ...overrides,
  } as unknown as Options;
}

function Hook({ options }: { options: Options }) {
  useDesktopLifecycle(options);
  return null;
}

async function fireBeforeUnload(): Promise<Event> {
  const event = new Event("beforeunload", { cancelable: true });
  await act(async () => { window.dispatchEvent(event); });
  return event;
}

describe("退出闸：保存完成后自动续退（261226）", () => {
  it("脏文档：拦下 → persistTab 成功 → quitAfterSave 被调用", async () => {
    const tabs = [{ noteId: "n1", title: "文档", content: "旧", dirty: true, lastAccessedAt: 0 }];
    const openTabsRef = { current: tabs } as unknown as Options["openTabsRef"];
    const persistTab = vi.fn(async (noteId: string) => {
      openTabsRef.current = openTabsRef.current.map((tab) => tab.noteId === noteId ? { ...tab, dirty: false } : tab);
      return { ok: true as const };
    });
    const options = baseOptions({ openTabs: tabs, openTabsRef, persistTab });
    act(() => root.render(<Hook options={options} />));
    const event = await fireBeforeUnload();
    expect(event.defaultPrevented).toBe(true);
    expect(persistTab).toHaveBeenCalledWith("n1");
    await vi.waitFor(() => expect(quitAfterSave).toHaveBeenCalledTimes(1));
  });

  it("脏小记：走 confirmLeave 同一保存闸，保存后自动续退", async () => {
    const saveQuickNotesBeforeQuit = vi.fn(async () => {
      options.quickNotesDirty = false;
      root.render(<Hook options={options} />);
      return true;
    });
    const options = baseOptions({ quickNotesDirty: true, saveQuickNotesBeforeQuit });
    act(() => root.render(<Hook options={options} />));
    const event = await fireBeforeUnload();
    expect(event.defaultPrevented).toBe(true);
    expect(saveQuickNotesBeforeQuit).toHaveBeenCalledTimes(1);
    await vi.waitFor(() => expect(quitAfterSave).toHaveBeenCalledTimes(1));
  });

  it("本轮 persistTab 失败（非外部冲突）：按 261114 裁决允许丢弃并续退", async () => {
    const failedSaves = new Set<string>();
    const tabs = [{ noteId: "n1", title: "文档", content: "旧", dirty: true, lastAccessedAt: 0 }];
    const openTabsRef = { current: tabs } as unknown as Options["openTabsRef"];
    const persistTab = vi.fn(async () => { failedSaves.add("n1"); return { ok: false as const }; });
    const options = baseOptions({ openTabs: tabs, openTabsRef, persistTab, isSaveFailed: (id) => failedSaves.has(id) });
    act(() => root.render(<Hook options={options} />));
    const event = await fireBeforeUnload();
    expect(event.defaultPrevented).toBe(true);
    await vi.waitFor(() => expect(quitAfterSave).toHaveBeenCalledTimes(1));
  });

  it("外部改动冲突：留给用户三选项，不自动续退", async () => {
    const tabs = [{ noteId: "n1", title: "文档", content: "旧", dirty: true, lastAccessedAt: 0 }];
    const openTabsRef = { current: tabs } as unknown as Options["openTabsRef"];
    const persistTab = vi.fn(async () => ({ ok: false as const, externalChanged: { diskHash: "abc" } }));
    const options = baseOptions({ openTabs: tabs, openTabsRef, persistTab });
    act(() => root.render(<Hook options={options} />));
    await fireBeforeUnload();
    await new Promise((resolve) => setTimeout(resolve, 80));
    expect(quitAfterSave).not.toHaveBeenCalled();
  });

  it("本地 Markdown 脏内容：退出前保存成功并自动续退（261229）", async () => {
    const saveLocalMarkdownBeforeQuit = vi.fn(async () => {
      options.localMarkdownDirty = false;
      root.render(<Hook options={options} />);
      return true;
    });
    const options = baseOptions({ localMarkdownDirty: true, saveLocalMarkdownBeforeQuit });
    act(() => root.render(<Hook options={options} />));
    const event = await fireBeforeUnload();
    expect(event.defaultPrevented).toBe(true);
    expect(saveLocalMarkdownBeforeQuit).toHaveBeenCalledTimes(1);
    await vi.waitFor(() => expect(quitAfterSave).toHaveBeenCalledTimes(1));
  });

  it("本地 Markdown 保存冲突/失败：留在窗口，不自动续退（261229）", async () => {
    const saveLocalMarkdownBeforeQuit = vi.fn(async () => false);
    const options = baseOptions({ localMarkdownDirty: true, saveLocalMarkdownBeforeQuit });
    act(() => root.render(<Hook options={options} />));
    const event = await fireBeforeUnload();
    expect(event.defaultPrevented).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 80));
    expect(saveLocalMarkdownBeforeQuit).toHaveBeenCalledTimes(1);
    expect(quitAfterSave).not.toHaveBeenCalled();
  });
});
