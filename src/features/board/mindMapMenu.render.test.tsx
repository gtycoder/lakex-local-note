// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * 画板思维导图菜单（261222 B 布局改版）：LakexMindMapMenu 的选项/门控 + 右键菜单的删除。
 * 悬浮条自身的挂载另见 mindMapFloatingToolbar.render.test.tsx。
 */
const mocks = vi.hoisted(() => {
  const state = { selected: [] as any[] };
  const isMind = (element: any) => element?.type === "mind" || element?.type === "mind_child";
  return {
    state,
    isMind,
    duplicateElements: vi.fn(),
    setLayout: vi.fn(),
    setShape: vi.fn(),
    setBranchShape: vi.fn(),
    insertAbstract: vi.fn(),
    canSetAbstract: vi.fn(),
    getShapeByElement: vi.fn(),
    getCorrectLayoutByElement: vi.fn(),
    getAvailableSubLayoutsByElement: vi.fn(),
    getSelectedMindElements: vi.fn((_board: any, list?: any[]) => (list ?? state.selected).filter(isMind)),
    setNode: vi.fn(),
    deleteFragment: vi.fn(),
    clearSelectedElement: vi.fn(),
    addSelectedElement: vi.fn(),
  };
});

vi.mock("@plait/core", () => ({
  getSelectedElements: () => mocks.state.selected,
  duplicateElements: mocks.duplicateElements,
  PlaitBoard: { findPath: (_board: any, element: any) => [0, mocks.state.selected.indexOf(element)] },
  PlaitHistoryBoard: { withNewBatch: (_board: any, fn: () => void) => fn() },
  Transforms: { setNode: mocks.setNode },
  addSelectedElement: mocks.addSelectedElement,
  clearSelectedElement: mocks.clearSelectedElement,
  deleteFragment: mocks.deleteFragment,
}));

vi.mock("@plait/mind", () => ({
  MindQueries: {
    getCorrectLayoutByElement: mocks.getCorrectLayoutByElement,
    getAvailableSubLayoutsByElement: mocks.getAvailableSubLayoutsByElement,
  },
  MindTransforms: {
    setLayout: mocks.setLayout,
    setShape: mocks.setShape,
    setBranchShape: mocks.setBranchShape,
    insertAbstract: mocks.insertAbstract,
  },
  PlaitMind: { isMind: (element: any) => element?.type === "mind" },
  canSetAbstract: mocks.canSetAbstract,
  getSelectedMindElements: mocks.getSelectedMindElements,
  getShapeByElement: mocks.getShapeByElement,
}));

const { default: LakexMindMapMenu } = await vi.importActual<
  typeof import("../../../vendor/lakex-doc-react/src/cards/DrawingBoard/LakexMindMapMenu")
>("../../../vendor/lakex-doc-react/src/cards/DrawingBoard/LakexMindMapMenu");
const { default: LakexBoardContextMenu } = await vi.importActual<
  typeof import("../../../vendor/lakex-doc-react/src/cards/DrawingBoard/LakexBoardContextMenu")
>("../../../vendor/lakex-doc-react/src/cards/DrawingBoard/LakexBoardContextMenu");

let root: Root;
const noop = () => {};
const rootNode = (): any => ({
  id: "root-1",
  type: "mind",
  layout: "right",
  shape: "round-rectangle",
  branchShape: "bight",
  data: { topic: { children: [{ text: "中心主题" }] } },
  children: [],
});
const child = (id: string): any => ({
  id,
  type: "mind_child",
  data: { topic: { children: [{ text: id }] } },
  children: [],
});

function mountMenu(elements: any[], initialView?: any) {
  mocks.state.selected = elements;
  root = createRoot(document.body.appendChild(document.createElement("div")));
  act(() => {
    root.render(
      createElement(LakexMindMapMenu, {
        board: { children: elements } as never,
        elements,
        isZh: true,
        initialView,
        onClose: noop,
      }),
    );
  });
}

function mountContext(selection: any[]) {
  mocks.state.selected = selection;
  const board: any = { children: selection, deleteFragment: mocks.deleteFragment };
  root = createRoot(document.body.appendChild(document.createElement("div")));
  act(() => {
    root.render(
      createElement(LakexBoardContextMenu, {
        board,
        locale: "zh-CN" as const,
        dark: false,
        hasContextSelection: false,
        position: { x: 120, y: 120 },
        onClose: noop,
        onAddText: noop,
        onAddShape: noop,
        onAddLine: noop,
        onAddToMaterialLibrary: () => true,
      }),
    );
  });
}

const menu = () => document.querySelector<HTMLElement>(".lakex-board-context-menu");

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  document.body.replaceChildren();
  for (const fn of [
    mocks.duplicateElements, mocks.setLayout, mocks.setShape, mocks.setBranchShape, mocks.insertAbstract,
    mocks.canSetAbstract, mocks.getShapeByElement, mocks.getCorrectLayoutByElement,
    mocks.getAvailableSubLayoutsByElement, mocks.getSelectedMindElements, mocks.setNode,
    mocks.deleteFragment, mocks.clearSelectedElement, mocks.addSelectedElement,
  ]) fn.mockReset();
  mocks.getSelectedMindElements.mockImplementation((_board: any, list?: any[]) =>
    (list ?? mocks.state.selected).filter(mocks.isMind));
  mocks.getCorrectLayoutByElement.mockImplementation((_board: any, element: any) => element.layout ?? "standard");
  mocks.getShapeByElement.mockImplementation((_board: any, element: any) => element.shape ?? "round-rectangle");
  mocks.getAvailableSubLayoutsByElement.mockReturnValue(undefined);
  mocks.canSetAbstract.mockReturnValue(true);
});
afterEach(() => {
  act(() => root?.unmount());
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe("LakexMindMapMenu 面板（改版后）", () => {
  it("默认 root 列表：结构/分支/形状/标记/添加概要各一份", () => {
    mountMenu([rootNode()]);
    expect(document.querySelectorAll('[data-mind-nav="layout"]')).toHaveLength(1);
    expect(document.querySelectorAll('[data-mind-nav="branch"]')).toHaveLength(1);
    expect(document.querySelectorAll('[data-mind-nav="shape"]')).toHaveLength(1);
    expect(document.querySelectorAll('[data-mind-nav="markers"]')).toHaveLength(1);
    expect(document.querySelectorAll('[data-mind-action="add-abstract"]')).toHaveLength(1);
  });

  it("结构：根 9 种全量，点选走 MindTransforms.setLayout；子节点按可用子结构过滤", () => {
    mountMenu([rootNode()], "layout");
    expect(document.querySelectorAll("[data-mind-layout]")).toHaveLength(9);
    expect(document.querySelector('[data-mind-layout="right"]')?.getAttribute("aria-checked")).toBe("true");
    act(() => document.querySelector<HTMLButtonElement>('[data-mind-layout="standard"]')!.click());
    expect(mocks.setLayout).toHaveBeenCalledWith(expect.anything(), "standard");
    act(() => root.unmount());
    document.body.replaceChildren();
    const c = child("c1");
    mocks.getAvailableSubLayoutsByElement.mockReturnValue(["right", "right-top-indented", "right-bottom-indented"]);
    mountMenu([c], "layout");
    expect([...document.querySelectorAll("[data-mind-layout]")].map((b) => b.getAttribute("data-mind-layout"))).toEqual([
      "right", "right-top-indented", "right-bottom-indented",
    ]);
  });

  it("分支 / 形状选项与高亮、setBranchShape / setShape 调用", () => {
    mountMenu([rootNode()], "branch");
    expect(document.querySelectorAll("[data-mind-branch]")).toHaveLength(2);
    expect(document.querySelector('[data-mind-branch="bight"]')?.getAttribute("aria-checked")).toBe("true");
    act(() => document.querySelector<HTMLButtonElement>('[data-mind-branch="polyline"]')!.click());
    expect(mocks.setBranchShape).toHaveBeenCalledWith(expect.anything(), "polyline");
    act(() => root.unmount());
    document.body.replaceChildren();
    mountMenu([rootNode()], "shape");
    expect(document.querySelectorAll("[data-mind-shape]")).toHaveLength(2);
    act(() => document.querySelector<HTMLButtonElement>('[data-mind-shape="underline"]')!.click());
    expect(mocks.setShape).toHaveBeenCalledWith(expect.anything(), "underline");
  });

  it("标记：21 个按钮；点优先级 3 → setNode 写 data.mindMarkers", () => {
    mountMenu([rootNode()], "markers");
    expect(document.querySelectorAll("[data-mind-marker-kind]")).toHaveLength(21);
    act(() => document.querySelector<HTMLButtonElement>('[data-mind-marker-kind="priority"][data-mind-marker-value="3"]')!.click());
    const call = mocks.setNode.mock.calls.at(-1);
    expect(call?.[1]?.data?.mindMarkers).toEqual({ priority: 3 });
  });

  it("概要：多选可点 → insertAbstract 收到捕获的选区；canSetAbstract=false 时禁用", () => {
    const a = child("a"), b = child("b");
    mountMenu([a, b], "root");
    const btn = document.querySelector<HTMLButtonElement>('[data-mind-action="add-abstract"]')!;
    expect(btn.disabled).toBe(false);
    act(() => btn.click());
    expect(mocks.insertAbstract).toHaveBeenCalledWith(expect.anything(), [a, b]);
    act(() => root.unmount());
    document.body.replaceChildren();
    mocks.canSetAbstract.mockReturnValue(false);
    mountMenu([rootNode()], "root");
    expect(document.querySelector<HTMLButtonElement>('[data-mind-action="add-abstract"]')!.disabled).toBe(true);
  });
});

describe("右键菜单改版", () => {
  it("导图专属入口 / 实际尺寸 / 自适应已移出右键菜单；只剩通用项 + 删除", () => {
    mountContext([rootNode()]);
    expect(menu()?.textContent).toContain("删除");
    expect(menu()?.textContent).not.toContain("实际尺寸");
    expect(menu()?.textContent).not.toContain("自适应");
    expect(document.querySelector("[data-mind-entry]")).toBeNull();
    expect(document.querySelector("[data-mind-nav]")).toBeNull();
  });

  it("删除：选区被 pointerup 清掉后仍用打开菜单时的选区快照 → 经 @plait/core deleteFragment（会展开绑定依赖）", () => {
    const a = child("a"), b = child("b");
    mountContext([a, b]);
    mocks.state.selected = []; // 模拟菜单点击先去选区
    const del = document.querySelector<HTMLButtonElement>("[data-context-action=\"delete\"]")!;
    expect(del.disabled).toBe(false);
    act(() => del.click());
    expect(mocks.clearSelectedElement).toHaveBeenCalledWith(expect.objectContaining({ children: [a, b] }));
    expect(mocks.addSelectedElement).toHaveBeenCalledWith(expect.objectContaining({ children: [a, b] }), [a, b]);
    expect(mocks.deleteFragment).toHaveBeenCalledWith(expect.objectContaining({ children: [a, b] }));
  });

  it("没有选区时删除禁用", () => {
    mountContext([]);
    expect(document.querySelector<HTMLButtonElement>("[data-context-action=\"delete\"]")!.disabled).toBe(true);
  });
});
