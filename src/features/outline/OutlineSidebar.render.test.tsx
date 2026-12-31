// @vitest-environment jsdom
/** K4（261231）大纲工具行收口：只留固定大纲 / 筛选 / 层级菜单；其余动作收进「层级」并保持勾选态与功能。 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  state: { keep: false, calls: [] as string[] },
  controller: {
    subscribe: () => () => {},
    getVersion: () => 0,
    getVisibleItems: () => [],
    getSelectedId: () => null,
    isKeepCurrentExpand: () => mocks.state.keep,
    setKeepCurrentExpand: (value: boolean) => { mocks.state.keep = value; mocks.state.calls.push("keep:" + value); },
    expandAll: () => mocks.state.calls.push("expandAll"),
    collapseAll: () => mocks.state.calls.push("collapseAll"),
    expandToLevel: (n: number) => mocks.state.calls.push("level:" + n),
    setFilterText: () => {},
  },
}));

vi.mock("./registry", () => ({
  getOutlineTab: () => ({ controller: mocks.controller, navigate: () => {}, refresh: () => {} }),
  subscribeOutlineTabs: () => () => {},
  getOutlineTabsVersion: () => 0,
}));
vi.mock("./OutlineList", () => ({ OutlineList: () => null }));
vi.mock("./OutlineMinimap", () => ({ OutlineMinimap: () => null }));

import { OutlineSidebar } from "./OutlineSidebar";

let host: HTMLDivElement;
let root: Root;

const render = (mode: "docked" | "collapsed" = "docked") => {
  act(() => {
    root.render(<OutlineSidebar
      mode={mode}
      activeNoteId="n1"
      width={240}
      minWidth={160}
      maxWidth={400}
      onCollapse={() => {}}
      onPin={() => {}}
      onResizeActiveChange={() => {}}
      onWidthChange={() => {}}
      onWidthCommit={() => {}}
    />);
  });
};

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  mocks.state = { keep: false, calls: [] };
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

const headerButtons = () => [...document.querySelectorAll<HTMLButtonElement>(".outline-sidebar__header .list-heading button")];
const openLevelMenu = () => {
  const trigger = headerButtons().find((button) => button.title === "大纲层级")!;
  act(() => { trigger.click(); });
  return [...document.querySelectorAll<HTMLElement>(".outline-sidebar__level-menu")].at(-1)!;
};
const menuButtons = (menu: HTMLElement) => [...menu.querySelectorAll<HTMLButtonElement>("button")];

describe("K4 大纲工具栏收口", () => {
  it("头部只保留固定大纲 / 筛选 / 层级三个按钮，其余不再常驻", () => {
    render();
    expect(headerButtons().map((button) => button.getAttribute("aria-label") ?? button.title)).toEqual(["取消固定大纲，改为悬停", "筛选大纲", "大纲层级"]);
    const titles = headerButtons().map((button) => button.title);
    for (const old of ["保持当前展开（选中项自动展开祖先）", "展开全部", "折叠全部", "展开到级别"]) {
      expect(titles).not.toContain(old);
    }
  });

  it("层级菜单项顺序：折叠全部 → 展开全部 → 保持当前展开（带勾选态）→ 展开到 N 级", () => {
    render();
    const menu = openLevelMenu();
    expect(menuButtons(menu).map((button) => (button.textContent ?? "").trim())).toEqual([
      "折叠全部", "展开全部", "保持当前展开", "展开到 1 级", "展开到 2 级", "展开到 3 级", "展开到 4 级", "展开到 5 级", "展开到 6 级",
    ]);
    const keep = menuButtons(menu).find((button) => (button.textContent ?? "").trim() === "保持当前展开")!;
    expect(keep.getAttribute("role")).toBe("menuitemradio");
    expect(keep.getAttribute("aria-checked")).toBe("false");
    expect(menu.querySelector(".ln-menu__check")).not.toBeNull();
  });

  it("功能一个不少：折叠全部 / 展开全部 / 保持当前展开 / 展开到 N 级", async () => {
    render();
    const firstMenu = openLevelMenu();
    act(() => { menuButtons(firstMenu).find((b) => (b.textContent ?? "").trim() === "折叠全部")!.click(); });
    expect(mocks.state.calls).toContain("collapseAll");
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 200)); });
    const secondMenu = openLevelMenu();
    act(() => { menuButtons(secondMenu).find((b) => (b.textContent ?? "").trim() === "展开全部")!.click(); });
    expect(mocks.state.calls).toContain("expandAll");
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 200)); });
    const thirdMenu = openLevelMenu();
    act(() => { menuButtons(thirdMenu).find((b) => (b.textContent ?? "").trim() === "展开到 3 级")!.click(); });
    expect(mocks.state.calls).toContain("level:3");
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 200)); });
    const fourthMenu = openLevelMenu();
    act(() => { menuButtons(fourthMenu).find((b) => (b.textContent ?? "").trim() === "保持当前展开")!.click(); });
    expect(mocks.state.calls).toContain("keep:true");
    expect(mocks.state.keep).toBe(true);
  });
});
