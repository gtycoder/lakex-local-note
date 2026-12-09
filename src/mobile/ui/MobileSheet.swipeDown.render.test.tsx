// @vitest-environment jsdom
/**
 * 261110 用户点单：底部 Sheet 下滑关闭（跟手 → 过阈值关闭 / 未过回弹）。
 * 261209 补齐手感三件：速度判据（快甩短距离也关）、起手点在输入区不接管、
 * dismiss 后 300ms 内吞一次合成 click、拖动进度写 --mb-sheet-drag（遮罩跟手）。
 * 这条护栏只验 DOM 接线（判据本身在 swipeDownDismiss.test.ts）。
 */
import { act, createElement, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MobileSheet } from "./MobileSheet";
import { cancelPendingClickSwallow, swallowNextClick } from "./useSwipeDownDismiss";
import { SWIPE_DOWN_DRAG_VAR } from "./swipeDownDismiss";

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  cancelPendingClickSwallow();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  cancelPendingClickSwallow();
  vi.unstubAllGlobals();
});

/** at = 事件时刻（ms）：默认同一时刻 ⇒ 速度 0，只验距离；速度用例显式传两个时刻。 */
const touch = (type: string, clientY: number, at = 1000) => {
  const ev = new Event(type, { cancelable: true, bubbles: true });
  const list = [{ clientX: 10, clientY }];
  Object.defineProperty(ev, "touches", { value: type !== "touchend" && type !== "touchcancel" ? list : [] });
  Object.defineProperty(ev, "changedTouches", { value: list });
  Object.defineProperty(ev, "timeStamp", { value: at });
  return ev;
};

const render = (onClose: () => void, open = true, children: ReactNode = createElement("div", null, "body")) => act(() => {
  root.render(createElement(MobileSheet, { open, title: "筛选", onClose, children }));
});

const sheetOf = (): HTMLElement => host.querySelector<HTMLElement>(".mb-sheet")!;

const click = (): MouseEvent => {
  const ev = new MouseEvent("click", { bubbles: true, cancelable: true });
  document.body.dispatchEvent(ev);
  return ev;
};

describe("MobileSheet 下滑关闭（261110）", () => {
  it("拖过阈值松手 → 关闭；拖动中表面进入 is-dragging", () => {
    expect(host.querySelector(".mb-sheet")).toBeNull();
    const onClose = vi.fn();
    render(onClose);
    const el = sheetOf();
    act(() => { el.dispatchEvent(touch("touchstart", 100)); });
    act(() => { el.dispatchEvent(touch("touchmove", 260)); });
    expect(el.classList.contains("is-dragging")).toBe(true);
    act(() => { el.dispatchEvent(touch("touchend", 260)); });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("未过阈值松手 → 回弹，不关闭", () => {
    const onClose = vi.fn();
    render(onClose);
    const el = sheetOf();
    act(() => { el.dispatchEvent(touch("touchstart", 100)); });
    act(() => { el.dispatchEvent(touch("touchmove", 140)); });
    act(() => { el.dispatchEvent(touch("touchend", 140)); });
    expect(onClose).not.toHaveBeenCalled();
    expect(el.classList.contains("is-dragging")).toBe(false);
  });

  it("快甩：位移不大（30px）但够快（1.5px/ms）也关闭", () => {
    const onClose = vi.fn();
    render(onClose);
    const el = sheetOf();
    act(() => { el.dispatchEvent(touch("touchstart", 100, 1000)); });
    act(() => { el.dispatchEvent(touch("touchmove", 130, 1020)); }); // 30px / 20ms
    expect(el.classList.contains("is-dragging")).toBe(true);
    act(() => { el.dispatchEvent(touch("touchend", 130, 1020)); });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("慢拖同样 30px 不关闭（速度没到）", () => {
    const onClose = vi.fn();
    render(onClose);
    const el = sheetOf();
    act(() => { el.dispatchEvent(touch("touchstart", 100, 1000)); });
    act(() => { el.dispatchEvent(touch("touchmove", 130, 1800)); }); // 30px / 800ms
    act(() => { el.dispatchEvent(touch("touchend", 130, 1800)); });
    expect(onClose).not.toHaveBeenCalled();
  });

  it("起手点在输入控件/可编辑区内部 → 不启动拖拽", () => {
    const onClose = vi.fn();
    render(onClose, true, createElement("div", null,
      createElement("input", { "data-testid": "text" }),
      createElement("div", { "data-testid": "editable", contentEditable: true, suppressContentEditableWarning: true }, "正文"),
    ));
    const el = sheetOf();
    for (const target of [host.querySelector("input")!, host.querySelector("[data-testid='editable']")!]) {
      act(() => { target.dispatchEvent(touch("touchstart", 100)); });
      act(() => { target.dispatchEvent(touch("touchmove", 320)); });
      expect(el.classList.contains("is-dragging"), target.tagName).toBe(false);
      expect(el.style.transform).toBe("");
      act(() => { target.dispatchEvent(touch("touchend", 320)); });
    }
    expect(onClose).not.toHaveBeenCalled();
  });

  it("内部滚动容器不在顶部 → 不接手势（不抢列表滚动）", () => {
    const onClose = vi.fn();
    render(onClose);
    const el = sheetOf();
    const body = el.querySelector<HTMLElement>(".mb-sheet__body")!;
    Object.defineProperty(body, "scrollTop", { value: 120, configurable: true });
    act(() => { el.dispatchEvent(touch("touchstart", 100)); });
    act(() => { el.dispatchEvent(touch("touchmove", 300)); });
    expect(el.classList.contains("is-dragging")).toBe(false);
    act(() => { el.dispatchEvent(touch("touchend", 300)); });
    expect(onClose).not.toHaveBeenCalled();
  });

  it("拖动进度写到 scrim 与 sheet 的共同祖先（--mb-sheet-drag），松手清掉", () => {
    const onClose = vi.fn();
    render(onClose);
    const el = sheetOf();
    const parent = el.parentElement!;
    el.getBoundingClientRect = () => ({ top: 400, height: 400, bottom: 800, left: 0, right: 390, width: 390, x: 0, y: 400, toJSON: () => ({}) } as DOMRect);
    act(() => { el.dispatchEvent(touch("touchstart", 100)); });
    act(() => { el.dispatchEvent(touch("touchmove", 300)); }); // 拖 200 / 高 400 = 0.5
    expect(parent.style.getPropertyValue(SWIPE_DOWN_DRAG_VAR)).toBe("0.5");
    act(() => { el.dispatchEvent(touch("touchmove", 600)); }); // 越拖越黑：进度夹到 1
    expect(parent.style.getPropertyValue(SWIPE_DOWN_DRAG_VAR)).toBe("1");
    act(() => { el.dispatchEvent(touch("touchend", 600)); });
    expect(parent.style.getPropertyValue(SWIPE_DOWN_DRAG_VAR)).toBe("");
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("拖动中整块卸载（路由切换/父级重渲染）也会清掉进度变量，遮罩不会永久变淡", () => {
    const onClose = vi.fn();
    render(onClose);
    const el = sheetOf();
    const parent = el.parentElement!;
    el.getBoundingClientRect = () => ({ top: 400, height: 400, bottom: 800, left: 0, right: 390, width: 390, x: 0, y: 400, toJSON: () => ({}) } as DOMRect);
    act(() => { el.dispatchEvent(touch("touchstart", 100)); });
    act(() => { el.dispatchEvent(touch("touchmove", 300)); });
    expect(parent.style.getPropertyValue(SWIPE_DOWN_DRAG_VAR)).toBe("0.5");
    // 直接把整棵树换掉 = MobileSheet 卸载（cleanup 可能晚于 DOM 移除，挂点只能靠缓存的那个祖先）
    act(() => { root.render(createElement("div", null, "closed")); });
    expect(parent.style.getPropertyValue(SWIPE_DOWN_DRAG_VAR)).toBe("");
  });

  it("确实 dismiss 后吞掉紧随的一次 click（松手补发的不许点穿到下层）", () => {
    const onClose = vi.fn();
    render(onClose);
    const el = sheetOf();
    act(() => { el.dispatchEvent(touch("touchstart", 100)); });
    act(() => { el.dispatchEvent(touch("touchmove", 260)); });
    act(() => { el.dispatchEvent(touch("touchend", 260)); });
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(click().defaultPrevented).toBe(true);
    expect(click().defaultPrevented).toBe(false); // 只吞一次
  });

  it("回弹（没 dismiss）不吞 click —— 正常点按不受影响", () => {
    const onClose = vi.fn();
    render(onClose);
    const el = sheetOf();
    act(() => { el.dispatchEvent(touch("touchstart", 100)); });
    act(() => { el.dispatchEvent(touch("touchmove", 140)); });
    act(() => { el.dispatchEvent(touch("touchend", 140)); });
    expect(onClose).not.toHaveBeenCalled();
    expect(click().defaultPrevented).toBe(false);
  });

  it("吞 click 的窗口到点自动摘掉（不会一直吃掉后续点击）", async () => {
    swallowNextClick(1);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(click().defaultPrevented).toBe(false);
  });
});
