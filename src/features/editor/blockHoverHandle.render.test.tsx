// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
// 用发布包声明约束组件接口；测试直接加载源码，vendor 按自己的 tsconfig 编译。
const { BlockHoverHandle, HOVER_POINTER_SETTLE_MS, HOVER_SCROLL_SETTLE_MS } = await vi.importActual<
  Pick<typeof import("@dlient/lakex-doc-react"), "BlockHoverHandle">
  & { HOVER_POINTER_SETTLE_MS: number; HOVER_SCROLL_SETTLE_MS: number }
>(
  "../../../vendor/lakex-doc-react/src/components/BlockHoverHandle/BlockHoverHandle",
);

let root: Root;
let mount: HTMLElement;
let wrap: HTMLElement;
let a: HTMLElement;
let b: HTMLElement;
let hit: Element | null;
let hitTest: ReturnType<typeof vi.fn>;
const handle = () => document.querySelector<HTMLElement>(".ne-block-hover-handle")!;
const settle = () => act(() => vi.advanceTimersByTime(HOVER_POINTER_SETTLE_MS));
const settleScroll = () => act(() => vi.advanceTimersByTime(HOVER_SCROLL_SETTLE_MS));

function move(target: HTMLElement, buttons = 0) {
  hit = target;
  act(() => target.dispatchEvent(new MouseEvent("mousemove", { bubbles: true, clientX: 320, clientY: 160, buttons })));
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  document.body.innerHTML = '<main><div class="ne-editor-wrap"><div class="ne-engine"><ne-p id="a">a</ne-p><ne-p id="b">b</ne-p></div></div></main><aside></aside>';
  mount = document.querySelector("main")!;
  wrap = mount.firstElementChild as HTMLElement;
  a = document.getElementById("a")!;
  b = document.getElementById("b")!;
  hit = null;
  hitTest = vi.fn(() => hit);
  Object.defineProperty(document, "elementFromPoint", { configurable: true, value: hitTest });
  Object.defineProperty(document, "elementsFromPoint", { configurable: true, value: () => hit ? [hit] : [] });
  vi.spyOn(wrap, "getBoundingClientRect").mockReturnValue(new DOMRect(80, 50, 800, 500));
  for (const [block, top] of [[a, 150], [b, 230]] as const) {
    vi.spyOn(block, "getBoundingClientRect").mockImplementation(() => new DOMRect(180, top - wrap.scrollTop, 500, 24));
  }
  root = createRoot(document.querySelector("aside")!);
  act(() => root.render(createElement(BlockHoverHandle, { containerRef: { current: mount }, editor: {} })));
});

afterEach(() => {
  act(() => root.unmount());
  Reflect.deleteProperty(document, "elementFromPoint");
  Reflect.deleteProperty(document, "elementsFromPoint");
  document.body.replaceChildren();
  window.getSelection()?.removeAllRanges();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("快速扫过的块不出柄，停留后才绑定最终块", () => {
  move(a);
  act(() => vi.advanceTimersByTime(HOVER_POINTER_SETTLE_MS - 1));
  move(b);
  act(() => vi.advanceTimersByTime(HOVER_POINTER_SETTLE_MS - 1));
  expect(handle().style.opacity).toBe("0");
  expect(hitTest).not.toHaveBeenCalled();
  act(() => vi.advanceTimersByTime(1));
  expect(handle().parentElement).toBe(wrap);
  expect(handle().style.position).toBe("absolute");
  expect(handle().style.top).toBe("180px");
  expect(handle().style.opacity).toBe("1");
});

it("表格整块的块句柄上移 16px（避开行号加号；261222 回调近一点）", () => {
  const table = document.createElement("ne-table-hole");
  document.querySelector(".ne-engine")!.append(table);
  vi.spyOn(table, "getBoundingClientRect").mockReturnValue(new DOMRect(180, 150, 500, 100));
  move(table);
  settle();
  expect(handle().style.opacity).toBe("1");
  // wrap 原点 (80,50)，table rect top=150：150−50−16(上移) = 84；left = 180−50−34−20(table offset) = 46。
  expect(handle().style.top).toBe("84px");
  expect(handle().style.left).toBe("46px");
});

it("内层滚动时保留原内容坐标，停滚后在静止指针处重新命中", () => {
  move(a);
  settle();
  expect(handle().style.top).toBe("100px");
  hitTest.mockClear();
  hit = b;
  for (const offset of [20, 40, 60, 80]) {
    wrap.scrollTop = offset;
    act(() => wrap.dispatchEvent(new Event("scroll")));
    act(() => vi.advanceTimersByTime(120));
    expect(handle().style.top).toBe("100px");
    expect(handle().style.opacity).toBe("1");
    expect(hitTest).not.toHaveBeenCalled();
  }
  // 滚动仍走 350 ms 稳定期：过了指针悬停的 150 ms 也不提前命中；349 ms 仍不命中，350 ms 才命中。
  act(() => vi.advanceTimersByTime(HOVER_POINTER_SETTLE_MS));
  expect(hitTest).not.toHaveBeenCalled();
  act(() => vi.advanceTimersByTime(HOVER_SCROLL_SETTLE_MS - 120 - HOVER_POINTER_SETTLE_MS - 1));
  expect(hitTest).not.toHaveBeenCalled();
  act(() => vi.advanceTimersByTime(1));
  expect(hitTest).toHaveBeenCalledTimes(1);
  expect(handle().style.top).toBe("180px");

  // 滚动稳定期结束：pending 复位，下一次纯悬停恢复 150 ms。
  hitTest.mockClear();
  hit = a;
  move(a);
  act(() => vi.advanceTimersByTime(HOVER_POINTER_SETTLE_MS - 1));
  expect(hitTest).not.toHaveBeenCalled();
  act(() => vi.advanceTimersByTime(1));
  expect(hitTest).toHaveBeenCalledTimes(1);
  expect(handle().style.top).toBe("100px");
});

it("wheel 按滚动稳定期（350 ms）而不是指针悬停（150 ms）重新命中", () => {
  move(a);
  settle();
  hitTest.mockClear();
  hit = b;
  act(() => wrap.dispatchEvent(new WheelEvent("wheel", { bubbles: true, clientX: 320, clientY: 160, deltaY: 40 })));
  act(() => vi.advanceTimersByTime(HOVER_POINTER_SETTLE_MS));
  expect(hitTest).not.toHaveBeenCalled();
  act(() => vi.advanceTimersByTime(HOVER_SCROLL_SETTLE_MS - HOVER_POINTER_SETTLE_MS - 1));
  expect(hitTest).not.toHaveBeenCalled();
  act(() => vi.advanceTimersByTime(1));
  expect(hitTest).toHaveBeenCalledTimes(1);
  expect(handle().style.top).toBe("180px");
});

it("滚动稳定期内的 mousemove 不缩短滚动延迟", () => {
  move(a);
  settle();
  hitTest.mockClear();
  hit = b;
  wrap.scrollTop = 80;
  act(() => wrap.dispatchEvent(new Event("scroll")));
  act(() => vi.advanceTimersByTime(HOVER_POINTER_SETTLE_MS - 1));
  move(b);
  act(() => vi.advanceTimersByTime(HOVER_POINTER_SETTLE_MS));
  expect(hitTest).not.toHaveBeenCalled();
  act(() => vi.advanceTimersByTime(HOVER_SCROLL_SETTLE_MS - HOVER_POINTER_SETTLE_MS - 1));
  expect(hitTest).not.toHaveBeenCalled();
  act(() => vi.advanceTimersByTime(1));
  expect(hitTest).toHaveBeenCalledTimes(1);
  expect(handle().style.top).toBe("180px");
});

it("滚动稳定期被 mouseleave 取消，不会在停稳后回弹显示", () => {
  move(a);
  settle();
  hitTest.mockClear();
  wrap.scrollTop = 40;
  act(() => wrap.dispatchEvent(new Event("scroll")));
  act(() => mount.dispatchEvent(new MouseEvent("mouseleave")));
  settleScroll();
  expect(hitTest).not.toHaveBeenCalled();
  expect(handle().style.opacity).toBe("0");
});

it("离开、按下及拖选会取消待显示的句柄", () => {
  move(a);
  act(() => mount.dispatchEvent(new MouseEvent("mouseleave")));
  settle();
  move(b);
  act(() => b.dispatchEvent(new MouseEvent("mousedown", { bubbles: true })));
  move(a, 1);
  settle();
  expect(hitTest).not.toHaveBeenCalled();
  expect(handle().tabIndex).toBe(-1);
});

it("等待期间块被替换或遮住，只使用仍属本编辑器的当前命中", () => {
  move(a);
  a.remove();
  hit = b;
  settle();
  expect(handle().style.top).toBe("180px");
  move(b);
  hit = document.querySelector("aside");
  settle();
  expect(handle().style.pointerEvents).toBe("none");
});

it("多块选区在停稳后绑定首块，指针进入句柄时才高亮整段", () => {
  const range = document.createRange();
  range.setStartBefore(a);
  range.setEndAfter(b);
  window.getSelection()!.addRange(range);
  move(b);
  settle();
  expect(handle().style.top).toBe("100px");
  expect(document.querySelector(".ne-brick-highlight")).toBeNull();
  act(() => handle().dispatchEvent(new MouseEvent("mouseover", { bubbles: true })));
  expect([...wrap.querySelectorAll(".ne-brick-highlight")]).toEqual([a, b]);
});

function startDrag() {
  document.body.style.cursor = "crosshair";
  a.style.pointerEvents = "auto";
  move(a);
  settle();
  act(() => handle().dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0, clientX: 175, clientY: 160 })));
  hit = b;
  act(() => b.dispatchEvent(new MouseEvent("mousemove", { bubbles: true, buttons: 1, clientX: 320, clientY: 240 })));
  expect(document.querySelector(".ne-block-drag-ghost")).not.toBeNull();
  expect(document.querySelector(".ne-block-drag-indicator")).not.toBeNull();
  expect(a.classList.contains("ne-block-drag-source")).toBe(true);
  expect(a.style.pointerEvents).toBe("none");
  expect(document.body.style.cursor).toBe("grab");
}

function expectDragCleaned() {
  expect(document.querySelector(".ne-block-drag-ghost, .ne-block-drag-indicator, .ne-block-drag-source")).toBeNull();
  expect(a.style.pointerEvents).toBe("auto");
  expect(document.body.style.cursor).toBe("crosshair");
  act(() => b.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, button: 0, clientX: 320, clientY: 240 })));
  expect(document.querySelector(".ne-block-context-menu")).toBeNull();
}

it.each(["blur", "pointercancel", "tab switch", "unmount"])("拖拽进行中 %s 会撤销监听、动画帧和拖拽样式", (reason) => {
  const cancelFrame = vi.spyOn(window, "cancelAnimationFrame");
  startDrag();
  act(() => {
    if (reason === "blur") window.dispatchEvent(new Event("blur"));
    else if (reason === "pointercancel") document.dispatchEvent(new Event("pointercancel"));
    else if (reason === "tab switch") mount.parentElement!.dispatchEvent(new Event("lake:block-drag-cancel"));
    else root.render(null);
  });
  expectDragCleaned();
  expect(cancelFrame).toHaveBeenCalledOnce();
  document.body.style.cursor = "";
});
