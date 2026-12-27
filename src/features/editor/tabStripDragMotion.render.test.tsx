// @vitest-environment jsdom
/**
 * M-04 行为护栏：标签条顺序变化时 FLIP 用统一 ease-out；prefers-reduced-motion 下只更新位置记忆、不创建 WAAPI 动画。
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TabStrip, type TabStripProps } from "./TabStrip";
import type { TabInfo } from "./MultiTabEditor";

const noop = () => undefined;
const animateMock = vi.fn(() => ({ cancel: vi.fn() }));
const tabs = (order: Array<[string, string]>): TabInfo[] => order.map(([noteId, title]) => ({ noteId, title, content: "" }));

function stripProps(list: TabInfo[]): TabStripProps {
  return {
    tabs: list,
    activeNoteId: list[0]?.noteId ?? null,
    pinned: new Set<string>(),
    splitPair: null,
    splitFirstNote: null,
    splitActive: false,
    splitLeftTab: null,
    splitRightTab: null,
    onTabChange: noop,
    onTabClose: noop,
    onTogglePin: noop,
  };
}

let host: HTMLDivElement;
let root: Root;
let reducedMotion = false;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver = class {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  };
  Element.prototype.scrollIntoView = vi.fn();
  Element.prototype.animate = animateMock as unknown as Element["animate"];
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    const items = [...document.querySelectorAll<HTMLElement>(".tab-item")];
    const index = items.indexOf(this);
    const left = index >= 0 ? index * 100 : 0;
    return { left, right: left + 100, top: 0, bottom: 20, width: 100, height: 20, x: left, y: 0, toJSON: () => ({}) } as DOMRect;
  });
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query.includes("prefers-reduced-motion") && reducedMotion,
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    addListener: () => undefined,
    removeListener: () => undefined,
  }));
  reducedMotion = false;
  animateMock.mockClear();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  document.body.innerHTML = "";
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const render = (list: TabInfo[]) => act(() => { root.render(<TabStrip {...stripProps(list)} />); });

describe("标签条 FLIP（M-04）", () => {
  it("顺序变化：ease-out 补间；reduced-motion 下不调用 animate", () => {
    const a = tabs([["n1", "一"], ["n2", "二"]]);
    render(a);
    expect(host.querySelectorAll(".tab-item")).toHaveLength(2);
    animateMock.mockClear();

    render([a[1], a[0]]);
    expect(animateMock).toHaveBeenCalledTimes(2);
    for (const [, options] of animateMock.mock.calls as unknown as Array<[unknown, { easing: string; duration: number }]>) {
      expect(options.easing).toBe("ease-out");
      expect(options.duration).toBe(180);
    }

    animateMock.mockClear();
    reducedMotion = true;
    render(a);
    expect(animateMock).not.toHaveBeenCalled();
  });
});
