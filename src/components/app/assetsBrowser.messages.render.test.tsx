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
});
