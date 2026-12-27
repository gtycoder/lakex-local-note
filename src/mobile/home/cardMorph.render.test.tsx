// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import path from "node:path";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MORPH_FALLBACK_MS, startCardMorph, useCardMorph } from "./cardMorph";

function rect(left: number, top: number, width: number, height: number): DOMRect {
  return {
    left, top, width, height, right: left + width, bottom: top + height, x: left, y: top,
    toJSON: () => ({}),
  } as DOMRect;
}

function card(label: string, box: DOMRect): HTMLElement {
  const el = document.createElement("article");
  el.className = "quick-note-card";
  el.textContent = label;
  el.getBoundingClientRect = () => box;
  return el;
}

function target(box: DOMRect): HTMLElement {
  const el = document.createElement("div");
  el.getBoundingClientRect = () => box;
  return el;
}

function transitionEnd(el: Element, propertyName: string): void {
  const event = new Event("transitionend", { bubbles: true });
  Object.defineProperty(event, "propertyName", { value: propertyName });
  act(() => { el.dispatchEvent(event); });
}

const morphCards = () => [...document.querySelectorAll<HTMLElement>(".mb-morph-card")];
let root: ReturnType<typeof createRoot> | null = null;
let host: HTMLDivElement | null = null;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("matchMedia", () => ({ matches: false, media: "", addEventListener: () => {}, removeEventListener: () => {} }));
});

afterEach(() => {
  if (root) act(() => root!.unmount());
  root = null;
  host?.remove();
  host = null;
  document.querySelectorAll(".mb-morph-card").forEach((el) => el.remove());
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("M-01 共享元素转场：transform + 可取消收尾", () => {
  it("克隆只动 transform/opacity：保留静态起点，不写内联 transition / borderRadius / will-change", () => {
    const from = rect(10, 20, 100, 80);
    const to = rect(0, 0, 400, 800);
    const handle = startCardMorph(card("甲", from), target(to));
    expect(handle).not.toBeNull();
    const clone = morphCards()[0];
    expect(clone.textContent).toBe("甲");
    expect(clone.style.left).toBe("10px");
    expect(clone.style.top).toBe("20px");
    expect(clone.style.width).toBe("100px");
    expect(clone.style.height).toBe("80px");
    expect(clone.style.transition).toBe("");
    expect(clone.style.borderRadius).toBe("");
    expect(clone.style.willChange).toBe("");
    expect(clone.style.transform).toMatch(/translate3d\(-10px,\s*-20px,\s*0(?:px)?\)\s*scale\(4,\s*10\)/);
    handle!.cancel();
    expect(morphCards()).toHaveLength(0);
  });

  it("transitionend 收尾：只认克隆自身的 transform / opacity，子元素与其它属性不提前结束", () => {
    const onDone = vi.fn();
    const handle = startCardMorph(card("乙", rect(0, 0, 100, 100)), target(rect(20, 30, 200, 300)), onDone)!;
    const clone = morphCards()[0];
    const child = document.createElement("span");
    clone.appendChild(child);
    transitionEnd(child, "transform");
    transitionEnd(clone, "opacity");
    expect(clone.classList.contains("is-out")).toBe(false);
    transitionEnd(clone, "transform");
    expect(clone.classList.contains("is-out")).toBe(true);
    transitionEnd(clone, "transform");
    transitionEnd(clone, "opacity");
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(morphCards()).toHaveLength(0);
    handle.cancel();
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it("事件缺失时两段兜底都 ≥250ms：先扩张兜底、再淡出兜底，收尾后移除克隆", () => {
    expect(MORPH_FALLBACK_MS).toBeGreaterThanOrEqual(250);
    vi.useFakeTimers();
    const onDone = vi.fn();
    startCardMorph(card("丙", rect(0, 0, 100, 100)), target(rect(0, 0, 200, 200)), onDone);
    const clone = morphCards()[0];
    act(() => { vi.advanceTimersByTime(250); });
    expect(clone.isConnected).toBe(true);
    expect(clone.classList.contains("is-out")).toBe(false);
    act(() => { vi.advanceTimersByTime(MORPH_FALLBACK_MS - 250); });
    expect(clone.classList.contains("is-out")).toBe(true);
    act(() => { vi.advanceTimersByTime(250); });
    expect(clone.isConnected).toBe(true);
    expect(onDone).not.toHaveBeenCalled();
    act(() => { vi.advanceTimersByTime(MORPH_FALLBACK_MS - 250); });
    expect(clone.isConnected).toBe(false);
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it("取消会清掉旧克隆与计时器，且取消不触发完成回调", () => {
    vi.useFakeTimers();
    const onDone = vi.fn();
    const handle = startCardMorph(card("丁", rect(0, 0, 100, 100)), target(rect(0, 0, 200, 200)), onDone)!;
    expect(morphCards()).toHaveLength(1);
    handle.cancel();
    expect(morphCards()).toHaveLength(0);
    act(() => { vi.advanceTimersByTime(1000); });
    expect(onDone).not.toHaveBeenCalled();
  });

  it("reduced-motion 下不创建克隆（瞬时/安全）", () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true, media: "(prefers-reduced-motion: reduce)", addEventListener: () => {}, removeEventListener: () => {} }));
    const handle = startCardMorph(card("戊", rect(0, 0, 100, 100)), target(rect(0, 0, 200, 200)));
    expect(handle).toBeNull();
    expect(morphCards()).toHaveLength(0);
  });

  it("useCardMorph：再次触发与卸载都会取消并移除旧克隆，始终只有一个克隆", () => {
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
    const api: { morph?: (c: HTMLElement | null, t: HTMLElement | null) => void } = {};
    function Harness() {
      api.morph = useCardMorph();
      return null;
    }
    act(() => { root!.render(createElement(Harness)); });
    const viewport = target(rect(0, 0, 400, 800));
    act(() => { api.morph!(card("一", rect(10, 10, 100, 100)), viewport); });
    expect(morphCards().map((el) => el.textContent)).toEqual(["一"]);
    act(() => { api.morph!(card("二", rect(30, 30, 120, 90)), viewport); });
    expect(morphCards().map((el) => el.textContent)).toEqual(["二"]);
    act(() => { root!.unmount(); });
    root = null;
    expect(morphCards()).toHaveLength(0);
  });

  it("mobile.css：.mb-morph-card 走 transform/opacity 令牌过渡，无常驻 will-change 与布局属性过渡", () => {
    const css = readFileSync(path.resolve(process.cwd(), "src/mobile/mobile.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    const block = css.match(/\.mb-morph-card\s*\{([^}]*)\}/)?.[1] ?? "";
    expect(block).toContain("transition: transform var(--mobile-duration-panel) var(--mobile-ease-out)");
    expect(block).toContain("opacity var(--mobile-duration-panel) var(--mobile-ease-out)");
    expect(block).toContain("transform-origin: top left");
    expect(block).not.toMatch(/will-change|\b(left|top|width|height|border-radius)\s+var\(--mobile-duration-panel/);
    expect(css).toMatch(/\.mb-morph-card\.is-out\s*\{\s*opacity:\s*0;/);
    const home = readFileSync(path.resolve(process.cwd(), "src/mobile/home/HomePage.tsx"), "utf8");
    expect(home).toContain("useCardMorph()");
    expect(home).not.toContain("clone.style.transition");
  });
});
