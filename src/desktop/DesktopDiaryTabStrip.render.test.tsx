// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DesktopDiaryTabStrip, type DesktopDiaryTabStripProps } from "./DesktopDiaryTabStrip";
import type { OpenTab } from "./desktopTypes";

const tabs: OpenTab[] = [
  { noteId: "d1", space: "diary", title: "2026-12-24", content: "", dirty: false, lastAccessedAt: 3 },
  { noteId: "d2", space: "diary", title: "2026-12-23", content: "", dirty: false, lastAccessedAt: 2 },
  { noteId: "d3", space: "diary", title: "2026-12-22", content: "", dirty: false, lastAccessedAt: 1 },
];
let host: HTMLDivElement;
let root: Root;
let props: DesktopDiaryTabStripProps;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver = class {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  };
  props = {
    tabs,
    activeNoteId: "d2",
    pinnedNoteIds: new Set(["d1"]),
    leading: createElement("span", { "data-test": "leading" }, "工作区"),
    trailing: createElement("span", { "data-test": "trailing" }, "搜索"),
    onOpenTab: vi.fn(),
    onCloseTab: vi.fn(),
    onTogglePin: vi.fn(),
  };
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  document.body.innerHTML = "";
});
const render = (overrides: Partial<DesktopDiaryTabStripProps> = {}) => {
  act(() => root.render(createElement(DesktopDiaryTabStrip, { ...props, ...overrides })));
};
const buttonByText = (scope: ParentNode, text: string): HTMLButtonElement => {
  const found = [...scope.querySelectorAll<HTMLButtonElement>("button")].find((btn) => (btn.textContent ?? "").trim() === text);
  if (!found) throw new Error("找不到按钮：" + text);
  return found;
};

describe("DesktopDiaryTabStrip（日记空间顶栏）", () => {
  it("槽位 + 独立日记标签条：顺序/选中/钉住无关闭钮，点标签与关闭钮走回调", () => {
    render();
    expect(host.querySelector('header[aria-label="顶栏"]')).not.toBeNull();
    expect(host.querySelector('[data-test="leading"]')?.textContent).toBe("工作区");
    expect(host.querySelector('[data-test="trailing"]')?.textContent).toBe("搜索");
    const tablist = host.querySelector('[role="tablist"][aria-label="打开的日记"]')!;
    const tabButtons = [...tablist.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
    expect(tabButtons.map((tab) => tab.getAttribute("title"))).toEqual(["2026-12-24", "2026-12-23", "2026-12-22"]);
    expect(tabButtons[1].getAttribute("aria-selected")).toBe("true");
    expect(tabButtons[1].className).toContain("active");
    // 钉住的 d1 不渲染关闭按钮；未钉住的 d2 有
    expect(tabButtons[0].querySelector(".tab-close")).toBeNull();
    expect(tabButtons[1].querySelector(".tab-close")).not.toBeNull();
    act(() => tabButtons[0].click());
    expect(props.onOpenTab).toHaveBeenCalledWith("d1");
    act(() => (tabButtons[1].querySelector(".tab-close") as HTMLElement).click());
    expect(props.onCloseTab).toHaveBeenCalledWith("d2");
  });

  it("切换器菜单：可选择标签或关闭标签", () => {
    render();
    const switcher = host.querySelector<HTMLButtonElement>('button[aria-label="切换日记标签，共 3 个"]')!;
    expect(switcher.getAttribute("aria-haspopup")).toBe("menu");
    act(() => switcher.click());
    const menu = document.querySelector<HTMLElement>(".tab-switcher-menu")!;
    expect(menu).not.toBeNull();
    expect(menu.textContent).toContain("打开的标签");
    act(() => (menu.querySelector(".tab-switcher-select") as HTMLButtonElement).click());
    expect(props.onOpenTab).toHaveBeenCalledWith("d1");
    act(() => switcher.click());
    const menuAgain = document.querySelector<HTMLElement>(".tab-switcher-menu")!;
    act(() => (menuAgain.querySelector(".tab-switcher-close") as HTMLButtonElement).click());
    expect(props.onCloseTab).toHaveBeenCalledWith("d1");
  });

  it("右键菜单：复用 TabContextMenu；钉住/批量关闭跳过已钉住项", () => {
    render();
    const tablist = host.querySelector('[role="tablist"]')!;
    const target = tablist.querySelectorAll<HTMLButtonElement>('[role="tab"]')[2];
    act(() => {
      target.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 40, clientY: 60 }));
    });
    const menu = document.querySelector<HTMLElement>(".context-menu")!;
    expect(menu).not.toBeNull();
    act(() => buttonByText(menu, "钉住").click());
    expect(props.onTogglePin).toHaveBeenCalledWith("d3");
    act(() => {
      target.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 40, clientY: 60 }));
    });
    const menuAgain = document.querySelector<HTMLElement>(".context-menu")!;
    act(() => buttonByText(menuAgain, "关闭其他").click());
    // 当前是 d3；钉住的 d1 不参与批量关闭，只关闭 d2
    expect(props.onCloseTab).toHaveBeenCalledTimes(1);
    expect(props.onCloseTab).toHaveBeenCalledWith("d2");
  });
});
