// @vitest-environment jsdom
/** M-06：图片 Lightbox 的焦点闭环（首焦点 / 圈闭 / 背景 inert / 卸载归还 + Esc/滚动锁保留）。 */
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ImageLightbox } from "./ImageLightbox";
import { closeImagePreview, openImagePreview } from "./imagePreview";

let host: HTMLDivElement;
let root: Root;
let trigger: HTMLButtonElement;
let background: HTMLDivElement;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.stubGlobal("ResizeObserver", class {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  });
  background = document.createElement("div");
  background.textContent = "背景";
  trigger = document.createElement("button");
  trigger.textContent = "打开图片";
  document.body.append(background, trigger);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => { root.render(createElement(ImageLightbox, null)); });
});

afterEach(() => {
  act(() => closeImagePreview());
  act(() => root.unmount());
  host.remove();
  background.remove();
  trigger.remove();
  document.body.style.overflow = "";
  document.documentElement.style.overflow = "";
  vi.unstubAllGlobals();
});

const open = () => act(() => {
  trigger.focus();
  openImagePreview([{ src: "http://127.0.0.1:19876/n1/a.png" }, { src: "http://127.0.0.1:19876/n1/b.png" }], 0);
});

describe("ImageLightbox 焦点与滚动锁（M-06）", () => {
  it("打开聚焦关闭按钮、背景 inert、锁滚动；Esc 关闭后归还焦点并复原", () => {
    open();
    const dialog = document.querySelector<HTMLElement>(".image-lightbox")!;
    const closeButton = dialog.querySelector<HTMLButtonElement>(".image-lightbox__close")!;
    expect(document.activeElement).toBe(closeButton);
    expect(background.hasAttribute("inert")).toBe(true);
    expect(host.hasAttribute("inert")).toBe(true);
    expect(document.body.style.overflow).toBe("hidden");

    act(() => { document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })); });
    expect(document.querySelector(".image-lightbox")).toBeNull();
    expect(document.activeElement).toBe(trigger);
    expect(background.hasAttribute("inert")).toBe(false);
    expect(host.hasAttribute("inert")).toBe(false);
    expect(document.body.style.overflow).toBe("");
  });

  it("Tab 圈闭在 Lightbox 内：末尾回第一项，首项 Shift+Tab 回末尾", () => {
    open();
    const dialog = document.querySelector<HTMLElement>(".image-lightbox")!;
    const buttons = [...dialog.querySelectorAll<HTMLButtonElement>(".image-lightbox__toolbar button:not([disabled])")];
    const first = buttons[0];
    const last = buttons[buttons.length - 1];
    expect(last).toBe(dialog.querySelector(".image-lightbox__close"));
    act(() => { last.focus(); });
    act(() => { last.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true })); });
    expect(document.activeElement).toBe(first);
    act(() => { first.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", shiftKey: true, bubbles: true, cancelable: true })); });
    expect(document.activeElement).toBe(last);
  });
});
