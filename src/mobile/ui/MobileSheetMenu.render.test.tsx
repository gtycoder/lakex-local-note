// @vitest-environment jsdom
/**
 * M-03 回归：MobileSheetMenu 退场改用 transform transitionend + ≥250ms 兜底，可被重开取消；
 * 遮罩随 shown 淡出，不再在退场期间常挂 is-open。
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MobileSheetMenu, type MobileSheetItem } from "./MobileSheetMenu";

const ITEMS: MobileSheetItem[] = [{ id: "a", label: "甲" }];
let host: HTMLDivElement;
let root: Root;
let frames: Map<number, FrameRequestCallback>;
let nextFrameId: number;

function flushFrames(): void {
  const pending = [...frames.values()];
  frames.clear();
  act(() => { for (const cb of pending) cb(0); });
}

function advance(ms: number): void {
  act(() => { vi.advanceTimersByTime(ms); });
}

function transitionEnd(el: Element, propertyName: string): void {
  const event = new Event("transitionend", { bubbles: true });
  Object.defineProperty(event, "propertyName", { value: propertyName });
  act(() => { el.dispatchEvent(event); });
}

const render = (open: boolean) => act(() => {
  root.render(<MobileSheetMenu open={open} items={ITEMS} onClose={() => undefined} onSelect={() => undefined} />);
});
const sheet = () => host.querySelector<HTMLElement>(".mb-menusheet");
const scrim = () => host.querySelector<HTMLElement>(".mb-scrim");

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

describe("MobileSheetMenu 退场（M-03）", () => {
  it("关闭保留 250ms 退场：200ms 仍在；只认面板自身的 transform transitionend", () => {
    render(true);
    flushFrames();
    expect(sheet()!.classList.contains("is-open")).toBe(true);
    expect(scrim()!.classList.contains("is-open")).toBe(true);

    render(false);
    const panel = sheet()!;
    expect(panel.classList.contains("is-open")).toBe(false);
    expect(scrim()!.classList.contains("is-open")).toBe(false);
    advance(200);
    expect(sheet()).toBe(panel);

    transitionEnd(panel.querySelector(".mb-menusheet__title")!, "transform");
    transitionEnd(panel, "opacity");
    expect(sheet()).toBe(panel);
    transitionEnd(panel, "transform");
    expect(sheet()).toBeNull();
    expect(scrim()).toBeNull();
  });

  it("无 transitionend 时 300ms 兜底卸载（不早于 250ms）", () => {
    render(true);
    flushFrames();
    render(false);
    advance(240);
    expect(sheet()).not.toBeNull();
    advance(60);
    expect(sheet()).toBeNull();
  });

  it("退场途中重开：取消旧收尾，不会被旧兜底定时器卸载", () => {
    render(true);
    flushFrames();
    render(false);
    advance(200);
    render(true);
    flushFrames();
    advance(300);
    expect(sheet()).not.toBeNull();
    expect(sheet()!.classList.contains("is-open")).toBe(true);
    expect(scrim()!.classList.contains("is-open")).toBe(true);
  });

  it("打开时焦点收进菜单、锁滚动并使背景 inert；关闭后归还焦点并复原", () => {
    const outside = document.createElement("button");
    document.body.append(outside);
    outside.focus();
    render(true);
    flushFrames();
    const panel = sheet()!;
    expect(panel.tabIndex).toBe(-1);
    expect(document.activeElement).toBe(panel);
    expect(document.body.style.overflow).toBe("hidden");
    expect(document.documentElement.style.overflow).toBe("hidden");
    expect(outside.hasAttribute("inert")).toBe(true);

    render(false);
    expect(document.activeElement).toBe(outside);
    expect(document.body.style.overflow).toBe("");
    expect(document.documentElement.style.overflow).toBe("");
    expect(outside.hasAttribute("inert")).toBe(false);
    outside.remove();
  });
});
