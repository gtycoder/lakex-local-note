// @vitest-environment jsdom
/**
 * M-03 回归：确认框退场不再提前卸载，且旧请求的退场收尾不能 resolve 新请求。
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ConfirmHost, confirmMobile } from "./ConfirmDialog";

let host: HTMLDivElement;
let root: Root;
let frames: Map<number, FrameRequestCallback>;
let nextFrameId: number;

function flushFrames(): void {
  const pending = [...frames.values()];
  frames.clear();
  act(() => { for (const cb of pending) cb(0); });
}

function advance(ms: number): Promise<void> {
  return act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
    await Promise.resolve();
  });
}

function transitionEnd(el: Element, propertyName: string): void {
  const event = new Event("transitionend", { bubbles: true });
  Object.defineProperty(event, "propertyName", { value: propertyName });
  act(() => { el.dispatchEvent(event); });
}

const sheet = () => host.querySelector<HTMLElement>(".mb-actionsheet");
const scrim = () => host.querySelector<HTMLElement>(".mb-scrim");
const renderHost = () => act(() => { root.render(<ConfirmHost />); });

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  frames = new Map();
  nextFrameId = 1;
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
    const id = nextFrameId++;
    frames.set(id, cb);
    return id;
  });
  vi.stubGlobal("cancelAnimationFrame", (id: number) => { frames.delete(id); });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("ConfirmDialog 退场（M-03）", () => {
  it("只认 .mb-actionsheet 自身的 transform transitionend；子元素与其它属性不提前收尾", async () => {
    renderHost();
    let result: boolean | null = null;
    act(() => {
      const promise = confirmMobile({ title: "删除？" });
      void promise.then((value) => { result = value; });
    });
    flushFrames();
    const panel = sheet()!;
    expect(panel.classList.contains("is-open")).toBe(true);
    act(() => { panel.querySelector<HTMLButtonElement>(".mb-actionsheet__item")!.click(); });
    expect(panel.classList.contains("is-open")).toBe(false);
    expect(scrim()!.classList.contains("is-open")).toBe(false);

    transitionEnd(scrim()!, "transform");
    transitionEnd(panel, "opacity");
    expect(sheet()).toBe(panel);
    expect(result).toBeNull();

    transitionEnd(panel, "transform");
    await act(async () => { await Promise.resolve(); });
    expect(result).toBe(true);
    expect(sheet()).toBeNull();
  });

  it("没有 transitionend 时兜底不早于 250ms（300ms 收尾）", async () => {
    renderHost();
    let result: boolean | null = null;
    act(() => {
      const promise = confirmMobile({ title: "删除？" });
      void promise.then((value) => { result = value; });
    });
    flushFrames();
    act(() => { sheet()!.querySelector<HTMLButtonElement>(".mb-actionsheet__item")!.click(); });
    await advance(240);
    expect(sheet()).not.toBeNull();
    expect(result).toBeNull();
    await advance(60);
    expect(sheet()).toBeNull();
    expect(result).toBe(true);
  });

  it("关闭中弹出新请求：旧收尾被取消且不能把新请求自动 resolve", async () => {
    renderHost();
    let aResult: boolean | null = null;
    act(() => {
      const a = confirmMobile({ title: "A" });
      void a.then((value) => { aResult = value; });
    });
    flushFrames();
    act(() => { sheet()!.querySelector<HTMLButtonElement>(".mb-actionsheet__item")!.click(); });
    await advance(100);

    let bResult: boolean | null = null;
    act(() => {
      const b = confirmMobile({ title: "B" });
      void b.then((value) => { bResult = value; });
    });
    flushFrames();
    await act(async () => { await Promise.resolve(); });
    expect(aResult).toBe(false);

    await advance(300);
    expect(sheet()).not.toBeNull();
    expect(bResult).toBeNull();
    expect(sheet()!.querySelector(".mb-actionsheet__title")!.textContent).toBe("B");

    const panel = sheet()!;
    act(() => { panel.querySelector<HTMLButtonElement>(".mb-actionsheet__cancel")!.click(); });
    transitionEnd(panel, "transform");
    await act(async () => { await Promise.resolve(); });
    expect(bResult).toBe(false);
    expect(sheet()).toBeNull();
  });

  it("打开时焦点收进确认框、锁滚动、背景 inert；关闭后释放并归还焦点", async () => {
    const outside = document.createElement("button");
    document.body.append(outside);
    outside.focus();
    renderHost();
    act(() => { void confirmMobile({ title: "确认？" }); });
    flushFrames();
    const panel = sheet()!;
    expect(panel.tabIndex).toBe(-1);
    expect(panel.getAttribute("aria-modal")).toBe("true");
    expect(document.activeElement).toBe(panel);
    expect(document.body.style.overflow).toBe("hidden");
    expect(document.documentElement.style.overflow).toBe("hidden");
    expect(outside.hasAttribute("inert")).toBe(true);

    act(() => { panel.querySelector<HTMLButtonElement>(".mb-actionsheet__cancel")!.click(); });
    expect(document.activeElement).toBe(outside);
    expect(document.body.style.overflow).toBe("");
    expect(document.documentElement.style.overflow).toBe("");
    expect(outside.hasAttribute("inert")).toBe(false);
    transitionEnd(panel, "transform");
    await act(async () => { await Promise.resolve(); });
    outside.remove();
  });
});
