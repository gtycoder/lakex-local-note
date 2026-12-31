// @vitest-environment jsdom
/** K2 入口：标签右键菜单与标签切换器里的「重新打开关闭的页签」（仅当有刚关闭的页签时出现）。 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TabStrip, type TabStripProps } from "./TabStrip";
import type { TabInfo } from "./MultiTabEditor";

const noop = () => undefined;
const TABS: TabInfo[] = [
  { noteId: "n1", title: "第一篇", content: "" },
  { noteId: "n2", title: "第二篇", content: "" },
];

function props(overrides: Partial<TabStripProps> = {}): TabStripProps {
  return {
    tabs: TABS,
    activeNoteId: "n1",
    pinned: new Set<string>(),
    splitPair: null,
    splitFirstNote: null,
    splitActive: false,
    splitLeftTab: null,
    splitRightTab: null,
    onTabChange: noop,
    onTabClose: noop,
    onTogglePin: noop,
    ...overrides,
  };
}

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  if (typeof Element.prototype.scrollIntoView !== "function") Element.prototype.scrollIntoView = vi.fn();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const render = (p: TabStripProps) => act(() => { root.render(<TabStrip {...p} />); });
const buttonByText = (scope: ParentNode, text: string): HTMLButtonElement | undefined =>
  [...scope.querySelectorAll<HTMLButtonElement>("button")].find((button) => (button.textContent ?? "").includes(text));

describe("K2 重新打开关闭的页签入口", () => {
  it("标签右键菜单有入口；点击回调后关闭菜单", () => {
    const onReopen = vi.fn();
    render(props({ closedTabCount: 2, onReopenClosedTab: onReopen }));
    const tab = document.querySelector<HTMLElement>('[data-note-id="n2"]')!;
    act(() => { tab.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 120, clientY: 80 })); });
    const menu = [...document.querySelectorAll<HTMLElement>(".context-menu")].find((el) => el.textContent?.includes("关闭其他"))!;
    const reopen = buttonByText(menu, "重新打开关闭的页签");
    expect(reopen).toBeTruthy();
    expect(reopen!.textContent).toContain("⇧⌘T");
    act(() => { reopen!.click(); });
    expect(onReopen).toHaveBeenCalledTimes(1);
  });

  it("标签切换器底部有入口；点击回调", () => {
    const onReopen = vi.fn();
    render(props({ closedTabCount: 1, onReopenClosedTab: onReopen }));
    const trigger = document.querySelector<HTMLButtonElement>('button[aria-label^="切换标签"]')!;
    act(() => { trigger.click(); });
    const menu = document.querySelector<HTMLElement>(".tab-switcher-menu")!;
    expect(menu).not.toBeNull();
    const reopen = buttonByText(menu, "重新打开关闭的页签");
    expect(reopen).toBeTruthy();
    act(() => { reopen!.click(); });
    expect(onReopen).toHaveBeenCalledTimes(1);
  });

  it("没有刚关闭的页签（或未接入）时不出现入口", () => {
    render(props({ closedTabCount: 0, onReopenClosedTab: vi.fn() }));
    const tab = document.querySelector<HTMLElement>('[data-note-id="n2"]')!;
    act(() => { tab.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 120, clientY: 80 })); });
    const contextMenu = [...document.querySelectorAll<HTMLElement>(".context-menu")].find((el) => el.textContent?.includes("关闭其他"))!;
    expect(contextMenu.textContent).not.toContain("重新打开关闭的页签");
    act(() => { document.body.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true })); });
    const trigger = document.querySelector<HTMLButtonElement>('button[aria-label^="切换标签"]')!;
    act(() => { trigger.click(); });
    expect(document.querySelector(".tab-switcher-menu")?.textContent ?? "").not.toContain("重新打开关闭的页签");
  });
});
