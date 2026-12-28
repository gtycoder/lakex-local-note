// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  getNoteInfo: vi.fn(async () => ({ contentHash: "hash" })),
  listNoteHistory: vi.fn(async (): Promise<unknown[]> => []),
  listNoteOrphans: vi.fn(async () => [{ filename: "shot.png", size: 1234, mimeType: "image/png", protectedByHistory: false }]),
  previewNoteOrphan: vi.fn(async () => ({ kind: "image", data: "data:image/png;base64,AAAA", size: 1234 })),
  previewHistorySnapshot: vi.fn(async () => null),
  createHistorySnapshot: vi.fn(),
  restoreHistory: vi.fn(),
  deleteHistory: vi.fn(),
  cleanNoteOrphans: vi.fn(),
}));
vi.mock("../../lib/native", () => ({ native: h }));
vi.mock("./HistorySnapshotPreview", () => ({ HistorySnapshotPreview: () => null }));
vi.mock("./NoteDocPreview", () => ({ NoteDocPreview: () => null }));

import { HistoryPanel } from "./HistoryPanel";

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
const flush = (ms = 20) => act(async () => { await new Promise<void>((resolve) => setTimeout(resolve, ms)); });

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  (h as unknown as { assetToken?: string }).assetToken = "tok";
  (window as unknown as { lakeNative?: unknown }).lakeNative = h;
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  delete (window as unknown as { lakeNative?: unknown }).lakeNative;
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("HistoryPanel · 回收站孤儿图片预览（task-31）", () => {
  it("图片预览走资源服务 ?w=1024 缩略档（含 token），不读 base64；失败回落原图一次后占位", async () => {
    act(() => root.render(createElement(HistoryPanel, { open: true, noteId: "n1", onClose: vi.fn(), onRestored: vi.fn() })));
    await flush();
    const orphanTab = [...document.querySelectorAll<HTMLButtonElement>(".ln-tabs__item")].find((b) => b.textContent?.includes("未引用文件"))!;
    act(() => orphanTab.click());
    await flush();
    const file = [...document.querySelectorAll< HTMLElement >(".ln-list-item__text")].find((e) => e.textContent === "shot.png")!;
    act(() => file.click());
    await flush();

    expect(h.previewNoteOrphan).not.toHaveBeenCalled();
    const img = document.querySelector<HTMLImageElement>(".history-preview-image")!;
    expect(img).not.toBeNull();
    const url = new URL(img.src);
    expect(url.searchParams.get("w")).toBe("1024");
    expect(url.searchParams.get("token")).toBe("tok");

    act(() => img.dispatchEvent(new Event("error", { bubbles: true })));
    const fallback = document.querySelector<HTMLImageElement>(".history-preview-image")!;
    const fallbackUrl = new URL(fallback.src);
    expect(fallbackUrl.searchParams.get("w")).toBeNull();
    expect(fallbackUrl.searchParams.get("token")).toBe("tok");

    act(() => fallback.dispatchEvent(new Event("error", { bubbles: true })));
    await flush();
    expect(document.querySelector(".history-preview-image")).toBeNull();
    expect(document.querySelector(".history-preview-text")?.textContent).toBe("图片加载失败");
  });

  it("D3 提示迁移：动作按钮/预览行走 Tooltip（原生 title 摘除、aria-label 保留），快照徽标说明仍是原生 title", async () => {
    h.listNoteHistory.mockResolvedValueOnce([{
      id: 7, createdAt: "2026-11-10T10:00:00.000Z", size: 2048, contentHash: "hash",
      refCount: 1, filePath: "/tmp/snap", protectedUntil: null, kind: "doc",
    }]);
    act(() => root.render(createElement(HistoryPanel, { open: true, noteId: "n1", onClose: vi.fn(), onRestored: vi.fn() })));
    await flush();

    const create = [...document.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent?.includes("创建快照"))!;
    expect(create.hasAttribute("title")).toBe(false);

    // 快照行预览主区 = div：迁到 Tooltip 后用提示文字补可访问名（原 aria-label 不存在）
    const main = document.querySelector<HTMLElement>(".ln-row2__main")!;
    expect(main.getAttribute("aria-label")).toContain("预览快照：");
    expect(main.hasAttribute("title")).toBe(false);

    const restore = document.querySelector<HTMLButtonElement>('button[aria-label="恢复此版本"]')!;
    expect(restore.hasAttribute("title")).toBe(false);
    expect(restore.getAttribute("aria-label")).toBe("恢复此版本");
    const remove = document.querySelector<HTMLButtonElement>('button[aria-label="删除快照"]')!;
    expect(remove.hasAttribute("title")).toBe(false);

    // 快照徽标 = 长说明、非交互 ⇒ 保留原生 title（由全局 NativeTitleTips 转气泡）
    const current = [...document.querySelectorAll<HTMLElement>(".badge")].find((el) => el.textContent?.trim() === "当前")!;
    expect(current.getAttribute("title")).toContain("正文与当前已保存版本一致");

    const orphanTab = [...document.querySelectorAll<HTMLButtonElement>(".ln-tabs__item")].find((b) => b.textContent?.includes("未引用文件"))!;
    act(() => orphanTab.click());
    await flush();
    const file = [...document.querySelectorAll<HTMLElement>(".ln-list-item__text")].find((e) => e.textContent === "shot.png")!;
    expect(file.hasAttribute("title")).toBe(false);
    expect(file.getAttribute("aria-label")).toBe("预览文件 shot.png");
    const clean = document.querySelector<HTMLButtonElement>('button[aria-label="清理该文件"]')!;
    expect(clean.hasAttribute("title")).toBe(false);
  });
});

describe("HistoryPanel · 首开即加载未引用文件（261228）", () => {
  it("不点页签也请求未引用文件；加载期间计数不显示 0，两个数据流都能落地", async () => {
    let resolveHistory: ((value: unknown[]) => void) | undefined;
    let resolveOrphans: ((value: Array<{ filename: string; size: number; mimeType: string; protectedByHistory: boolean }>) => void) | undefined;
    h.listNoteHistory.mockImplementationOnce(() => new Promise<unknown[]>((resolve) => { resolveHistory = resolve; }));
    h.listNoteOrphans.mockImplementationOnce(() => new Promise<Array<{ filename: string; size: number; mimeType: string; protectedByHistory: boolean }>>((resolve) => { resolveOrphans = resolve; }));
    act(() => root.render(createElement(HistoryPanel, { open: true, noteId: "n1", onClose: vi.fn(), onRestored: vi.fn() })));
    const tabText = () => [...document.querySelectorAll<HTMLElement>(".ln-tabs__item")].map((b) => b.textContent ?? "").join(" | ");
    // 两个请求都在首开触发；未回来前显示省略号而不是误导性的 0
    expect(h.listNoteOrphans).toHaveBeenCalledTimes(1);
    expect(h.listNoteHistory).toHaveBeenCalledTimes(1);
    expect(tabText()).toContain("文档历史…");
    expect(tabText()).toContain("未引用文件…");
    await act(async () => {
      resolveHistory?.([{
        id: 1, createdAt: "2026-12-28T10:00:00.000Z", size: 100, contentHash: "hash-hist",
        refCount: 0, filePath: "/tmp/snap", protectedUntil: null, kind: "doc",
      }]);
      resolveOrphans?.([{ filename: "shot.png", size: 1234, mimeType: "image/png", protectedByHistory: false }]);
      await Promise.resolve();
    });
    await flush();
    expect(tabText()).toContain("文档历史1");
    expect(tabText()).toContain("未引用文件1");
  });
});

describe("HistoryPanel · 失败态与预览收敛（261228）", () => {
  it("加载失败不显示 0 / 暂无，显示错误与重试；重试成功后恢复", async () => {
    h.listNoteHistory.mockRejectedValueOnce(new Error("hist down"));
    h.listNoteHistory.mockResolvedValue([]);
    h.listNoteOrphans.mockResolvedValue([]);
    act(() => root.render(createElement(HistoryPanel, { open: true, noteId: "n1", onClose: vi.fn(), onRestored: vi.fn() })));
    await flush();
    const bodyText = () => document.body.textContent ?? "";
    expect(bodyText()).toContain("hist down");
    expect(bodyText()).toContain("重试");
    expect(bodyText()).not.toContain("暂无历史快照");
    const tabs = () => [...document.querySelectorAll<HTMLElement>(".ln-tabs__item")].map((b) => b.textContent ?? "").join(" | ");
    expect(tabs()).not.toContain("文档历史0");
    const retry = [...document.querySelectorAll<HTMLButtonElement>("button")].find((b) => (b.textContent ?? "").trim() === "重试")!;
    await act(async () => { retry.click(); await new Promise((resolve) => setTimeout(resolve, 0)); });
    await flush();
    expect(bodyText()).toContain("暂无历史快照");
  });

  it("孤儿预览切到另一个文件失败时，不把旧内容套在新文件名下", async () => {
    h.listNoteHistory.mockResolvedValue([]);
    h.listNoteOrphans.mockResolvedValueOnce([
      { filename: "a.txt", size: 10, mimeType: "text/plain", protectedByHistory: false },
      { filename: "b.txt", size: 20, mimeType: "text/plain", protectedByHistory: false },
    ]);
    h.previewNoteOrphan.mockResolvedValueOnce({ kind: "text", data: "A-内容", size: 10 }).mockImplementationOnce(async () => null as never);
    act(() => root.render(createElement(HistoryPanel, { open: true, noteId: "n1", onClose: vi.fn(), onRestored: vi.fn() })));
    await flush();
    const orphanTab = [...document.querySelectorAll<HTMLButtonElement>(".ln-tabs__item")].find((b) => b.textContent?.includes("未引用文件"))!;
    act(() => orphanTab.click());
    await flush();
    await act(async () => { document.querySelector<HTMLElement>('[aria-label="预览文件 a.txt"]')!.click(); await new Promise((resolve) => setTimeout(resolve, 0)); });
    expect(document.querySelector(".history-preview-text")?.textContent).toContain("A-内容");
    await act(async () => { document.querySelector<HTMLElement>('[aria-label="预览文件 b.txt"]')!.click(); await new Promise((resolve) => setTimeout(resolve, 0)); });
    await flush();
    expect(document.querySelector(".history-preview-text")).toBeNull();
    expect(document.body.textContent).toContain("文件预览失败");
    expect(document.body.textContent).not.toContain("A-内容");
  });
});
