// @vitest-environment jsdom
/**
 * Toasts 渲染护栏（261208）：叉号只随 item.closable 出现；纯提示没有叉号但整条仍可点掉。
 */
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Toasts } from "./Toasts";
import { getToastSnapshot, hideToast, showToast } from "./toastBus";

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  act(() => root.render(createElement(Toasts)));
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  for (const item of getToastSnapshot()) hideToast(item.id);
  vi.unstubAllGlobals();
});

describe("Toasts 叉号", () => {
  it("纯提示不渲染关闭钮（点整条仍可关闭）", () => {
    let id = "";
    act(() => { id = showToast("再按一次退出应用"); });
    expect(container.querySelector(".mb-toast")).toBeTruthy();
    expect(container.querySelector(".mb-toast__close")).toBeNull();
    act(() => { container.querySelector(".mb-toast")!.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    expect(getToastSnapshot().some((t) => t.id === id)).toBe(false);
  });

  it("错误/带明细才渲染关闭钮，且能关掉自己那一条", () => {
    let hintId = "";
    let errorId = "";
    act(() => { hintId = showToast("已复制文档 ID"); });
    act(() => { errorId = showToast("同步失败：网络错误", { type: "error" }); });
    const closes = container.querySelectorAll(".mb-toast__close");
    expect(closes).toHaveLength(1);
    act(() => { (closes[0] as HTMLButtonElement).dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    const left = getToastSnapshot().map((t) => t.id);
    expect(left).toContain(hintId);
    expect(left).not.toContain(errorId);
  });
});
