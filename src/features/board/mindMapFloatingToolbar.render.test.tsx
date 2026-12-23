// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * 261222 B5：思维导图按钮挂 Drawnix 原 popup-toolbar（改小，保留背景/边框/链接等原功能）。
 */
const mocks = vi.hoisted(() => {
  const state = { selected: [] as any[], textEditing: false, textManages: [] as any[] };
  const isMind = (e: any) => e?.type === "mind" || e?.type === "mind_child";
  return {
    state,
    isMind,
    setFontSize: vi.fn(), setTextColor: vi.fn(), setTextMarks: vi.fn(),
    setLayout: vi.fn(), setShape: vi.fn(), setBranchShape: vi.fn(), insertAbstract: vi.fn(),
    setNode: vi.fn(), updateZoom: vi.fn(), fitViewport: vi.fn(), getTextManages: vi.fn(),
    getSelectedMindElements: vi.fn((_b: any, list?: any[]) => (list ?? state.selected).filter(isMind)),
    canSetAbstract: vi.fn(() => true),
    getShapeByElement: vi.fn((_b: any, e: any) => e?.shape ?? "round-rectangle"),
    getCorrectLayoutByElement: vi.fn((_b: any, e: any) => e?.layout ?? "standard"),
    getAvailableSubLayoutsByElement: vi.fn(() => undefined),
  getFontSizeByMindElement: vi.fn((_b: any, e: any) => (e?.type === "mind" ? 18 : 14)),
    addSelectedElement: vi.fn(), clearSelectedElement: vi.fn(),
  };
});

vi.mock("@plait/core", () => ({
  getSelectedElements: () => mocks.state.selected,
  duplicateElements: vi.fn(),
  PlaitBoard: {
    findPath: (_b: any, e: any) => [0, mocks.state.selected.indexOf(e)],
    hasBeenTextEditing: () => mocks.state.textEditing,
  },
  PlaitElement: { getElementG: () => ({ getBoundingClientRect: () => ({ left: 100, right: 200, top: 100, bottom: 120, width: 100, height: 20 }) }) },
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
  getDefaultFontSizeForMindElement: () => 14,
  getFontSizeByMindElement: mocks.getFontSizeByMindElement,
}));
vi.mock("@plait/common", () => ({ getTextEditorsByElement: () => [], getTextManages: mocks.getTextManages }));
vi.mock("@plait/text-plugins", () => ({
  MarkTypes: { bold: "bold", italic: "italic", underline: "underlined", color: "color", fontSize: "font-size" },
  PlaitMarkEditor: { getMarksByElement: () => ({}) },
  TextTransforms: { setFontSize: mocks.setFontSize, setTextColor: mocks.setTextColor, setTextMarks: mocks.setTextMarks },
}));

const floatingModule = await vi.importActual<
  typeof import("../../../vendor/lakex-doc-react/src/cards/DrawingBoard/LakexMindMapFloatingToolbar")
>("../../../vendor/lakex-doc-react/src/cards/DrawingBoard/LakexMindMapFloatingToolbar");
const LakexMindMapFloatingToolbar = floatingModule.default;
const handleMindTextEditingEnter = floatingModule.handleMindTextEditingEnter;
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
  mocks.state.textEditing = false;
  mocks.state.textManages = [];
  mocks.getTextManages.mockReset();
  mocks.getTextManages.mockImplementation(() => mocks.state.textManages);
  for (const fn of [mocks.setLayout, mocks.setShape, mocks.setBranchShape, mocks.insertAbstract,
    mocks.setNode, mocks.updateZoom, mocks.fitViewport, mocks.getSelectedMindElements, mocks.setFontSize,
    mocks.setTextColor, mocks.setTextMarks,
    mocks.canSetAbstract, mocks.getShapeByElement, mocks.getCorrectLayoutByElement,
    mocks.getAvailableSubLayoutsByElement, mocks.addSelectedElement, mocks.clearSelectedElement]) fn.mockReset();
  mocks.canSetAbstract.mockReturnValue(true);
  mocks.getSelectedMindElements.mockImplementation((_b: any, list?: any[]) => (list ?? mocks.state.selected).filter(mocks.isMind));
  mocks.getShapeByElement.mockImplementation((_b: any, e: any) => e?.shape ?? "round-rectangle");
  mocks.getCorrectLayoutByElement.mockImplementation((_b: any, e: any) => e?.layout ?? "standard");
  mocks.getAvailableSubLayoutsByElement.mockReturnValue(undefined);
  mocks.getFontSizeByMindElement.mockImplementation((_b: any, e: any) => (e?.type === "mind" ? 18 : 14));
  mocks.addSelectedElement.mockImplementation((_b: any, els: any) => { mocks.state.selected = Array.isArray(els) ? els : [els]; });
  mocks.clearSelectedElement.mockImplementation(() => { mocks.state.selected = []; });
});
afterEach(() => {
  act(() => root?.unmount());
  vi.useRealTimers();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe("右上角 zoom 左侧按钮", () => {
  it("手形工具在 zoom 栏最左：点击走原工具 radio 的 pointer 事件，再点切回选择", () => {
    const { container, mount, ref } = makeHost();
    const draw = document.createElement("div");
    draw.className = "draw-toolbar";
    const makeRadio = (aria: string) => {
      const label = document.createElement("label");
      label.className = "tool-icon";
      const input = document.createElement("input");
      input.type = "radio";
      input.setAttribute("aria-label", aria);
      label.appendChild(input);
      draw.appendChild(label);
      return { label, input };
    };
    const handTool = makeRadio("手形工具 — H");
    const selectTool = makeRadio("选择 — V");
    container.appendChild(draw);
    const handSeen = vi.fn(() => { handTool.input.checked = true; selectTool.input.checked = false; });
    const selectSeen = vi.fn(() => { selectTool.input.checked = true; handTool.input.checked = false; });
    handTool.label.addEventListener("pointerdown", handSeen);
    selectTool.label.addEventListener("pointerdown", selectSeen);
    root = createRoot(mount);
    act(() => root.render(createElement(LakexBoardZoomActions, { board, isZh: true, rootRef: ref })));
    const handButton = container.querySelector<HTMLButtonElement>('[data-lakex-zoom-action="hand"]')!;
    expect(handButton).not.toBeNull();
    act(() => handButton.click());
    expect(handSeen).toHaveBeenCalled();
    expect(selectSeen).not.toHaveBeenCalled();
    act(() => { vi.advanceTimersByTime(60); });
    expect(handButton.getAttribute("data-active")).toBe("true");
    act(() => handButton.click());
    expect(selectSeen).toHaveBeenCalled();
  });
  it("注入 .zoom-toolbar .stack_horizontal 两颗按钮：实际尺寸→updateZoom(1)；自适应→fitViewport", () => {
    const { container, mount, ref } = makeHost();
    root = createRoot(mount);
    act(() => root.render(createElement(LakexBoardZoomActions, { board, isZh: true, rootRef: ref })));
    const stack = container.querySelector(".zoom-toolbar .stack_horizontal")!;
    expect(stack.querySelectorAll("[data-lakex-zoom-action]")).toHaveLength(3);
    // 261223：手形工具放最左侧（DOM 顺序也最前，视觉 + Tab 都能先到）。
    expect([...stack.querySelectorAll("[data-lakex-zoom-action]")].map((node) => node.getAttribute("data-lakex-zoom-action"))).toEqual(["hand", "actual", "fit"]);
    act(() => stack.querySelector<HTMLButtonElement>('[data-lakex-zoom-action="actual"]')!.click());
    expect(mocks.updateZoom).toHaveBeenCalledWith(board, 1);
    act(() => stack.querySelector<HTMLButtonElement>('[data-lakex-zoom-action="fit"]')!.click());
    expect(mocks.fitViewport).toHaveBeenCalledWith(board);
  });
});

describe("思维导图悬浮条", () => {
  it("导图选区：思维导图按钮挂进原 .popup-toolbar，且原生 6 个控件（字号/字色/边框/填充/链接/更多）全保留", () => {
    const { container, mount, ref } = makeHost();
    const host = container.querySelector(".popup-toolbar .stack_horizontal")!;
    host.innerHTML = '<div class="popup-font-size">14</div><button aria-label="字体颜色">A</button><button aria-label="边框">□</button><button aria-label="填充颜色">●</button><button aria-label="链接">🔗</button><button aria-label="更多选项">⋯</button>';
    root = createRoot(mount);
    act(() => root.render(createElement(LakexMindMapFloatingToolbar, { board, isZh: true, dark: false, rootRef: ref })));
    expect(container.getAttribute("data-lakex-mind-context")).toBe("true");
    expect(host.querySelectorAll("[data-lakex-mind-toolbar]")).toHaveLength(1);
    for (const action of ["layout", "branch", "shape", "markers", "abstract"]) {
      expect(host.querySelectorAll(`[data-mind-toolbar-action="${action}"]`)).toHaveLength(1);
    }
    // 原条控件还在（背景/边框/链接/字号/字体色/更多），没被隐藏/替换掉。
    expect(host.querySelector(".popup-font-size")?.textContent).toBe("14");
    for (const label of ["字体颜色", "边框", "填充颜色", "链接", "更多选项"]) {
      expect(host.querySelector(`[aria-label="${label}"]`)).not.toBeNull();
    }
  });

  it("点结构悬浮按钮 → 直接打开布局面板（9 项）→ 点 standard → setLayout 调用", () => {
    const { mount, ref } = makeHost();
    root = createRoot(mount);
    act(() => root.render(createElement(LakexMindMapFloatingToolbar, { board, isZh: true, dark: false, rootRef: ref })));
    act(() => document.querySelector<HTMLButtonElement>('[data-mind-toolbar-action="layout"]')!.click());
    const panel = document.querySelector(".lakex-mind-toolbar-panel")!;
    expect(panel.querySelectorAll("[data-mind-layout]")).toHaveLength(9);
    act(() => panel.querySelector<HTMLButtonElement>('[data-mind-layout="standard"]')!.click());
    expect(mocks.setLayout).toHaveBeenCalledWith(expect.anything(), "standard");
    expect(document.querySelector(".lakex-mind-toolbar-panel")).toBeNull();
  });

  it("canSetAbstract=false（根节点）时添加概要按钮不出现（语雀同款：不是 disabled）", () => {
    mocks.canSetAbstract.mockReturnValue(false);
    const { mount, ref } = makeHost();
    root = createRoot(mount);
    act(() => root.render(createElement(LakexMindMapFloatingToolbar, { board, isZh: true, dark: false, rootRef: ref })));
    expect(document.querySelector('[data-mind-toolbar-action="abstract"]')).toBeNull();
    expect(document.querySelectorAll('[data-mind-toolbar-action]')).toHaveLength(4);
  });

  it("261223：T 与 A 融合——字体颜色原按钮打开原色板时，上方贴原 T 的 B/I/S/U 行", () => {
    const { container, mount, ref } = makeHost();
    const host = container.querySelector(".popup-toolbar .stack_horizontal")!;
    host.innerHTML = '<button class="property-button" aria-label="字体颜色">A</button><button class="property-button" aria-label="边框">□</button>';
    root = createRoot(mount);
    act(() => root.render(createElement(LakexMindMapFloatingToolbar, { board, isZh: true, dark: false, rootRef: ref })));
    expect(document.querySelector('[data-mind-toolbar-action="text-style"]')).toBeNull();
    act(() => host.querySelector<HTMLButtonElement>('[aria-label="字体颜色"]')!.dispatchEvent(new PointerEvent("pointerup", { bubbles: true })));
    const picker = document.createElement("div");
    picker.className = "island plait-board-attached";
    picker.innerHTML = '<button class="color-select-item">c</button>';
    container.appendChild(picker);
    act(() => { vi.advanceTimersByTime(150); });
    expect(document.querySelectorAll("[data-mind-text-mark]")).toHaveLength(4);
    expect(document.querySelector('[data-mind-text-mark="strike"]')).not.toBeNull();
    expect(picker.querySelector(".lakex-mind-textstyle")).not.toBeNull();
    expect(picker.getAttribute("data-lakex-mind-text-picker")).toBe("true");
    // 一体：T 行就在原 ColorPicker 的 island 里面（不是另一个悬浮卡片）。
    expect(document.querySelectorAll(".lakex-mind-toolbar-panel")).toHaveLength(0);
    expect(document.querySelector("[data-mind-text-size-input]")).toBeNull();
    expect(document.querySelector("[data-mind-text-color-trigger]")).toBeNull();
    act(() => document.querySelector<HTMLButtonElement>('[data-mind-text-mark="bold"]')!.click());
    expect(mocks.setTextMarks).toHaveBeenCalled();
    picker.remove();
    act(() => { vi.advanceTimersByTime(150); });
    expect(document.querySelector("[data-mind-text-mark]")).toBeNull();
    act(() => host.querySelector<HTMLButtonElement>('[aria-label="边框"]')!.dispatchEvent(new PointerEvent("pointerup", { bubbles: true })));
    container.appendChild(picker);
    act(() => { vi.advanceTimersByTime(150); });
    expect(document.querySelector("[data-mind-text-mark]")).toBeNull();
    picker.remove();
    act(() => { vi.advanceTimersByTime(150); });
  });

  it("261222 B11：回到原条「边框」「填充颜色」两个原按钮，不再有自建外观按钮/面板", () => {
    const { container, mount, ref } = makeHost();
    const host = container.querySelector(".popup-toolbar .stack_horizontal")!;
    host.innerHTML = '<button class="property-button" aria-label="边框">□</button><button class="property-button" aria-label="填充颜色">●</button>';
    root = createRoot(mount);
    act(() => root.render(createElement(LakexMindMapFloatingToolbar, { board, isZh: true, dark: false, rootRef: ref })));
    expect(host.querySelector('[aria-label="边框"]')).not.toBeNull();
    expect(host.querySelector('[aria-label="填充颜色"]')).not.toBeNull();
    expect(document.querySelector('[data-mind-toolbar-action="appearance"]')).toBeNull();
    expect(document.querySelectorAll("[data-mind-toolbar-action]")).toHaveLength(5);
  });
  it("Enter 编辑时退出编辑（不换行）；Cmd/Ctrl+Enter 调 editor.insertBreak 换行", () => {
    const exitCallback = vi.fn();
    const insertBreak = vi.fn();
    mocks.state.textEditing = true;
    mocks.state.textManages = [{ isEditing: true, exitCallback, editor: { insertBreak } }];
    const plain = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
    expect(handleMindTextEditingEnter(board, plain)).toBe(true);
    expect(plain.defaultPrevented).toBe(true);
    expect(exitCallback).toHaveBeenCalledTimes(1);
    expect(insertBreak).not.toHaveBeenCalled();
    const cmd = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true, metaKey: true });
    expect(handleMindTextEditingEnter(board, cmd)).toBe(true);
    expect(cmd.defaultPrevented).toBe(true);
    expect(insertBreak).toHaveBeenCalledTimes(1);
    expect(exitCallback).toHaveBeenCalledTimes(1);
  });

  it("261223：字号输入显示当前节点真实字号（中心节点默认 18，不是 14）", () => {
    const { container, mount, ref } = makeHost();
    const host = container.querySelector(".popup-toolbar .stack_horizontal")!;
    host.innerHTML = '<div class="popup-font-size"><input class="popup-font-size__input" type="number" value="14" /></div>';
    root = createRoot(mount);
    act(() => root.render(createElement(LakexMindMapFloatingToolbar, { board, isZh: true, dark: false, rootRef: ref })));
    expect(host.querySelector<HTMLInputElement>(".popup-font-size__input")!.value).toBe("18");
  });

  it("261223：选区对象被 Transforms 换新（同 id）时按 id 重找新对象重塞选区", () => {
    const { mount, ref } = makeHost();
    root = createRoot(mount);
    act(() => root.render(createElement(LakexMindMapFloatingToolbar, { board, isZh: true, dark: false, rootRef: ref })));
    mocks.state.selected = [{ ...board.children[0] }];
    act(() => { vi.advanceTimersByTime(150); });
    expect(mocks.state.selected[0]).toBe(board.children[0]);
  });

});