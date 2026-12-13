// @vitest-environment jsdom
/**
 * 261213 活动轨（A 方案 + 自定义顺序）行为护栏：
 *  ① 默认顺序 = 五个一级空间 + 回收站 + 资源 + 偏好设置；顺序来自设备本地 store（可自定义）；
 *  ② 选中态 = 当前空间（aria-current=page + kit is-selected），点击切空间；设置钮单独回调；
 *  ③ 设置里关闭的可关闭空间不出现在轨上；
 *  ④ 拖动 / ⌥↑⌥↓ 可换位并落盘；拖动后那次 click 被吞掉（不会误切空间）；拖动开始通知宿主取消召唤；
 *  ⑤ 文档空间才接召唤目录的指针 handlers（其它空间轨只切空间）。
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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
const onOpenSettings = vi.fn();
const onReorderStart = vi.fn();
const hoverEnter = vi.fn();
const hoverLeave = vi.fn();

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

/** 给 jsdom 按钮造稳定几何（拖动的插入位判断读 getBoundingClientRect 的中点）。 */
function mockRects() {
  buttons().forEach((b, index) => {
    b.getBoundingClientRect = () => ({
      top: index * 40, bottom: index * 40 + 27, height: 27, y: index * 40,
      left: 0, right: 38, width: 38, x: 0, toJSON: () => ({}),
    }) as DOMRect;
  });
}

describe("桌面活动轨（一级空间固定展示 + 自定义顺序）", () => {
  it("默认顺序：五个一级空间 → 回收站 → 资源 → 偏好设置", () => {
    render();
    expect(labels()).toEqual(["知识库", "小记", "标签", "AI 写作", "日记", "回收站", "资源", "偏好设置"]);
  });

  it("顺序来自设备本地 store：自定义顺序照原样渲染", () => {
    window.localStorage.setItem(RAIL_ORDER_STORAGE_KEY, JSON.stringify(["settings", "trash", "library"]));
    resetRailOrderStoreForTest();
    render();
    expect(labels().slice(0, 3)).toEqual(["偏好设置", "回收站", "知识库"]);
  });

  it("选中态 = 当前空间（aria-current + is-selected）；点击切空间 / 设置单独回调", () => {
    render({ desktopWorkspace: "tags" });
    const active = button("标签");
    expect(active.getAttribute("aria-current")).toBe("page");
    expect(active.classList.contains("is-selected")).toBe(true);
    expect(button("知识库").getAttribute("aria-current")).toBeNull();
    act(() => { button("小记").click(); });
    expect(onSwitchWorkspace).toHaveBeenCalledWith("quick-notes");
    act(() => { button("回收站").click(); });
    expect(onSwitchWorkspace).toHaveBeenCalledWith("trash");
    act(() => { button("偏好设置").click(); });
    expect(onOpenSettings).toHaveBeenCalledTimes(1);
  });

  it("设置里关闭的可关闭空间不出现在轨上（AI 写作 / 日记各自可关）", () => {
    hiddenState.ids = ["ai-writing"];
    render();
    expect(labels()).not.toContain("AI 写作");
    expect(labels()).toContain("日记");
    hiddenState.ids = ["ai-writing", "diary"];
    render();
    expect(labels()).not.toContain("日记");
  });

  it("⌥↑/⌥↓ 换位并落盘（设备本地 order）", () => {
    render();
    act(() => { button("知识库").dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", altKey: true, bubbles: true })); });
    expect(getRailOrder().slice(0, 3)).toEqual(["quick-notes", "library", "tags"]);
    expect(JSON.parse(window.localStorage.getItem(RAIL_ORDER_STORAGE_KEY) ?? "[]").slice(0, 3)).toEqual(["quick-notes", "library", "tags"]);
  });

  it("拖动换位：越过目标中点即插入，拖动开始回调 + 松手后那次 click 被吞", async () => {
    render({ onReorderStart });
    mockRects();
    act(() => {
      button("知识库").dispatchEvent(new MouseEvent("pointerdown", { bubbles: true, button: 0, clientY: 10 }));
    });
    act(() => {
      window.dispatchEvent(new MouseEvent("pointermove", { bubbles: true, clientY: 60 }));
    });
    expect(onReorderStart).toHaveBeenCalledTimes(1);
    expect(getRailOrder().slice(0, 3)).toEqual(["quick-notes", "library", "tags"]);
    act(() => {
      window.dispatchEvent(new MouseEvent("pointerup", { bubbles: true }));
    });
    // 松手同任务里的合成 click 不能切空间。
    act(() => { button("小记").dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    expect(onSwitchWorkspace).not.toHaveBeenCalled();
    // 下一个宏任务后恢复点击语义。
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    act(() => { button("小记").dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    expect(onSwitchWorkspace).toHaveBeenCalledWith("quick-notes");
  });

  it("只有传入 hover handlers 时才接指针（文档空间）；事件透传给宿主", () => {
    const hover = { onPointerEnter: hoverEnter, onPointerLeave: hoverLeave, onPointerCancel: vi.fn() };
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
