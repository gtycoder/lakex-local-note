// @vitest-environment jsdom
/**
 * 活动轨行为护栏（上下两区 + 设备本地顺序 / 跨区交换）：
 *  ① 默认六个一级空间全在上区，下区为空；中间有弹性留白；
 *  ② 分区与顺序来自设备本地 store；旧平铺数组归上区、旧两区对象保留分区；
 *  ③ 设置里关闭的空间 / 不可用的本地文件不渲染，但保留分区位置；
 *  ④ 选中态 = 当前空间；点击切空间；
 *  ⑤ 拖动 / ⌥↑⌥↓ 区内换位、到边界跨区，落盘；拖动后那次 click 被吞；
 *  ⑥ 文档空间才接召唤目录的指针 handlers。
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
const onReorderStart = vi.fn();
const hoverEnter = vi.fn();
const hoverLeave = vi.fn();

const LABELS = ["小记", "知识库", "标签", "AI 写作", "日记", "本地文件"];
const ID_BY_LABEL: Record<string, string> = {
  小记: "quick-notes", 知识库: "library", 标签: "tags", "AI 写作": "ai-writing", 日记: "diary", 本地文件: "local-files",
};
const DEFAULT_TOP = ["quick-notes", "library", "tags", "ai-writing", "diary", "local-files"];
const animateMock = vi.fn(() => ({ cancel: vi.fn() }));

beforeAll(() => {
  // jsdom 没有 Web Animations API；轨重排后的 FLIP 让位会调用 animate。
  Element.prototype.animate = animateMock as unknown as Element["animate"];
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
  onReorderStart.mockReset();
  hoverEnter.mockReset();
  hoverLeave.mockReset();
  animateMock.mockClear();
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
        {...overrides}
      />,
    );
  });
}

const rail = () => host.querySelector<HTMLElement>('nav[aria-label="一级空间"]')!;
const buttons = () => [...rail().querySelectorAll<HTMLButtonElement>("button")];
const labels = () => buttons().map((b) => b.getAttribute("aria-label"));
const button = (label: string) => rail().querySelector<HTMLButtonElement>('button[aria-label="' + label + '"]')!;

/** 给 jsdom 按钮造两区几何：上区 y=0..，下区 y=600..；轨容器 y=0..800。 */
function mockRects() {
  const zones = getRailZones();
  buttons().forEach((b) => {
    const id = ID_BY_LABEL[b.getAttribute("aria-label") ?? ""];
    const topIndex = zones.top.indexOf(id as never);
    const bottomIndex = zones.bottom.indexOf(id as never);
    const y = topIndex >= 0 ? topIndex * 40 : 600 + Math.max(0, bottomIndex) * 40;
    b.getBoundingClientRect = () => ({
      top: y, bottom: y + 27, height: 27, y,
      left: 0, right: 38, width: 38, x: 0, toJSON: () => ({}),
    }) as DOMRect;
  });
  rail().getBoundingClientRect = () => ({
    top: 0, bottom: 800, height: 800, y: 0,
    left: 0, right: 34, width: 34, x: 0, toJSON: () => ({}),
  }) as DOMRect;
}

/** 给按钮按当前 DOM 顺序造单列几何（重排前后 top 会变，供 FLIP 计算差值）。 */
function mockOrderedRects() {
  buttons().forEach((b) => {
    b.getBoundingClientRect = () => {
      const y = buttons().indexOf(b) * 40;
      return {
        top: y, bottom: y + 27, height: 27, y,
        left: 0, right: 38, width: 38, x: 0, toJSON: () => ({}),
      } as DOMRect;
    };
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
function spacerIndex() {
  return [...rail().children].findIndex((el) => el.classList.contains("activity-rail__spacer"));
}

describe("桌面活动轨（上下两区 + 自定义顺序/跨区交换）", () => {
  it("默认：全部一级空间在上区、下区为空，中间有弹性留白", () => {
    render();
    expect(labels()).toEqual(LABELS);
    expect(getRailZones()).toEqual({ top: DEFAULT_TOP, bottom: [] });
    expect(spacerIndex()).toBe(LABELS.length);
    expect([...rail().children].at(-1)?.classList.contains("activity-rail__spacer")).toBe(true);
    expect(labels()).not.toContain("资源");
    expect(labels()).not.toContain("回收站");
    expect(labels()).not.toContain("偏好设置");
  });

  it("分区与顺序来自设备本地 store（自定义两区照原样渲染）", () => {
    window.localStorage.setItem(RAIL_ORDER_STORAGE_KEY, JSON.stringify({
      top: ["diary", "library"],
      bottom: ["tags", "quick-notes", "ai-writing", "local-files"],
    }));
    resetRailOrderStoreForTest();
    render();
    expect(labels()).toEqual(["日记", "知识库", "标签", "小记", "AI 写作", "本地文件"]);
    expect(spacerIndex()).toBe(2);
    expect(getRailZones().bottom).toEqual(["tags", "quick-notes", "ai-writing", "local-files"]);
  });

  it("旧版平铺数组：保留自定义顺序并全部归入上区", () => {
    window.localStorage.setItem(RAIL_ORDER_STORAGE_KEY, JSON.stringify(["diary", "local-files", "library", "tags", "quick-notes", "ai-writing"]));
    resetRailOrderStoreForTest();
    render();
    expect(labels()).toEqual(["日记", "本地文件", "知识库", "标签", "小记", "AI 写作"]);
    expect(getRailZones().bottom).toEqual([]);
    expect(spacerIndex()).toBe(6);
  });

  it("旧版两区存储：保留分区，工具 / 设置 id 丢弃并补缺", () => {
    window.localStorage.setItem(RAIL_ORDER_STORAGE_KEY, JSON.stringify({
      top: ["diary", "resources"],
      bottom: ["library", "trash", "settings", "quick-notes"],
    }));
    resetRailOrderStoreForTest();
    render();
    expect(labels()).toEqual(["日记", "标签", "AI 写作", "本地文件", "知识库", "小记"]);
    expect(spacerIndex()).toBe(4);
    expect(getRailZones()).toEqual({
      top: ["diary", "tags", "ai-writing", "local-files"],
      bottom: ["library", "quick-notes"],
    });
  });

  it("设置里关闭的空间不渲染，但保留分区位置", () => {
    window.localStorage.setItem(RAIL_ORDER_STORAGE_KEY, JSON.stringify({
      top: ["quick-notes", "ai-writing", "library"],
      bottom: ["diary", "tags", "local-files"],
    }));
    resetRailOrderStoreForTest();
    hiddenState.ids = ["ai-writing"];
    render();
    expect(labels()).toEqual(["小记", "知识库", "日记", "标签", "本地文件"]);
    expect(spacerIndex()).toBe(2);
    expect(getRailZones().top).toEqual(["quick-notes", "ai-writing", "library"]);
    hiddenState.ids = [];
    render();
    expect(labels()).toEqual(["小记", "AI 写作", "知识库", "日记", "标签", "本地文件"]);
  });

  it("选中态 = 当前空间；点击切空间", () => {
    render({ desktopWorkspace: "tags" });
    const active = button("标签");
    expect(active.getAttribute("aria-current")).toBe("page");
    expect(active.classList.contains("is-selected")).toBe(true);
    act(() => { button("小记").click(); });
    expect(onSwitchWorkspace).toHaveBeenCalledWith("quick-notes");
  });

  it("本地文件空间：能力不可用时隐藏但保留分区；可用时按分区渲染且可点", () => {
    window.localStorage.setItem(RAIL_ORDER_STORAGE_KEY, JSON.stringify({
      top: ["quick-notes", "library", "tags", "ai-writing", "diary"],
      bottom: ["local-files"],
    }));
    resetRailOrderStoreForTest();
    render({ localFilesAvailable: false });
    expect(labels()).toEqual(["小记", "知识库", "标签", "AI 写作", "日记"]);
    expect(getRailZones().bottom).toEqual(["local-files"]);

    render({ localFilesAvailable: true, desktopWorkspace: "local-files" });
    expect(labels()).toEqual(["小记", "知识库", "标签", "AI 写作", "日记", "本地文件"]);
    expect(spacerIndex()).toBe(5);
    expect(button("本地文件").getAttribute("aria-current")).toBe("page");
    expect(button("知识库").getAttribute("aria-current")).toBeNull();
    act(() => { button("本地文件").click(); });
    expect(onSwitchWorkspace).toHaveBeenCalledWith("local-files");
  });

  it("⌥↑/⌥↓：区内换位，到边界跨区", () => {
    render();
    key("小记", "ArrowUp");
    expect(getRailZones().top).toEqual(DEFAULT_TOP);
    key("日记", "ArrowUp");
    expect(getRailZones().top).toEqual(["quick-notes", "library", "tags", "diary", "ai-writing", "local-files"]);
    key("日记", "ArrowDown");
    expect(getRailZones().top).toEqual(DEFAULT_TOP);
    // 上区末项 ↓ → 进入下区开头；下区首项 ↑ → 回到上区末尾。
    key("本地文件", "ArrowDown");
    expect(getRailZones().top).toEqual(["quick-notes", "library", "tags", "ai-writing", "diary"]);
    expect(getRailZones().bottom).toEqual(["local-files"]);
    key("本地文件", "ArrowDown");
    expect(getRailZones().bottom).toEqual(["local-files"]);
    key("本地文件", "ArrowUp");
    expect(getRailZones().bottom).toEqual([]);
    expect(getRailZones().top).toEqual(DEFAULT_TOP);
  });

  it("区内拖动：越过目标中点即插入", () => {
    render();
    mockRects();
    press("知识库", 45);
    dragTo(95);
    expect(getRailZones().top.slice(0, 4)).toEqual(["quick-notes", "tags", "library", "ai-writing"]);
    expect(getRailZones().bottom).toEqual([]);
    release();
  });

  it("跨区拖动：拖到下半区 ⇒ 落到底部；松手后那次 click 被吞", async () => {
    render({ onReorderStart });
    mockRects();
    press("知识库", 45);
    dragTo(650);
    expect(onReorderStart).toHaveBeenCalledTimes(1);
    expect(getRailZones().top).not.toContain("library");
    expect(getRailZones().bottom).toEqual(["library"]);
    release();
    act(() => { button("小记").dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    expect(onSwitchWorkspace).not.toHaveBeenCalled();
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    act(() => { button("小记").dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    expect(onSwitchWorkspace).toHaveBeenCalledWith("quick-notes");
  });

  it("跨区拖动：从下区拖回上区", () => {
    window.localStorage.setItem(RAIL_ORDER_STORAGE_KEY, JSON.stringify({
      top: ["quick-notes", "library", "tags", "diary", "local-files"],
      bottom: ["ai-writing"],
    }));
    resetRailOrderStoreForTest();
    render();
    mockRects();
    press("AI 写作", 645);
    dragTo(5);
    expect(getRailZones().top[0]).toBe("ai-writing");
    expect(getRailZones().bottom).toEqual([]);
    release();
  });

  it("FLIP 读取 --lake-motion-panel / --lake-ease-standard；reduced-motion 下不创建动画", () => {
    render();
    mockOrderedRects();
    buttons().forEach((b) => {
      b.style.setProperty("--lake-motion-panel", "340ms");
      b.style.setProperty("--lake-ease-standard", "ease-out");
    });
    animateMock.mockClear();
    key("日记", "ArrowUp");
    expect(animateMock).toHaveBeenCalledTimes(2);
    const firstFrames = (animateMock.mock.calls as unknown as Array<[Array<{ transform: string }>, unknown]>)
      .map(([keyframes]) => keyframes[0].transform);
    expect(firstFrames.sort()).toEqual(["translateY(-40px)", "translateY(40px)"]);
    for (const [keyframes, options] of animateMock.mock.calls as unknown as [Array<{ transform: string }>, { duration: number; easing: string }][]) {
      expect(keyframes[1].transform).toBe("none");
      expect(options).toEqual({ duration: 340, easing: "ease-out" });
    }

    animateMock.mockClear();
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query.includes("prefers-reduced-motion"),
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      addListener: () => undefined,
      removeListener: () => undefined,
    }));
    try {
      key("日记", "ArrowDown");
    } finally {
      vi.unstubAllGlobals();
    }
    expect(animateMock).not.toHaveBeenCalled();
  });

  it("悬停气泡只保留名称和快捷键", async () => {
    vi.useFakeTimers();
    try {
      render();
      act(() => { button("知识库").dispatchEvent(new MouseEvent("pointerover", { bubbles: true, cancelable: true, relatedTarget: null })); });
      await act(async () => { await vi.advanceTimersByTimeAsync(320); });
      const tip = document.querySelector<HTMLElement>('[role="tooltip"]');
      expect(tip).not.toBeNull();
      expect(tip!.textContent).toContain("知识库");
      expect(tip!.textContent).toContain("⌘1");
      expect(tip!.textContent).not.toContain("切换空间");
      expect(tip!.textContent).not.toContain("调整位置与分区");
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
