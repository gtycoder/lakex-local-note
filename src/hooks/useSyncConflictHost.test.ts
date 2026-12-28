// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useSyncConflictHost, type SyncConflictHost } from "./useSyncConflictHost";
import type { SyncConflictRow } from "../lib/types";
import type { QuickNotesWorkspaceHandle } from "../features/quickNotes/QuickNotesWorkspace";

const row = (over: Partial<SyncConflictRow> = {}): SyncConflictRow => ({
  id: "c1", noteId: "n1", space: "lake", kind: "remote_wins", at: "2026-12-24T00:00:00.000Z", title: "文档", ...over,
});

let host: HTMLDivElement;
let root: Root;
let api: SyncConflictHost;
let quickNotesRef: { current: QuickNotesWorkspaceHandle | null };
const openNote = vi.fn();
const handleHistoryRestored = vi.fn();
const prepareForHistoryRestore = vi.fn(async (_noteId: string) => true);
const openQuickNoteHistory = vi.fn();
const setHistoryNoteId = vi.fn();
const setHistoryOpen = vi.fn();

function Harness() {
  api = useSyncConflictHost({
    openNote, quickNotesRef, handleHistoryRestored, prepareForHistoryRestore, openQuickNoteHistory, setHistoryNoteId, setHistoryOpen,
  });
  return null;
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  openNote.mockReset();
  handleHistoryRestored.mockReset();
  prepareForHistoryRestore.mockReset();
  prepareForHistoryRestore.mockResolvedValue(true);
  openQuickNoteHistory.mockReset();
  setHistoryNoteId.mockReset();
  setHistoryOpen.mockReset();
  quickNotesRef = { current: null };
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => root.render(createElement(Harness)));
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe("同步记录宿主回调单一来源", () => {
  it("恢复后：小记刷新对应编辑草稿，Lake 文档刷新标签/历史态", () => {
    const refresh = vi.fn(async () => undefined);
    quickNotesRef.current = { refreshAfterSyncConflictRestore: refresh } as unknown as QuickNotesWorkspaceHandle;
    act(() => api.onConflictRestored(row({ space: "quickNotes" }), { noteId: "n1", restoredFromHistory: true }));
    expect(refresh).toHaveBeenCalledWith("n1");
    expect(handleHistoryRestored).not.toHaveBeenCalled();
    act(() => api.onConflictRestored(row({ noteId: "n2" }), { noteId: "n2", restoredFromHistory: false }));
    expect(handleHistoryRestored).toHaveBeenCalledWith("n2");
  });

  it("恢复前：仅小记调用 prepareForHistoryRestore，并把保存失败结果原样返回", async () => {
    const prepare = vi.fn(async () => false);
    quickNotesRef.current = { prepareForHistoryRestore: prepare } as unknown as QuickNotesWorkspaceHandle;
    let allowed: boolean | Promise<boolean> = true;
    act(() => { allowed = api.onConflictBeforeRestore(row({ space: "quickNotes" })); });
    expect(prepare).toHaveBeenCalledWith("n1");
    expect(await allowed).toBe(false);
    // 宿主句柄尚未挂载（null）时按原语义放行，不阻断恢复
    quickNotesRef.current = null;
    expect(await api.onConflictBeforeRestore(row({ space: "quickNotes" }))).toBe(true);
    expect(await api.onConflictBeforeRestore(row({ space: "lake" }))).toBe(true);
    // 261228：Lake 文档也要先 flush 未保存编辑，保存失败必须原样阻断恢复
    expect(prepareForHistoryRestore).toHaveBeenCalledWith("n1");
    prepareForHistoryRestore.mockResolvedValueOnce(false);
    expect(await api.onConflictBeforeRestore(row({ space: "lake", noteId: "n9" }))).toBe(false);
    expect(prepareForHistoryRestore).toHaveBeenLastCalledWith("n9");
  });

  it("打开笔记 / 查看历史按空间路由（小记走小记历史面板，文档设 historyNoteId 并打开历史）", () => {
    const quick = row({ noteId: "q1", space: "quickNotes" });
    act(() => api.onConflictOpenNote(quick));
    expect(openNote).toHaveBeenCalledWith("q1");
    act(() => api.onConflictViewHistory(quick));
    expect(openQuickNoteHistory).toHaveBeenCalledWith("q1");
    expect(setHistoryNoteId).not.toHaveBeenCalled();
    act(() => api.onConflictViewHistory(row({ noteId: "d1" })));
    expect(setHistoryNoteId).toHaveBeenCalledWith("d1");
    expect(setHistoryOpen).toHaveBeenCalledWith(true);
  });
});
