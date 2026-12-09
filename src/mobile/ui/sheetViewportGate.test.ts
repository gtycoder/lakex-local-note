// @vitest-environment jsdom
/**
 * 261209 M3：Sheet 打开前等视口稳定（键盘收起途中不许先弹半屏再被顶走）。
 * · 纯函数三态（已稳定 / 需等待 / 超时放行）逐态钉死；
 * · MobileSheet 侧只验接线：视口没满高时**不挂载**，满高稳定后挂载；无 visualViewport 立即挂载。
 */
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MobileSheet } from "./MobileSheet";
import {
  SHEET_VIEWPORT_STABLE_MS,
  SHEET_VIEWPORT_TIMEOUT_MS,
  gateSheetViewport,
  viewportIsFull,
  type SheetViewportSample,
} from "./sheetViewportGate";

const sample = (over: Partial<SheetViewportSample> = {}): SheetViewportSample => ({
  height: 800,
  fullHeight: 800,
  now: 0,
  startedAt: 0,
  stableSince: null,
  ...over,
});

describe("sheetViewportGate 判据（三态）", () => {
  it("高度信息缺失（无 visualViewport / 视口为 0）⇒ 立即放行", () => {
    expect(gateSheetViewport(sample({ fullHeight: 0 }))).toEqual({ decision: "open", stableSince: null });
    expect(gateSheetViewport(sample({ height: 0 }))).toEqual({ decision: "open", stableSince: null });
  });

  it("已满高但还不满 32ms ⇒ 等待；满 32ms ⇒ 放行", () => {
    const first = gateSheetViewport(sample({ now: 0 }));
    expect(first).toEqual({ decision: "wait", stableSince: 0 });
    expect(gateSheetViewport(sample({ now: SHEET_VIEWPORT_STABLE_MS - 1, stableSince: first.stableSince })).decision).toBe("wait");
    expect(gateSheetViewport(sample({ now: SHEET_VIEWPORT_STABLE_MS, stableSince: first.stableSince })).decision).toBe("open");
  });

  it("键盘还在（可见高 < 满高 - 2）⇒ 等待，且把「已满高起点」清空", () => {
    const first = gateSheetViewport(sample({ now: 0 }));
    const shrunk = gateSheetViewport(sample({ now: 16, height: 500, stableSince: first.stableSince }));
    expect(shrunk).toEqual({ decision: "wait", stableSince: null });
    // 视口回弹到满高：从这一刻重新计时（不是沿用旧的 stableSince）
    const refilled = gateSheetViewport(sample({ now: 100, stableSince: shrunk.stableSince }));
    expect(refilled).toEqual({ decision: "wait", stableSince: 100 });
    expect(gateSheetViewport(sample({ now: 132, stableSince: refilled.stableSince })).decision).toBe("open");
  });

  it("「此刻已满高」判据带 ±2 容差（打开路径的立即开快捷出口用它）", () => {
    expect(viewportIsFull(800, 800)).toBe(true);
    expect(viewportIsFull(799, 800)).toBe(true);
    expect(viewportIsFull(798, 800)).toBe(true);
    expect(viewportIsFull(700, 800)).toBe(false);
    expect(viewportIsFull(0, 800)).toBe(false);
    expect(viewportIsFull(800, 0)).toBe(false);
  });

  it("视口一直在动 ⇒ 等满 1s 超时放行（宁可弹一下也不让面板打不开）", () => {
    expect(gateSheetViewport(sample({ now: SHEET_VIEWPORT_TIMEOUT_MS - 1, height: 500 })).decision).toBe("wait");
    expect(gateSheetViewport(sample({ now: SHEET_VIEWPORT_TIMEOUT_MS, height: 500 })).decision).toBe("open");
  });
});

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
let viewport: { height: number };

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  Object.defineProperty(window, "innerHeight", { configurable: true, value: 800 });
  viewport = { height: 800 };
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  Reflect.deleteProperty(window, "visualViewport");
  Reflect.deleteProperty(window, "innerHeight");
  vi.unstubAllGlobals();
});

const render = async (onClose = vi.fn()) => {
  await act(async () => {
    root.render(createElement(MobileSheet, { open: true, title: "筛选", onClose, children: createElement("div", null, "body") }));
  });
};

describe("MobileSheet 打开前等视口稳定", () => {
  it("视口没满高 ⇒ 不挂载；满高并稳定后挂载（键盘收起途中不先弹半屏）", async () => {
    viewport.height = 500;
    Object.defineProperty(window, "visualViewport", { configurable: true, value: viewport });
    await render();
    expect(host.querySelector(".mb-sheet")).toBeNull(); // 键盘还在：先不画
    expect(host.querySelector(".mb-scrim")).toBeNull();

    viewport.height = 700; // 键盘正在收，还在动
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 40)); });
    expect(host.querySelector(".mb-sheet")).toBeNull();

    viewport.height = 800; // 收到位
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 80)); });
    expect(host.querySelector(".mb-sheet")).not.toBeNull();
    expect(host.querySelector(".mb-scrim")).not.toBeNull();
  });

  it("无 visualViewport（桌面/测试环境）⇒ 立即挂载，零等待", async () => {
    await render();
    expect(host.querySelector(".mb-sheet")).not.toBeNull();
  });
});
