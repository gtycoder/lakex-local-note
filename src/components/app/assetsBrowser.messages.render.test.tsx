// @vitest-environment jsdom
/** 261228：资源页的操作结果只短暂展示；此前删除提示会一直留在页面上（用户截图）。 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const nativeMock = vi.hoisted(() => ({
  listRemovedAssets: vi.fn(),
  listMissingQuickNotes: vi.fn(),
  listMissingBodies: vi.fn(),
  deleteOrphanAsset: vi.fn(),
  copyAssetPath: vi.fn(),
  showAttachmentInFolder: vi.fn(),
  listNoteHistory: vi.fn(),
  restoreHistory: vi.fn(),
  restoreMissingBodyFromCloud: vi.fn(),
  restoreMissingQuickNoteFromCloud: vi.fn(),
  restoreMissingQuickNoteFromText: vi.fn(),
  purgeMissingBody: vi.fn(),
  purgeMissingQuickNote: vi.fn(),
  cleanNoteOrphans: vi.fn(),
}));
vi.mock("../../lib/native", () => ({ native: nativeMock }));

import { AssetsBrowser } from "./AssetsBrowser";
import { bumpWorkspaceRevision } from "../../hooks/workspaceRevision";

const ITEM = { noteId: "n1", filename: "a.png", status: "orphan" as const, orphanId: 1, size: 10, mimeType: "image/png", noteTitle: "文档A" };

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  window.localStorage.clear();
  for (const fn of Object.values(nativeMock)) fn.mockReset();
  nativeMock.listRemovedAssets.mockResolvedValueOnce([ITEM]).mockResolvedValue([]);
  nativeMock.listMissingQuickNotes.mockResolvedValue([]);
  nativeMock.listMissingBodies.mockResolvedValue([]);
  nativeMock.deleteOrphanAsset.mockResolvedValue({ deleted: true, freedBytes: 10 });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("资源页操作结果自动收起（261228）", () => {
  it("删除未引用资源的成功提示展示 4s 后消失（不再常驻）", async () => {
    await act(async () => {
      root.render(<AssetsBrowser active />);
      await Promise.resolve();
      await Promise.resolve();
    });
    const checkbox = host.querySelector<HTMLInputElement>('input[aria-label="选择 a.png"]');
    expect(checkbox).not.toBeNull();
    await act(async () => { checkbox!.click(); await Promise.resolve(); });
    const cleanup = [...document.querySelectorAll<HTMLButtonElement>("button")].find((b) => (b.textContent ?? "").trim().startsWith("清理选中"));
    expect(cleanup).toBeTruthy();
    await act(async () => { cleanup!.click(); await Promise.resolve(); });
    const confirm = [...document.querySelectorAll<HTMLButtonElement>(".asset-browser-confirm button")].find((b) => (b.textContent ?? "").trim() === "删除");
    expect(confirm).toBeTruthy();
    await act(async () => { confirm!.click(); await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); });
    const status = () => host.querySelector<HTMLElement>(".asset-browser__msg")?.textContent ?? "";
    expect(status()).toContain("已删除 1 个未引用资源");
    await act(async () => { await vi.advanceTimersByTimeAsync(3999); });
    expect(status()).toContain("已删除 1 个未引用资源");
    await act(async () => { await vi.advanceTimersByTimeAsync(1); });
    expect(status()).toBe("");
  });

  it("读取中计数显示 … 而非 0；失败后 4s 仍有持久错误与重试，不显示假空态", async () => {
    let rejectRemoved: ((reason?: unknown) => void) | undefined;
    nativeMock.listRemovedAssets.mockReset();
    nativeMock.listRemovedAssets.mockImplementationOnce(() => new Promise((_resolve, reject) => { rejectRemoved = reject; }));
    nativeMock.listRemovedAssets.mockResolvedValueOnce([]);
    await act(async () => { root.render(<AssetsBrowser active />); await Promise.resolve(); await Promise.resolve(); });
    const tabsText = () => host.querySelector(".asset-browser__status")?.textContent ?? "";
    expect(tabsText()).toContain("可删…");
    expect(tabsText()).not.toContain("可删0");
    expect(host.textContent).not.toContain("没有被移除的资源文件");
    await act(async () => { rejectRemoved?.(new Error("ipc down")); await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); });
    expect(host.textContent).toContain("读取资源失败");
    await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
    expect(host.textContent).toContain("读取资源失败");
    expect(host.textContent).not.toContain("没有被移除的资源文件");
    const retry = [...host.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent?.trim() === "重试");
    expect(retry).toBeTruthy();
    await act(async () => { retry!.click(); await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); });
    expect(host.textContent).toContain("没有被移除的资源文件");
  });

  it("切换来源页签会清掉不可见项的勾选（清理选中禁用）", async () => {
    const quickItem = { noteId: "q1", filename: "q.png", status: "orphan" as const, orphanId: 5, size: 20, mimeType: "image/png", noteTitle: "小记A", space: "quickNotes" as const, noteSpace: "quick" as const };
    nativeMock.listRemovedAssets.mockReset().mockResolvedValue([ITEM, quickItem]);
    await act(async () => { root.render(<AssetsBrowser active />); await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); });
    const cleanup = () => [...host.querySelectorAll<HTMLButtonElement>("button")].find((b) => (b.textContent ?? "").trim().startsWith("清理选中"))!;
    await act(async () => { host.querySelector<HTMLInputElement>('input[aria-label="选择 a.png"]')!.click(); await Promise.resolve(); });
    expect(cleanup().disabled).toBe(false);
    expect(cleanup().textContent).toContain("1");
    const quickTab = [...host.querySelectorAll<HTMLButtonElement>(".asset-browser__source button")].find((b) => (b.textContent ?? "").includes("小记"))!;
    await act(async () => { quickTab.click(); await Promise.resolve(); await Promise.resolve(); });
    expect(cleanup().disabled).toBe(true);
    expect(cleanup().textContent?.trim()).toBe("清理选中");
    expect(host.querySelector<HTMLInputElement>('input[aria-label="全选可删资源"]')!.checked).toBe(false);
  });

  it("缺小记彻底删除后同时刷新可删列表 / 缺正文列表（不再只刷自己）", async () => {
    const quickDoc = { id: "q1", previewText: "缺正文小记", recovery: "none" as const, hasTextCache: false, imageCount: 0, updatedAt: "" };
    nativeMock.listRemovedAssets.mockReset().mockResolvedValue([]);
    nativeMock.listMissingQuickNotes.mockReset().mockResolvedValueOnce([quickDoc]).mockResolvedValue([]);
    nativeMock.purgeMissingQuickNote.mockResolvedValue(undefined);
    await act(async () => { root.render(<AssetsBrowser active />); await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); });
    expect(nativeMock.listRemovedAssets).toHaveBeenCalledTimes(1);
    const qbodyTab = [...host.querySelectorAll<HTMLButtonElement>(".ln-tabs__item")].find((b) => (b.textContent ?? "").includes("缺小记"))!;
    await act(async () => { qbodyTab.click(); await Promise.resolve(); });
    const purge = host.querySelector<HTMLButtonElement>('button[aria-label="彻底删除"]')!;
    expect(purge).not.toBeNull();
    await act(async () => { purge.click(); await Promise.resolve(); });
    const confirm = [...document.querySelectorAll<HTMLButtonElement>(".asset-browser-confirm button")].find((b) => (b.textContent ?? "").trim() === "彻底删除")!;
    expect(confirm).toBeTruthy();
    await act(async () => { confirm.click(); await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); });
    expect(nativeMock.purgeMissingQuickNote).toHaveBeenCalledWith("q1");
    expect(nativeMock.listRemovedAssets.mock.calls.length).toBeGreaterThanOrEqual(2);
    expect(nativeMock.listMissingQuickNotes.mock.calls.length).toBeGreaterThanOrEqual(2);
  });

  it("全局数据版本变化（同步完成 / 其它窗口 / 定时清理）会重拉三个读流", async () => {
    await act(async () => { root.render(<AssetsBrowser active />); await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); });
    const before = nativeMock.listRemovedAssets.mock.calls.length;
    await act(async () => { bumpWorkspaceRevision(); await Promise.resolve(); });
    await act(async () => { await vi.advanceTimersByTimeAsync(160); await Promise.resolve(); });
    await act(async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); });
    expect(nativeMock.listRemovedAssets.mock.calls.length).toBeGreaterThan(before);
    expect(nativeMock.listMissingBodies.mock.calls.length).toBeGreaterThanOrEqual(2);
    expect(nativeMock.listMissingQuickNotes.mock.calls.length).toBeGreaterThanOrEqual(2);
  });
});
