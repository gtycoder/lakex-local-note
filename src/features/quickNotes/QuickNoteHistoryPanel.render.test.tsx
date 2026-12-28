// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  listQuickNoteHistory: vi.fn(async (): Promise<unknown[]> => []),
  previewQuickNoteHistory: vi.fn(async () => null as { createdAt: string; contentHash: string; text: string; body: string } | null),
  restoreQuickNoteHistory: vi.fn(async () => "q1"),
  deleteQuickNoteHistory: vi.fn(async () => undefined),
  readQuickNote: vi.fn(async () => ({ contentHash: "current-hash" })),
}));
vi.mock("../../lib/native", () => ({ native: h }));
vi.mock("../../components/app/NoteDocPreview", () => ({ NoteDocPreview: () => null }));

import { QuickNoteHistoryPanel } from "./QuickNoteHistoryPanel";
import { bumpWorkspaceRevision } from "../../hooks/workspaceRevision";

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
const flush = (ms = 20) => act(async () => { await new Promise<void>((resolve) => setTimeout(resolve, ms)); });

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  h.listQuickNoteHistory.mockReset().mockResolvedValue([
    { id: 9, createdAt: "2026-12-24T01:00:00.000Z", size: 2048, contentHash: "hash-old", refCount: 1, filePath: "quick-notes/history/q1/x.body.gz", protectedUntil: new Date(Date.now() + 30 * 86_400_000).toISOString() },
  ]);
  h.previewQuickNoteHistory.mockReset().mockResolvedValue({ createdAt: "2026-12-24T01:00:00.000Z", contentHash: "hash-old", text: "旧版", body: "<p>旧版</p>" });
  h.restoreQuickNoteHistory.mockReset().mockResolvedValue("q1");
  h.deleteQuickNoteHistory.mockReset().mockResolvedValue(undefined);
  h.readQuickNote.mockReset().mockResolvedValue({ contentHash: "current-hash" });
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("QuickNoteHistoryPanel（261224）", () => {
  it("列历史快照、点行预览；有保护期徽标", async () => {
    act(() => root.render(createElement(QuickNoteHistoryPanel, { noteId: "q1", onClose: vi.fn(), onRestored: vi.fn() })));
    await flush();
    expect(h.listQuickNoteHistory).toHaveBeenCalledWith("q1");
    expect(document.body.textContent).toContain("2.0 KB");
    expect(document.body.textContent).toContain("快照保留");
    const preview = document.querySelector<HTMLElement>('[aria-label^="预览快照"]')!;
    expect(preview).toBeTruthy();
    act(() => preview.click());
    await flush();
    expect(h.previewQuickNoteHistory).toHaveBeenCalledWith(9);
    expect(document.querySelector(".history-preview-inline-title")?.textContent).toContain("2.0 KB");
    expect(document.querySelector('[role="listbox"]')).toBeTruthy();
    expect(document.querySelector('[role="option"][aria-selected="true"]')).toBeTruthy();
  });

  it("删除快照需确认；确认后走 IPC 并刷新列表", async () => {
    act(() => root.render(createElement(QuickNoteHistoryPanel, { noteId: "q1", onClose: vi.fn(), onRestored: vi.fn() })));
    await flush();
    const del = document.querySelector<HTMLButtonElement>('button[aria-label="删除快照"]')!;
    act(() => del.click());
    await flush();
    expect(h.deleteQuickNoteHistory).not.toHaveBeenCalled();
    expect(del.disabled).toBe(true); // 等确认期间禁止重复动作
    const confirm = [...document.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent?.trim() === "删除");
    expect(confirm).toBeTruthy();
    act(() => confirm!.click());
    await flush();
    expect(h.deleteQuickNoteHistory).toHaveBeenCalledWith(9);
    expect(h.listQuickNoteHistory.mock.calls.length).toBeGreaterThan(1);
    expect(del.disabled).toBe(false);
  });

  it("取消删除：不发 IPC，按钮恢复可用", async () => {
    act(() => root.render(createElement(QuickNoteHistoryPanel, { noteId: "q1", onClose: vi.fn(), onRestored: vi.fn() })));
    await flush();
    act(() => document.querySelector<HTMLButtonElement>('button[aria-label="删除快照"]')!.click());
    await flush();
    const cancel = [...document.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent?.trim() === "取消");
    expect(cancel).toBeTruthy();
    act(() => cancel!.click());
    await flush();
    expect(h.deleteQuickNoteHistory).not.toHaveBeenCalled();
    expect(document.querySelector<HTMLButtonElement>('button[aria-label="删除快照"]')!.disabled).toBe(false);
  });

  it("空列表给明确空态", async () => {
    h.listQuickNoteHistory.mockResolvedValueOnce([]);
    act(() => root.render(createElement(QuickNoteHistoryPanel, { noteId: "q1", onClose: vi.fn(), onRestored: vi.fn() })));
    await flush();
    expect(document.body.textContent).toContain("暂无历史快照");
  });

  it("261228：全局数据版本变化后重读历史（同步完成 / 定时清理）", async () => {
    act(() => root.render(createElement(QuickNoteHistoryPanel, { noteId: "q1", onClose: vi.fn(), onRestored: vi.fn() })));
    await flush();
    const before = h.listQuickNoteHistory.mock.calls.length;
    act(() => { bumpWorkspaceRevision(); });
    await flush(220);
    expect(h.listQuickNoteHistory.mock.calls.length).toBeGreaterThan(before);
  });
});
