// @vitest-environment jsdom
/** 261224（Aexus preview→commit）：拖拽 preview 只写 CSS 变量，不触发 React 提交；松手才落盘。 */
import { Profiler, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { act } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SplitPane } from "./SplitPane";

let host: HTMLDivElement;
let root: Root;
let commits: string[];

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  localStorage.clear();
  commits = [];
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  localStorage.clear();
  vi.unstubAllGlobals();
});

function mountPane() {
  act(() => {
    root.render(createElement(Profiler, { id: "split", onRender: () => { commits.push("c"); } }, createElement(SplitPane, {
      ariaLabel: "调整测试分栏",
      storageKey: "test-preview",
      defaultWidth: 240,
      minRight: 120,
      children: [createElement("div", null, "left"), createElement("div", null, "right")],
    })));
  });
  const split = host.firstElementChild as HTMLElement;
  const handle = split.querySelector<HTMLElement>('[role="separator"]')!;
  return { split, handle };
}

function pointer(target: EventTarget, type: string, clientX: number) {
  act(() => { target.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientX })); });
}

describe("SplitPane 拖拽 preview 不触发 React 提交", () => {
  it("pointermove 期间只写 --split-left；松手后才更新 aria-valuenow 并落盘", () => {
    const { split, handle } = mountPane();
    expect(handle.getAttribute("aria-valuenow")).toBe("240");
    pointer(handle, "pointerdown", 100);
    expect(split.classList.contains("is-resizing")).toBe(true);

    const before = commits.length;
    pointer(window, "pointermove", 150); // 刚越过 4px 死区：只重新定起点，不跳宽
    expect(split.style.getPropertyValue("--split-left")).toBe("240px");
    pointer(window, "pointermove", 200);
    expect(split.style.getPropertyValue("--split-left")).toBe("290px");
    expect(handle.getAttribute("aria-valuenow")).toBe("240");
    expect(commits.length, "pointermove 不应触发任何 React commit").toBe(before);

    pointer(window, "pointerup", 200);
    expect(handle.getAttribute("aria-valuenow")).toBe("290");
    expect(split.classList.contains("is-resizing")).toBe(false);
    expect(localStorage.getItem("lakex-local-notes-v3.split.test-preview")).toBe("290");
    expect(commits.length).toBeGreaterThan(before);
  });
});
