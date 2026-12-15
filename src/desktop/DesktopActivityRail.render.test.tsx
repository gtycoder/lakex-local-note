// @vitest-environment jsdom
/**
 * 261213 活动轨行为护栏（上下两区 + 自定义顺序/跨区交换）：
 *  ① 默认两区：上区 小记/知识库/标签/AI 写作/日记、下区 资源/回收站/设置（中间弹性留白）；
 *  ② 顺序来自设备本地 store（两区可自定义），设置里关闭的空间不渲染但保留分区位置；
 *  ③ 选中态 = 当前空间；点击切空间 / 设置单独回调；
 *  ④ 区内拖动 / 跨区拖动（越过留白中线）/ ⌥↑⌥↓ 均落盘；拖动后那次 click 被吞；
 *  ⑤ 文档空间才接召唤目录的指针 handlers。
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { RAIL_ORDER_STORAGE_KEY, getRailZones, resetRailOrderStoreForTest } from "../lib/railOrderStore";
import { DesktopActivityRail, type DesktopActivityRailProps } from "./DesktopActivityRail";

const hiddenState = vi.hoisted(() => ({ ids: [] as string[] }));

vi.mock("../hooks/useHiddenDesktopSpaces", () => ({
  useHiddenDesktopSpaces: () => ({
    hidden: hiddenState.ids,
    visible: [],
    isVisible: (id: string) => !hiddenState.ids.includes(id),
    toggle: () => undefined,
  }),
}));

let host: HTMLDivElement;
let root: Root;
const onSwitchWorkspace = vi.fn();
const onOpenSettings = vi.fn();
const onReorderStart = vi.fn();
const hoverEnter = vi.fn();
const hoverLeave = vi.fn();

const TOP_LABELS = ["小记", "知识库", "标签", "AI 写作", "日记"];
const BOTTOM_LABELS = ["资源", "回收站", "偏好设置"];

beforeAll(() => {
  // jsdom 没有 Web Animations API；轨重排后的 FLIP 让位会调用 animate。
  if (typeof Element.prototype.animate !== "function") {
    Element.prototype.animate = vi.fn(() => ({ cancel: vi.fn() })) as unknown as Element["animate"];
  }
});

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver = class {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  };
  hiddenState.ids = [];
  resetRailOrderStoreForTest();
  window.localStorage.clear();
  onSwitchWorkspace.mockReset();
  onOpenSettings.mockReset();
  onReorderStart.mockReset();
  hoverEnter.mockReset();
  hoverLeave.mockReset();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  document.body.innerHTML = "";
  window.localStorage.clear();
});

function render(overrides: Partial<DesktopActivityRailProps> = {}) {
  act(() => {
    root.render(
      <DesktopActivityRail
        desktopWorkspace="library"
        onSwitchWorkspace={onSwitchWorkspace}
        onOpenSettings={onOpenSettings}
        {...overrides}
      />,
    );
  });
}

const rail = () => host.querySelector<HTMLElement>('nav[aria-label="一级空间"]')!;
const buttons = () => [...rail().querySelectorAll<HTMLButtonElement>("button")];
const labels = () => buttons().map((b) => b.getAttribute("aria-label"));
const button = (label: string) => rail().querySelector<HTMLButtonElement>('button[aria-label="' + label + '"]')!;

/** 给 jsdom 按钮造两区几何：上区 y=0..，下区 y=600..（中间即留白）。 */
function mockRects() {
  buttons().forEach((b) => {
    const label = b.getAttribute("aria-label") ?? "";
    const topIndex = TOP_LABELS.indexOf(label);
    const bottomIndex = BOTTOM_LABELS.indexOf(label);
    const y = topIndex >= 0 ? topIndex * 40 : 600 + bottomIndex * 40;
    b.getBoundingClientRect = () => ({
      top: y, bottom: y + 27, height: 27, y,
      left: 0, right: 38, width: 38, x: 0, toJSON: () => ({}),
    }) as DOMRect;
  });
}

function press(id: string, clientY: number) {
  act(() => { button(id).dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, button: 0, clientY })); });
}
function dragTo(clientY: number) {
  act(() => { window.dispatchEvent(new MouseEvent("pointermove", { bubbles: true, clientY, buttons: 1 })); });
}
function release() {
  act(() => { window.dispatchEvent(new MouseEvent("pointerup", { bubbles: true })); });
}
function key(label: string, key: "ArrowUp" | "ArrowDown") {
  act(() => { button(label).dispatchEvent(new KeyboardEvent("keydown", { key, altKey: true, bubbles: true })); });
}

describe("桌面活动轨（上下两区 + 自定义顺序/跨区交换）", () => {
  it("默认两区：上区五个空间、下区 资源/回收站/设置，中间有弹性留白", () => {
    render();
    expect(labels()).toEqual([...TOP_LABELS, ...BOTTOM_LABELS]);
    const children = [...rail().children];
    expect(children[TOP_LABELS.length].classList.contains("activity-rail__spacer")).toBe(true);
  });

  it("分区顺序来自设备本地 store（自定义两区照原样渲染）", () => {
    window.localStorage.setItem(RAIL_ORDER_STORAGE_KEY, JSON.stringify({
      top: ["settings", "trash"],
      bottom: ["library", "quick-notes", "tags", "ai-writing", "diary", "resources"],
    }));
    resetRailOrderStoreForTest();
    render();
    expect(labels()).toEqual(["偏好设置", "回收站", "知识库", "小记", "标签", "AI 写作", "日记", "资源"]);
  });

  it("设置里关闭的空间不渲染（但保留其分区位置）", () => {
    hiddenState.ids = ["ai-writing"];
    render();
    expect(labels()).not.toContain("AI 写作");
    expect(labels()).toContain("日记");
    hiddenState.ids = ["ai-writing", "diary"];
    render();
    expect(labels()).not.toContain("日记");
    // 重新显示后回到上区原位置（分区由 store 决定，不因隐藏改写）。
    hiddenState.ids = [];
    render();
    expect(labels().slice(0, 5)).toEqual(TOP_LABELS);
  });

  it("选中态 = 当前空间；点击切空间 / 设置单独回调", () => {
    render({ desktopWorkspace: "tags" });
    const active = button("标签");
    expect(active.getAttribute("aria-current")).toBe("page");
    expect(active.classList.contains("is-selected")).toBe(true);
    act(() => { button("小记").click(); });
    expect(onSwitchWorkspace).toHaveBeenCalledWith("quick-notes");
    act(() => { button("回收站").click(); });
    expect(onSwitchWorkspace).toHaveBeenCalledWith("trash");
    act(() => { button("偏好设置").click(); });
    expect(onOpenSettings).toHaveBeenCalledTimes(1);
  });

  it("⌥↑/⌥↓：区内换位 + 到边界跨区（下区首项↑ → 上区末尾；上区末项↓ → 下区开头）", () => {
    render();
    key("日记", "ArrowUp");
    expect(getRailZones().top.slice(-2)).toEqual(["diary", "ai-writing"]);
    // 下移到本区末尾（一次）→ 再下移跨到下方区开头。
    key("日记", "ArrowDown");
    expect(getRailZones().top.at(-1)).toBe("diary");
    key("日记", "ArrowDown");
    expect(getRailZones().bottom[0]).toBe("diary");
    // 下区首项上移：跨回上区末尾；下区剩余顺序回到默认。
    key("日记", "ArrowUp");
    expect(getRailZones().top.at(-1)).toBe("diary");
    expect(getRailZones().bottom).toEqual(["resources", "trash", "settings"]);
    // 下区区内换位：回收站上移一位（资源 / 回收站 / 设置 → 回收站 / 资源 / 设置）。
    key("回收站", "ArrowUp");
    expect(getRailZones().bottom).toEqual(["trash", "resources", "settings"]);
  });

  it("区内拖动：越过目标中点即插入", () => {
    render();
    mockRects();
    press("知识库", 45);
    dragTo(95);
    expect(getRailZones().top.slice(0, 4)).toEqual(["quick-notes", "tags", "library", "ai-writing"]);
    release();
  });

  it("跨区拖动：越过两区留白中线 ⇒ 进入另一区；拖动开始回调 + 松手后 click 被吞", async () => {
    render({ onReorderStart });
    mockRects();
    press("知识库", 45);
    dragTo(650);
    expect(onReorderStart).toHaveBeenCalledTimes(1);
    expect(getRailZones().top).not.toContain("library");
    expect(getRailZones().bottom).toEqual(["resources", "library", "trash", "settings"]);
    release();
    act(() => { button("小记").dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    expect(onSwitchWorkspace).not.toHaveBeenCalled();
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    act(() => { button("小记").dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    expect(onSwitchWorkspace).toHaveBeenCalledWith("quick-notes");
  });

  it("悬停气泡：标题 + ⌘ 快捷键 + 单击/拖动说明（复用公共 .ln-tip）", async () => {
    vi.useFakeTimers();
    try {
      render();
      act(() => { button("知识库").dispatchEvent(new MouseEvent("pointerover", { bubbles: true, cancelable: true, relatedTarget: null })); });
      await act(async () => { await vi.advanceTimersByTimeAsync(320); });
      const tip = document.querySelector<HTMLElement>('[role="tooltip"]');
      expect(tip).not.toBeNull();
      expect(tip!.className).toContain("ln-tip--stack");
      expect(tip!.textContent).toContain("知识库");
      expect(tip!.textContent).toContain("⌘1");
      expect(tip!.textContent).toContain("单击 切换空间");
      expect(tip!.textContent).toContain("调整位置与分区");
    } finally {
      vi.useRealTimers();
    }
  });

  it("手抖越过 6px 但顺序未变 ⇒ 仍按点击切空间（不吞主入口点击）", () => {
    render();
    mockRects();
    press("小记", 5);
    dragTo(12);
    expect(getRailZones().top[0]).toBe("quick-notes");
    release();
    act(() => { button("小记").dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    expect(onSwitchWorkspace).toHaveBeenCalledWith("quick-notes");
  });

  it("松手落在窗口外（blur / buttons=0）：拖动自动收尾，不会悬停即重排", () => {
    render();
    mockRects();
    press("知识库", 45);
    dragTo(650);
    expect(rail().getAttribute("data-dragging")).toBe("true");
    act(() => { window.dispatchEvent(new Event("blur")); });
    expect(rail().getAttribute("data-dragging")).toBeNull();
    const after = getRailZones();
    act(() => { window.dispatchEvent(new MouseEvent("pointermove", { bubbles: true, clientY: 10, buttons: 0 })); });
    expect(getRailZones()).toEqual(after);
  });
  it("只有传入 hover handlers 时才接指针（文档空间）；事件透传给宿主", () => {
    const hover = { onPointerEnter: hoverEnter, onPointerLeave: hoverLeave, onPointerCancel: vi.fn(), onPointerDown: vi.fn() };
    render({ hover });
    act(() => { rail().dispatchEvent(new MouseEvent("pointerover", { bubbles: true })); });
    expect(hoverEnter).toHaveBeenCalled();
    act(() => { rail().dispatchEvent(new MouseEvent("pointerout", { bubbles: true, relatedTarget: document.body })); });
    expect(hoverLeave).toHaveBeenCalled();
  });

  it("接线棘轮：App 只对文档空间接召唤；左缘跟手把手已删除", () => {
    // jsdom 环境的 import.meta.url 不是 file 协议 ⇒ 用 cwd（vitest 跑在仓库根）拼路径。
    const app = readFileSync(path.join(process.cwd(), "src/App.tsx"), "utf8");
    const chrome = readFileSync(path.join(process.cwd(), "src/styles/chrome.css"), "utf8");
    expect(app).toContain("useRailReveal");
    expect(app).toContain('hover={desktopWorkspace === "library" ? {');
    expect(app).not.toContain("edge-hotzone");
    expect(chrome).not.toContain("edge-hotzone");
  });
});
