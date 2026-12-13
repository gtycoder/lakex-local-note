// @vitest-environment jsdom
/**
 * 261213 活动轨召唤目录（替换旧左缘跟手把手）行为护栏：
 *  · 文档空间悬停轨 → 驻留 RAIL_REVEAL_DWELL_MS(240) 才浮出目录；提前离开/失焦取消；
 *  · 目录已固定（docked）或非文档空间（enabled=false）⇒ 不召唤；
 *  · 指针移进目录浮层本身 ⇒ 不收起。
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useRailReveal } from "./useRailReveal";
import { RAIL_REVEAL_DWELL_MS } from "../desktop/desktopTypes";

const show = vi.fn();
const hide = vi.fn();
let api: ReturnType<typeof useRailReveal> | null = null;
let host: HTMLDivElement;
let root: Root;

function Harness(props: { enabled: boolean; mode: string }) {
  api = useRailReveal({
    enabled: props.enabled,
    showSidebarPreview: show,
    hideSidebarPreview: hide,
    sidebarRenderMode: props.mode,
  });
  return null;
}

function mount(props: { enabled: boolean; mode: string }) {
  act(() => { root.render(<Harness {...props} />); });
}
const enter = () => act(() => { api?.onRailPointerEnter({ buttons: 0 } as never); });
const leave = (relatedTarget: EventTarget | null = null) => act(() => { api?.onRailPointerLeave({ relatedTarget } as never); });

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.useFakeTimers();
  show.mockReset();
  hide.mockReset();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  document.body.innerHTML = "";
  vi.useRealTimers();
});

describe("活动轨召唤目录栏", () => {
  it("驻留 240ms 才浮出：提前离开取消且不弹", () => {
    mount({ enabled: true, mode: "collapsed" });
    enter();
    act(() => vi.advanceTimersByTime(RAIL_REVEAL_DWELL_MS - 1));
    expect(show).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(1));
    expect(show).toHaveBeenCalledTimes(1);

    show.mockReset();
    enter();
    act(() => vi.advanceTimersByTime(100));
    leave();
    act(() => vi.advanceTimersByTime(1000));
    expect(show).not.toHaveBeenCalled();
    expect(hide).toHaveBeenCalled();
  });

  it("目录已固定（docked）/非文档空间（enabled=false）不召唤", () => {
    mount({ enabled: true, mode: "docked" });
    enter();
    act(() => vi.advanceTimersByTime(1000));
    expect(show).not.toHaveBeenCalled();

    mount({ enabled: false, mode: "collapsed" });
    enter();
    act(() => vi.advanceTimersByTime(1000));
    expect(show).not.toHaveBeenCalled();
  });

  it("指针移进目录浮层本身 ⇒ 不收起；移出则收起", () => {
    mount({ enabled: true, mode: "collapsed" });
    const panel = document.createElement("div");
    panel.className = "sidebar";
    document.body.append(panel);
    enter();
    act(() => vi.advanceTimersByTime(RAIL_REVEAL_DWELL_MS));
    leave(panel);
    expect(hide).not.toHaveBeenCalled();
    leave(document.body);
    expect(hide).toHaveBeenCalledTimes(1);
  });

  it("窗口失焦取消驻留（回来不莫名弹出）", () => {
    mount({ enabled: true, mode: "collapsed" });
    enter();
    act(() => { window.dispatchEvent(new Event("blur")); });
    act(() => vi.advanceTimersByTime(1000));
    expect(show).not.toHaveBeenCalled();
  });
});
