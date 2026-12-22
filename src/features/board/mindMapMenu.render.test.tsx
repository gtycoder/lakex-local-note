// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * 画板思维导图子面板（261222 重做）：菜单接线 + 菜单点击把选区清掉之后的捕获选区。
 *
 * 真实 Electron 可见窗口已实测：结构 / 分支 / 形状 / 标记 / 多选概要 / 多概要 /
 * reload 持久化。这里用 jsdom + 桩 @plait/core|mind 锁住接线与门控。
 */
const mocks = vi.hoisted(() => {
  const state = { selected: [] as any[] };
  const mindFilter = (element: any) => element?.type === "mind" || element?.type === "mind_child";
  return {
    state,
    duplicateElements: vi.fn(),
    setLayout: vi.fn(),
    setShape: vi.fn(),
    setBranchShape: vi.fn(),
    insertAbstract: vi.fn(),
    canSetAbstract: vi.fn(),
    getShapeByElement: vi.fn(),
    getCorrectLayoutByElement: vi.fn(),
    getAvailableSubLayoutsByElement: vi.fn(),
    getSelectedMindElements: vi.fn((_board: any, list?: any[]) =>
      (list ?? state.selected).filter(mindFilter)),
    setNode: vi.fn(),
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

const { default: LakexBoardContextMenu } = await vi.importActual<
  typeof import("../../../vendor/lakex-doc-react/src/cards/DrawingBoard/LakexBoardContextMenu")
 >("../../../vendor/lakex-doc-react/src/cards/DrawingBoard/LakexBoardContextMenu");

let root: Root;
const noop = () => {};
const rootNode = () => ({
  id: "root-1",
  type: "mind",
  layout: "right",
  shape: "round-rectangle",
  branchShape: "bight",
  data: { topic: { children: [{ text: "中心主题" }] } },
  children: [],
});
const child = (id: string, text = id) => ({
  id,
  type: "mind_child",
  data: { topic: { children: [{ text }] } },
  children: [],
});

function mount(selection: any[]) {
  mocks.state.selected = selection;
  const board = { children: [rootNode()] };
  root = createRoot(document.body.appendChild(document.createElement("div")));
  act(() => {
    root.render(
      createElement(LakexBoardContextMenu, {
        board: board as never,
        locale: "zh-CN" as const,
        dark: false,
        hasContextSelection: false,
        position: { x: 120, y: 120 },
        onClose: noop,
        onAddText: noop,
        onAddShape: noop,
        onAddLine: noop,
        onFitToCanvas: noop,
        onActualSize: noop,
        onAddToMaterialLibrary: () => true,
      }),
    );
  });
}

const menu = () => document.querySelector<HTMLElement>(".lakex-board-context-menu");
const entry = () => document.querySelector<HTMLButtonElement>("[data-mind-entry]");

/** 模拟真实顺序：菜单项 pointerup 先把选区清掉，click 再进子面板。 */
function clickEntryAndLoseSelection() {
  const el = entry()!;
  mocks.state.selected = [];
  act(() => el.click());
}

function clickNav(nav: string) {
  act(() => document.querySelector<HTMLButtonElement>(`[data-mind-nav="${nav}"]`)!.click());
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  document.body.replaceChildren();
  for (const fn of [
    mocks.duplicateElements, mocks.setLayout, mocks.setShape, mocks.setBranchShape, mocks.insertAbstract,
    mocks.canSetAbstract, mocks.getShapeByElement, mocks.getCorrectLayoutByElement,
    mocks.getAvailableSubLayoutsByElement, mocks.getSelectedMindElements, mocks.setNode,
    mocks.clearSelectedElement, mocks.addSelectedElement,
  ]) fn.mockReset();
  mocks.getSelectedMindElements.mockImplementation((_board: any, list?: any[]) =>
    (list ?? mocks.state.selected).filter((e: any) => e?.type === "mind" || e?.type === "mind_child"));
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

describe("画板思维导图菜单", () => {
  it("只有「选区全部是导图节点」才显示思维导图入口，且入口唯一（不是两份）", () => {
    mount([{ id: "rect", type: "geometry" }]);
    expect(entry()).toBeNull();
    act(() => root.unmount());
    document.body.replaceChildren();
    mount([rootNode(), { id: "rect", type: "geometry" }]);
    expect(entry()).toBeNull();
    act(() => root.unmount());
    document.body.replaceChildren();
    mount([rootNode()]);
    expect(document.querySelectorAll("[data-mind-entry]")).toHaveLength(1);
    expect(document.body.textContent?.split("思维导图").length).toBeGreaterThan(1);
  });

  it("点击入口进入唯一子面板；选区被 pointerup 清掉后靠捕获选区仍能继续", () => {
    mount([rootNode()]);
    clickEntryAndLoseSelection();
    expect(document.querySelectorAll(".lakex-board-context-menu")).toHaveLength(1);
    expect(document.querySelectorAll("[data-mind-nav]").length).toBeGreaterThan(0);
    expect(document.querySelectorAll("[data-mind-entry]")).toHaveLength(0);
    expect(document.querySelectorAll("[data-mind-nav=\"layout\"]")).toHaveLength(1);
    expect(document.querySelectorAll("[data-mind-nav=\"branch\"]")).toHaveLength(1);
    expect(document.querySelectorAll("[data-mind-nav=\"shape\"]")).toHaveLength(1);
    expect(document.querySelectorAll("[data-mind-nav=\"markers\"]")).toHaveLength(1);
  });

  it("结构：根节点 9 种全量，点选走 MindTransforms.setLayout；子节点只给可用的 3 种", () => {
    mount([rootNode()]);
    clickEntryAndLoseSelection();
    clickNav("layout");
    expect(document.querySelectorAll("[data-mind-layout]")).toHaveLength(9);
    expect(document.querySelector('[data-mind-layout="right"]')?.getAttribute("aria-checked")).toBe("true");
    act(() => document.querySelector<HTMLButtonElement>('[data-mind-layout="standard"]')!.click());
    expect(mocks.setLayout).toHaveBeenCalledWith(expect.anything(), "standard");
  });

  it("结构：子节点的选项由 plait 的可用子结构过滤", () => {
    const onlyRight = child("c1");
    mocks.getAvailableSubLayoutsByElement.mockReturnValue(["right", "right-top-indented", "right-bottom-indented"]);
    mount([onlyRight]);
    clickEntryAndLoseSelection();
    clickNav("layout");
    expect([...document.querySelectorAll("[data-mind-layout]")].map((b) => b.getAttribute("data-mind-layout"))).toEqual([
      "right",
      "right-top-indented",
      "right-bottom-indented",
    ]);
  });

  it("分支：两态高亮，点选走 MindTransforms.setBranchShape（写在父/当前节点）", () => {
    mount([rootNode()]);
    clickEntryAndLoseSelection();
    clickNav("branch");
    expect(document.querySelector('[data-mind-branch="bight"]')?.getAttribute("aria-checked")).toBe("true");
    act(() => document.querySelector<HTMLButtonElement>('[data-mind-branch="polyline"]')!.click());
    expect(mocks.setBranchShape).toHaveBeenCalledWith(expect.anything(), "polyline");
  });

  it("形状：圆角矩形 / 下划线两态，点选走 MindTransforms.setShape", () => {
    mount([rootNode()]);
    clickEntryAndLoseSelection();
    clickNav("shape");
    expect(document.querySelectorAll("[data-mind-shape]")).toHaveLength(2);
    act(() => document.querySelector<HTMLButtonElement>('[data-mind-shape="underline"]')!.click());
    expect(mocks.setShape).toHaveBeenCalledWith(expect.anything(), "underline");
  });

  it("标记：三类 × 七档 21 个按钮；点优先级 3 → Transforms.setNode 写 data.mindMarkers", () => {
    mount([rootNode()]);
    clickEntryAndLoseSelection();
    clickNav("markers");
    expect(document.querySelectorAll("[data-mind-marker-kind]")).toHaveLength(21);
    expect(document.querySelectorAll('[data-mind-marker-kind="priority"]')).toHaveLength(7);
    expect(document.querySelectorAll('[data-mind-marker-kind="progress"]')).toHaveLength(7);
    expect(document.querySelectorAll('[data-mind-marker-kind="flag"]')).toHaveLength(7);
    act(() => document.querySelector<HTMLButtonElement>('[data-mind-marker-kind="priority"][data-mind-marker-value="3"]')!.click());
    expect(mocks.setNode).toHaveBeenCalled();
    const call = mocks.setNode.mock.calls.at(-1);
    expect(call?.[1]?.data?.mindMarkers).toEqual({ priority: 3 });
  });

  it("概要：多选节点可点（canSetAbstract 全真），点击把捕获的选区交给 insertAbstract", () => {
    const a = child("a", "子节点A");
    const b = child("b", "子节点B");
    mount([a, b]);
    clickEntryAndLoseSelection();
    const abstractButton = document.querySelector<HTMLButtonElement>("[data-mind-action=\"add-abstract\"]")!;
    expect(abstractButton.disabled).toBe(false);
    act(() => abstractButton.click());
    expect(mocks.insertAbstract).toHaveBeenCalledWith(expect.anything(), [a, b]);
  });

  it("概要：根节点 / 已有概要的节点被禁用（canSetAbstract 为假）", () => {
    mocks.canSetAbstract.mockReturnValue(false);
    mount([rootNode()]);
    clickEntryAndLoseSelection();
    expect(document.querySelector<HTMLButtonElement>("[data-mind-action=\"add-abstract\"]")!.disabled).toBe(true);
  });
});

