// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * 261222 B：思维导图悬浮条挂到 Drawnix .popup-toolbar；右上角 zoom 左侧 2 个按钮。
 */
const mocks = vi.hoisted(() => {
  const state = { selected: [] as any[] };
  const isMind = (e: any) => e?.type === "mind" || e?.type === "mind_child";
  return {
    state,
    isMind,
    setLayout: vi.fn(), setShape: vi.fn(), setBranchShape: vi.fn(), insertAbstract: vi.fn(),
    setNode: vi.fn(), updateZoom: vi.fn(), fitViewport: vi.fn(),
    getSelectedMindElements: vi.fn((_b: any, list?: any[]) => (list ?? state.selected).filter(isMind)),
    canSetAbstract: vi.fn(() => true),
    getShapeByElement: vi.fn((_b: any, e: any) => e?.shape ?? "round-rectangle"),
    getCorrectLayoutByElement: vi.fn((_b: any, e: any) => e?.layout ?? "standard"),
    getAvailableSubLayoutsByElement: vi.fn(() => undefined),
    addSelectedElement: vi.fn(), clearSelectedElement: vi.fn(),
  };
});

vi.mock("@plait/core", () => ({
  getSelectedElements: () => mocks.state.selected,
  duplicateElements: vi.fn(),
  PlaitBoard: { findPath: (_b: any, e: any) => [0, mocks.state.selected.indexOf(e)] },
  PlaitHistoryBoard: { withNewBatch: (_b: any, fn: () => void) => fn() },
  Transforms: { setNode: mocks.setNode },
  BoardTransforms: { updateZoom: mocks.updateZoom, fitViewport: mocks.fitViewport },
  addSelectedElement: mocks.addSelectedElement,
  clearSelectedElement: mocks.clearSelectedElement,
}));
vi.mock("@plait/mind", () => ({
  MindQueries: {
    getCorrectLayoutByElement: mocks.getCorrectLayoutByElement,
    getAvailableSubLayoutsByElement: mocks.getAvailableSubLayoutsByElement,
  },
  MindTransforms: {
    setLayout: mocks.setLayout, setShape: mocks.setShape, setBranchShape: mocks.setBranchShape,
    insertAbstract: mocks.insertAbstract,
  },
  PlaitMind: { isMind: (e: any) => e?.type === "mind" },
  canSetAbstract: mocks.canSetAbstract,
  getSelectedMindElements: mocks.getSelectedMindElements,
  getShapeByElement: mocks.getShapeByElement,
}));

const { default: LakexMindMapFloatingToolbar } = await vi.importActual<
  typeof import("../../../vendor/lakex-doc-react/src/cards/DrawingBoard/LakexMindMapFloatingToolbar")
>("../../../vendor/lakex-doc-react/src/cards/DrawingBoard/LakexMindMapFloatingToolbar");
const { default: LakexBoardZoomActions } = await vi.importActual<
  typeof import("../../../vendor/lakex-doc-react/src/cards/DrawingBoard/LakexBoardZoomActions")
>("../../../vendor/lakex-doc-react/src/cards/DrawingBoard/LakexBoardZoomActions");

let root: Root;
const rootNode = (): any => ({ id: "root-1", type: "mind", data: { topic: { children: [{ text: "中心主题" }] } }, children: [] });
const board = { children: [rootNode()] } as any;

function makeHost() {
  const container = document.createElement("div");
  container.innerHTML = '<div class="zoom-toolbar"><div class="stack stack_horizontal"></div></div>' +
    '<div class="popup-toolbar"><div class="stack stack_horizontal"></div></div>';
  document.body.appendChild(container);
  const mount = document.createElement("div");
  document.body.appendChild(mount);
  return { container, mount, ref: { current: container } as any };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  document.body.replaceChildren();
  mocks.state.selected = [rootNode()];
  for (const fn of [mocks.setLayout, mocks.setShape, mocks.setBranchShape, mocks.insertAbstract,
    mocks.setNode, mocks.updateZoom, mocks.fitViewport, mocks.getSelectedMindElements,
    mocks.canSetAbstract, mocks.getShapeByElement, mocks.getCorrectLayoutByElement,
    mocks.getAvailableSubLayoutsByElement, mocks.addSelectedElement, mocks.clearSelectedElement]) fn.mockReset();
  mocks.canSetAbstract.mockReturnValue(true);
  mocks.getSelectedMindElements.mockImplementation((_b: any, list?: any[]) => (list ?? mocks.state.selected).filter(mocks.isMind));
  mocks.getShapeByElement.mockImplementation((_b: any, e: any) => e?.shape ?? "round-rectangle");
  mocks.getCorrectLayoutByElement.mockImplementation((_b: any, e: any) => e?.layout ?? "standard");
  mocks.getAvailableSubLayoutsByElement.mockReturnValue(undefined);
});
afterEach(() => {
  act(() => root?.unmount());
  vi.useRealTimers();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe("右上角 zoom 左侧按钮", () => {
  it("注入 .zoom-toolbar .stack_horizontal 两颗按钮：实际尺寸→updateZoom(1)；自适应→fitViewport", () => {
    const { container, mount, ref } = makeHost();
    root = createRoot(mount);
    act(() => root.render(createElement(LakexBoardZoomActions, { board, isZh: true, rootRef: ref })));
    const stack = container.querySelector(".zoom-toolbar .stack_horizontal")!;
    expect(stack.querySelectorAll("[data-lakex-zoom-action]")).toHaveLength(2);
    act(() => stack.querySelector<HTMLButtonElement>('[data-lakex-zoom-action="actual"]')!.click());
    expect(mocks.updateZoom).toHaveBeenCalledWith(board, 1);
    act(() => stack.querySelector<HTMLButtonElement>('[data-lakex-zoom-action="fit"]')!.click());
    expect(mocks.fitViewport).toHaveBeenCalledWith(board);
  });
});

describe("思维导图悬浮条", () => {
  it("选区是导图节点时挂到 .popup-toolbar .stack_horizontal，5 个按钮各一份", () => {
    const { container, mount, ref } = makeHost();
    root = createRoot(mount);
    act(() => root.render(createElement(LakexMindMapFloatingToolbar, { board, isZh: true, dark: false, rootRef: ref })));
    const host = container.querySelector(".popup-toolbar .stack_horizontal")!;
    expect(host.querySelectorAll("[data-lakex-mind-toolbar]")).toHaveLength(1);
    for (const action of ["layout", "branch", "shape", "markers", "abstract"]) {
      expect(host.querySelectorAll(`[data-mind-toolbar-action="${action}"]`)).toHaveLength(1);
    }
  });

  it("点结构悬浮按钮 → 直接打开布局面板（9 项）→ 点 standard → setLayout 调用", () => {
    const { container, mount, ref } = makeHost();
    root = createRoot(mount);
    act(() => root.render(createElement(LakexMindMapFloatingToolbar, { board, isZh: true, dark: false, rootRef: ref })));
    act(() => container.querySelector<HTMLButtonElement>('[data-mind-toolbar-action="layout"]')!.click());
    const panel = document.querySelector(".lakex-mind-toolbar-panel")!;
    expect(panel.querySelectorAll("[data-mind-layout]")).toHaveLength(9);
    act(() => panel.querySelector<HTMLButtonElement>('[data-mind-layout="standard"]')!.click());
    expect(mocks.setLayout).toHaveBeenCalledWith(expect.anything(), "standard");
    expect(document.querySelector(".lakex-mind-toolbar-panel")).toBeNull();
  });

  it("canSetAbstract=false 时悬浮条的添加概要按钮禁用", () => {
    mocks.canSetAbstract.mockReturnValue(false);
    const { container, mount, ref } = makeHost();
    root = createRoot(mount);
    act(() => root.render(createElement(LakexMindMapFloatingToolbar, { board, isZh: true, dark: false, rootRef: ref })));
    expect(container.querySelector<HTMLButtonElement>('[data-mind-toolbar-action="abstract"]')!.disabled).toBe(true);
  });
});