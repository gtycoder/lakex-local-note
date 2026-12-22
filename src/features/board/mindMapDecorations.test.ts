/**
 * 思维导图重做（261222）的接线护栏：
 * - 标记层挂在 plait element g 内（SVG 坐标随画布缩放/平移）；
 * - scene 变化后 sync + MutationObserver 幂等补回（文字/布局重绘会冲掉）；
 * - 根下划线补 CSS（plait underline 的根无入边）；
 * - 261222 B 布局改版：导图专属功能 → 悬浮条；缩放功能 → 右上角 zoom 左侧；右键加删除。
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const dir = "../../../vendor/lakex-doc-react/src/cards/DrawingBoard/";
const CORE = readFileSync(new URL(dir + "DrawnixBoardCore.tsx", import.meta.url), "utf8");
const CSS = readFileSync(new URL(dir + "DrawnixBoardCore.css", import.meta.url), "utf8");
const MENU = readFileSync(new URL(dir + "LakexBoardContextMenu.tsx", import.meta.url), "utf8");
const PANEL = readFileSync(new URL(dir + "LakexMindMapMenu.tsx", import.meta.url), "utf8");
const FLOAT = readFileSync(new URL(dir + "LakexMindMapFloatingToolbar.tsx", import.meta.url), "utf8");
const ZOOM = readFileSync(new URL(dir + "LakexBoardZoomActions.tsx", import.meta.url), "utf8");
const ACTIONS = readFileSync(new URL(dir + "mindMapMenuActions.ts", import.meta.url), "utf8");
const DECOR = readFileSync(new URL(dir + "mindMapDecorations.ts", import.meta.url), "utf8");

describe("画板思维导图菜单接线（261222 重做）", () => {
  it("子面板不复制；选项按钮各一份", () => {
    expect(PANEL.match(/data-mind-nav="layout"/g)).toHaveLength(1);
    expect(PANEL.match(/data-mind-nav="branch"/g)).toHaveLength(1);
    expect(PANEL.match(/data-mind-nav="shape"/g)).toHaveLength(1);
    expect(PANEL.match(/data-mind-nav="markers"/g)).toHaveLength(1);
    expect(PANEL).not.toContain("lakex-board-context-menu__row");
  });

  it("结构/分支/形状走 plait 原生 transform；分支写在所选的父节点上", () => {
    expect(ACTIONS).toContain("MindTransforms.setLayout(board, layout as never)");
    expect(ACTIONS).toContain("MindTransforms.setShape(board, shape as never)");
    expect(ACTIONS).toContain("MindTransforms.setBranchShape(board, branchShape as never)");
    expect(ACTIONS).toContain("getAvailableSubLayoutsByElement");
    expect(ACTIONS).not.toContain("getMindBranchTargets");
    expect(ACTIONS).toContain("ensureMindElementsSelected");
  });

  it("261222 B：导图专属功能只在悬浮条；右键不再有思维导图入口", () => {
    expect(MENU).not.toContain("LakexMindMapMenu");
    expect(MENU).not.toContain("data-mind-entry");
    expect(FLOAT).toContain("data-lakex-mind-toolbar");
    for (const action of ["layout", "branch", "shape", "markers", "abstract"]) {
      expect(FLOAT).toContain(`data-mind-toolbar-action="${action}"`);
    }
    expect(FLOAT).toContain(".popup-toolbar .stack_horizontal");
    expect(FLOAT).toContain("initialView={panel.view}");
  });

  it("261222 B：实际尺寸/自适应移出右键菜单，挂到 .zoom-toolbar .stack_horizontal 左侧", () => {
    expect(MENU).not.toContain("实际尺寸");
    expect(MENU).not.toContain("自适应");
    expect(CORE).toContain("<LakexBoardZoomActions");
    expect(ZOOM).toContain(".zoom-toolbar .stack_horizontal");
    expect(ZOOM).toContain("BoardTransforms.updateZoom(board, 1)");
    expect(ZOOM).toContain("BoardTransforms.fitViewport(board)");
    expect(CSS).toContain(".lakex-board-zoom-action {");
    expect(CSS).toContain("order: -1;");
  });

  it("261222 B：右键删除调用 board.deleteFragment(捕获选区)", () => {
    expect(MENU).toContain("data-context-action=\"delete\"");
    expect(MENU).toContain("board.deleteFragment(actionSelection)");
    expect(MENU).toContain("selectionSnapshot");
  });

  it("261222 B：悬浮条压缩间距（紧凑 28px 按钮 + 2px gap）", () => {
    expect(CSS).toContain(".lakex-mind-toolbar__btn {");
    expect(CSS).toContain("width: 28px;");
    expect(CSS).toContain("column-gap: 2px;");
  });

  it("261222 B2：标记内联在文字前（topic 矩形），点击可换同类型 1-7 / 删除", () => {
    expect(DECOR).toContain("getTopicRectangleByElement");
    expect(DECOR).toContain("MIND_MARKER_CLICK_EVENT");
    expect(DECOR).toContain("dispatchEvent(new CustomEvent(MIND_MARKER_CLICK_EVENT");
    expect(FLOAT).toContain("data-mind-marker-edit");
    expect(FLOAT).toContain("data-mind-marker-edit-value");
    expect(FLOAT).toContain("data-mind-marker-edit-delete");
    expect(FLOAT).toContain("MIND_MARKER_VALUES.map");
    expect(CSS).toContain(".lakex-mind-marker-edit {");
  });

  it("标记层：数据在 data.mindMarkers，SVG 层挂 element g；scene effect + observer 幂等", () => {
    expect(DECOR).toContain("data-lakex-mind-markers");
    expect(DECOR).toContain("PlaitElement.getElementG");
    expect(DECOR).toContain("lakexMindSign");
    expect(CORE).toContain("syncMindMapDecorations(board, host)");
    expect(CORE).toContain("observeMindMapDecorations(board, host)");
    expect(CORE).toMatch(/\}, \[board, scene\]\);/);
  });

  it("根下划线：data-root-shape + 根文字 CSS 补下划线（不是改正文）", () => {
    expect(DECOR).toContain("rootEl.dataset.rootShape");
    expect(CSS).toContain('.lakex-drawnix-core[data-root-shape="underline"] svg g.root .plait-text-container');
    expect(CSS).toContain("text-decoration: underline");
  });

  it("插入思维导图预设 = 默认单根（不恢复旧模板）", () => {
    expect(CORE).toContain('preset === "mindmap"');
    expect(CORE).toContain("const root = createEmptyMind(board, [600, 320]);");
    expect(CORE).not.toContain("createMindElement");
  });
});

