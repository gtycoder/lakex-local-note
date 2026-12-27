// @vitest-environment jsdom
/** 261224：大纲长列表只挂虚拟窗口；选中窗口外条目时能自动滚回命中并显示。 */
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OutlineController } from "./OutlineController";
import { OutlineList } from "./OutlineList";

let host: HTMLDivElement;
let root: Root;
let controller: OutlineController;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  Object.defineProperty(HTMLElement.prototype, "clientHeight", { configurable: true, get: () => 500 });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  controller = new OutlineController("virtual-test", null);
  controller.updateToc(Array.from({ length: 500 }, (_, i) => ({
    id: "h" + i, text: "标题 " + i, level: 1, depth: 1, type: "h1",
  })));
  act(() => { root.render(createElement(OutlineList, { controller, onNavigate: () => undefined })); });
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  Reflect.deleteProperty(HTMLElement.prototype, "clientHeight");
  vi.unstubAllGlobals();
});

const rendered = () => [...host.querySelectorAll<HTMLElement>(".outline-item")].map((e) => e.dataset.outlineIndex);

describe("OutlineList 虚拟窗口（261224）", () => {
  it("500 条只挂视口内约 20-30 行，而不是全部", () => {
    const n = rendered().length;
    expect(n).toBeGreaterThan(0);
    expect(n).toBeLessThan(60);
    expect(rendered()).toContain("0");
    expect(rendered()).not.toContain("499");
  });

  it("滚动到末尾只渲染尾部窗口；选中窗口外条目会滚到它并显示", async () => {
    const body = host.querySelector<HTMLDivElement>(".outline-list")!;
    await act(async () => {
      body.scrollTop = 1_000_000;
      body.dispatchEvent(new Event("scroll"));
    });
    await vi.waitFor(() => expect(rendered()).toContain("499"), { timeout: 1500, interval: 20 });
    expect(rendered()).toContain("499");
    expect(rendered()).not.toContain("0");

    await act(async () => { controller.setSelected("h0"); });
    expect(rendered()).toContain("0");
    expect(host.querySelector(".outline-item--selected")?.getAttribute("data-id")).toBe("h0");

    // 用户主动滚走时，不能因为虚拟窗口 state 更新就把选中项又拉回来（选中 effect 不依赖滚动 state）。
    await act(async () => {
      body.scrollTop = 1_000_000;
      body.dispatchEvent(new Event("scroll"));
    });
    await vi.waitFor(() => expect(rendered()).toContain("499"), { timeout: 1500, interval: 20 });
    expect(rendered()).toContain("499");
    expect(rendered()).not.toContain("0");
  });
});
