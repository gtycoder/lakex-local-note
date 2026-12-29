// @vitest-environment jsdom
/**
 * 261221 活动轨行为护栏（单列表 + 设备本地顺序）：
 *  ① 默认列五个核心一级空间 + 本机可用的「本地文件」；资源 / 回收站 / 设置已迁入左上工作区菜单；
 *  ② 顺序来自设备本地 store；设置里关闭的空间不渲染；
 *  ③ 选中态 = 当前空间；点击切空间；
 *  ④ 拖动 / ⌥↑⌥↓ 换位落盘，边界不动；拖动后那次 click 被吞；
 *  ⑤ 文档空间才接召唤目录的指针 handlers。
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { RAIL_ORDER_STORAGE_KEY, getRailOrder, resetRailOrderStoreForTest } from "../lib/railOrderStore";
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

/** 给 jsdom 按钮造单列几何：每项 40px。 */
function mockRects() {
  buttons().forEach((b) => {
    const index = LABELS.indexOf(b.getAttribute("aria-label") ?? "");
    const y = index * 40;
    b.getBoundingClientRect = () => ({
      top: y, bottom: y + 27, height: 27, y,
      left: 0, right: 38, width: 38, x: 0, toJSON: () => ({}),
    }) as DOMRect;
  });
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

describe("桌面活动轨（单列表 + 自定义顺序）", () => {
  it("默认五个核心一级空间 + 本地文件；资源 / 回收站 / 设置不在轨道上", () => {
    render();
    expect(labels()).toEqual(LABELS);
    expect(labels()).not.toContain("资源");
    expect(labels()).not.toContain("回收站");
    expect(labels()).not.toContain("偏好设置");
    expect(rail().querySelector(".activity-rail__spacer")).toBeNull();
  });

  it("顺序来自设备本地 store（自定义顺序照原样渲染）", () => {
    window.localStorage.setItem(RAIL_ORDER_STORAGE_KEY, JSON.stringify(["diary", "local-files", "library", "tags", "quick-notes", "ai-writing"]));
    resetRailOrderStoreForTest();
    render();
    expect(labels()).toEqual(["日记", "本地文件", "知识库", "标签", "小记", "AI 写作"]);
  });

  it("旧版两区存储：按 top → bottom 只取一级空间，工具 / 设置 id 丢弃并补缺", () => {
    window.localStorage.setItem(RAIL_ORDER_STORAGE_KEY, JSON.stringify({
      top: ["diary", "resources"],
      bottom: ["library", "trash", "settings", "quick-notes"],
    }));
    resetRailOrderStoreForTest();
    render();
    expect(labels()).toEqual(["日记", "知识库", "小记", "标签", "AI 写作", "本地文件"]);
  });

  it("设置里关闭的空间不渲染", () => {
    hiddenState.ids = ["ai-writing"];
    render();
    expect(labels()).not.toContain("AI 写作");
    expect(labels()).toContain("日记");
    hiddenState.ids = ["ai-writing", "diary"];
    render();
    expect(labels()).not.toContain("日记");
    hiddenState.ids = [];
    render();
    expect(labels()).toEqual(LABELS);
  });

  it("选中态 = 当前空间；点击切空间", () => {
    render({ desktopWorkspace: "tags" });
    const active = button("标签");
    expect(active.getAttribute("aria-current")).toBe("page");
    expect(active.classList.contains("is-selected")).toBe(true);
    act(() => { button("小记").click(); });
    expect(onSwitchWorkspace).toHaveBeenCalledWith("quick-notes");
  });

  it("本地文件空间：能力不可用时隐藏；可用时可点且选中态独立", () => {
    render({ localFilesAvailable: false });
    expect(labels()).toEqual(["小记", "知识库", "标签", "AI 写作", "日记"]);

    render({ localFilesAvailable: true, desktopWorkspace: "local-files" });
    expect(labels()).toEqual(LABELS);
    expect(button("本地文件").getAttribute("aria-current")).toBe("page");
    expect(button("知识库").getAttribute("aria-current")).toBeNull();
    act(() => { button("本地文件").click(); });
    expect(onSwitchWorkspace).toHaveBeenCalledWith("local-files");
  });

  it("⌥↑/⌥↓：列表内换位，到达边界不动", () => {
    render();
    key("日记", "ArrowUp");
    expect(getRailOrder()).toEqual(["quick-notes", "library", "tags", "diary", "ai-writing", "local-files"]);
    key("日记", "ArrowUp");
    expect(getRailOrder()).toEqual(["quick-notes", "library", "diary", "tags", "ai-writing", "local-files"]);
    key("日记", "ArrowDown");
    expect(getRailOrder()).toEqual(["quick-notes", "library", "tags", "diary", "ai-writing", "local-files"]);
    key("日记", "ArrowDown");
    expect(getRailOrder()).toEqual(["quick-notes", "library", "tags", "ai-writing", "diary", "local-files"]);
    const atLast = getRailOrder();
    key("本地文件", "ArrowDown");
    expect(getRailOrder()).toEqual(atLast);
    key("本地文件", "ArrowUp");
    expect(getRailOrder()).toEqual(["quick-notes", "library", "tags", "ai-writing", "local-files", "diary"]);
    const atFirst = getRailOrder();
    key("小记", "ArrowUp");
    expect(getRailOrder()).toEqual(atFirst);
  });

  it("拖动：越过目标中点即插入", () => {
    render();
    mockRects();
    press("知识库", 45);
    dragTo(95);
    expect(getRailOrder().slice(0, 4)).toEqual(["quick-notes", "tags", "library", "ai-writing"]);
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

  it("拖到底：开始回调触发；松手后那次 click 被吞，随后可正常切空间", async () => {
    render({ onReorderStart });
    mockRects();
    press("知识库", 45);
    dragTo(500);
    expect(onReorderStart).toHaveBeenCalledTimes(1);
    expect(getRailOrder().at(-1)).toBe("library");
    release();
    act(() => { button("小记").dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    expect(onSwitchWorkspace).not.toHaveBeenCalled();
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    act(() => { button("小记").dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    expect(onSwitchWorkspace).toHaveBeenCalledWith("quick-notes");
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
    expect(getRailOrder()[0]).toBe("quick-notes");
    release();
    act(() => { button("小记").dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    expect(onSwitchWorkspace).toHaveBeenCalledWith("quick-notes");
  });

  it("松手落在窗口外（blur / buttons=0）：拖动自动收尾，不会悬停即重排", () => {
    render();
    mockRects();
    press("知识库", 45);
    dragTo(500);
    expect(rail().getAttribute("data-dragging")).toBe("true");
    act(() => { window.dispatchEvent(new Event("blur")); });
    expect(rail().getAttribute("data-dragging")).toBeNull();
    const after = getRailOrder();
    act(() => { window.dispatchEvent(new MouseEvent("pointermove", { bubbles: true, clientY: 10, buttons: 0 })); });
    expect(getRailOrder()).toEqual(after);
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
