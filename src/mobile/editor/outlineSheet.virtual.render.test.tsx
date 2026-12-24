// @vitest-environment jsdom
/** 261224：移动端大纲复用 OutlineHeightIndex 虚拟窗口；500 条只挂窗口行。 */
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const toc = vi.hoisted(() => ({ entries: [] as Array<{ id: string; text: string; depth: number }> }));
vi.mock("../../features/editor/lakeRuntime", () => ({
  lakeBridge: () => ({ kernel: { getDocExtraContent: () => ({ toc: toc.entries }) }, renderer: undefined }),
  resolveScrollNode: () => null,
}));
vi.mock("../../features/editor/lakeTileRender", () => ({ stabilizeNodeAlignment: () => () => undefined }));

import { OutlineSheet } from "./OutlineSheet";

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  toc.entries = Array.from({ length: 500 }, (_, i) => ({ id: "h" + i, text: "标题 " + i, depth: 1 }));
  Object.defineProperty(HTMLElement.prototype, "clientHeight", { configurable: true, get: () => 400 });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => { root.render(createElement(OutlineSheet, { open: true, editor: null, onClose: () => undefined })); });
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  Reflect.deleteProperty(HTMLElement.prototype, "clientHeight");
  vi.unstubAllGlobals();
});

const rendered = () => [...host.querySelectorAll<HTMLElement>(".med-outline-item")].map((e) => e.dataset.outlineIndex);

describe("移动端 OutlineSheet 虚拟窗口（261224）", () => {
  it("500 条大纲只挂约一屏 + overscan 的行，不渲染全部", () => {
    const n = rendered().length;
    expect(n).toBeGreaterThan(0);
    expect(n).toBeLessThan(60);
    expect(rendered()).toContain("0");
    expect(rendered()).not.toContain("499");
  });

  it("滚动到末尾后只渲染尾部窗口", async () => {
    const body = host.querySelector<HTMLDivElement>(".mb-sheet__body")!;
    await act(async () => {
      body.scrollTop = 1_000_000;
      body.dispatchEvent(new Event("scroll"));
      await new Promise((r) => setTimeout(r, 90));
    });
    expect(rendered()).toContain("499");
    expect(rendered()).not.toContain("0");
  });
});
