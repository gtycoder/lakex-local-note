// @vitest-environment jsdom
/** 261221 图片 Lightbox 右键菜单：与文档图片菜单同源（CardContextMenu），提供全部资产动作。 */
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ImageLightbox } from "./ImageLightbox";
import { closeImagePreview, openImagePreview } from "./imagePreview";

const nativeMock = vi.hoisted(() => ({
  openAttachment: vi.fn(async () => ({ ok: true })),
  showAttachmentInFolder: vi.fn(async () => ({ ok: true })),
  copyAssetImage: vi.fn(async () => ({ ok: true })),
  copyAssetPath: vi.fn(async () => "/tmp/photo.png"),
  saveAssetAs: vi.fn(async () => ({ ok: true })),
}));
const desktopMode = vi.hoisted(() => ({ value: true }));
vi.mock("../../lib/native", () => ({ native: nativeMock, isDesktop: () => desktopMode.value }));

const LOCAL = "http://127.0.0.1:19876/note123/photo.png?w=1024&token=abc";
const QUICK = "http://127.0.0.1:19876/quick-notes/q1/photo.png";

describe("ImageLightbox 右键菜单（本地图片资产）", () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    vi.stubGlobal("ResizeObserver", class {
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    });
    vi.clearAllMocks();
    desktopMode.value = true;
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    act(() => { root.render(createElement(ImageLightbox, null)); });
  });

  afterEach(() => {
    act(() => closeImagePreview());
    act(() => root.unmount());
    host.remove();
    document.body.innerHTML = "";
    vi.unstubAllGlobals();
  });

  async function open(src: string) {
    await act(async () => { openImagePreview([{ src }], 0); });
  }
  async function rightClick() {
    const img = document.querySelector<HTMLImageElement>(".image-lightbox img")!;
    const event = new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 120, clientY: 90 });
    await act(async () => { img.dispatchEvent(event); });
    return event;
  }
  const menu = () => document.querySelector<HTMLElement>('.image-lightbox [role="menu"]');
  const menuButtons = () => [...(menu()?.querySelectorAll<HTMLButtonElement>("button") ?? [])];

  it("右键图片弹出现有卡片样式的菜单：复制 / 复制路径 / 使用默认程序打开 / 打开文件位置 / 另存为…", async () => {
    await open(LOCAL);
    const event = await rightClick();
    expect(event.defaultPrevented).toBe(true);
    const m = menu();
    expect(m).not.toBeNull();
    expect(m!.closest(".image-lightbox")).not.toBeNull(); // portal 在 lightbox 内，层序在 lightbox 之上
    expect(menuButtons().map((b) => b.textContent?.trim())).toEqual([
      "复制", "复制路径", "使用默认程序打开", "打开文件位置", "另存为…",
    ]);
    expect(document.querySelector(".image-lightbox__menu-scrim")).not.toBeNull();
  });

  it("五个动作都调用同一套原生资产接口（文档空间参数）", async () => {
    await open(LOCAL);
    const expectations: Array<[string, ReturnType<typeof vi.fn>, unknown[]]> = [
      ["复制", nativeMock.copyAssetImage, ["note123", "photo.png", undefined]],
      ["复制路径", nativeMock.copyAssetPath, ["note123", "photo.png", undefined]],
      ["使用默认程序打开", nativeMock.openAttachment, ["note123", "photo.png", undefined]],
      ["打开文件位置", nativeMock.showAttachmentInFolder, ["note123", "photo.png", undefined]],
      ["另存为…", nativeMock.saveAssetAs, ["note123", "photo.png", "photo.png", undefined]],
    ];
    for (const [label, spy, args] of expectations) {
      await rightClick();
      const target = menuButtons().find((b) => b.textContent?.trim() === label);
      expect(target, label).toBeTruthy();
      await act(async () => { target!.click(); });
      expect(spy, label).toHaveBeenCalledWith(...args);
      expect(document.querySelector(".image-lightbox")).not.toBeNull(); // 菜单动作不关预览
      await act(async () => { await new Promise((resolve) => setTimeout(resolve, 180)); });
    }
  });

  it("小记图片的资产动作带 quickNotes 空间参数", async () => {
    await open(QUICK);
    await rightClick();
    await act(async () => { menuButtons().find((b) => b.textContent?.trim() === "复制")!.click(); });
    expect(nativeMock.copyAssetImage).toHaveBeenCalledWith("q1", "photo.png", "quickNotes");
  });

  it("移动端不显示桌面专属动作（复制/复制路径/打开文件位置），只保留可用的打开与另存为", async () => {
    desktopMode.value = false;
    await open(QUICK);
    await rightClick();
    expect(menuButtons().map((b) => b.textContent?.trim())).toEqual([
      "使用默认程序打开", "另存为…",
    ]);
  });

  it("Esc 先收右键菜单并保留预览；再 Esc 才退出预览", async () => {
    await open(LOCAL);
    await rightClick();
    expect(menu()).not.toBeNull();
    await act(async () => { document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); });
    expect(document.querySelector(".image-lightbox")).not.toBeNull();
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 180)); });
    expect(menu()).toBeNull();
    await act(async () => { document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); });
    expect(document.querySelector(".image-lightbox")).toBeNull();
  });

  it("点遮罩只关右键菜单，不关预览", async () => {
    await open(LOCAL);
    await rightClick();
    const scrim = document.querySelector<HTMLElement>(".image-lightbox__menu-scrim")!;
    await act(async () => { scrim.click(); });
    expect(document.querySelector(".image-lightbox")).not.toBeNull();
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 180)); });
    expect(menu()).toBeNull();
  });

  it("外链 / data URL 图片不接管右键：不 preventDefault，不弹自定义菜单", async () => {
    await open("https://example.com/photo.png");
    const event = await rightClick();
    expect(event.defaultPrevented).toBe(false);
    expect(menu()).toBeNull();
  });
});
