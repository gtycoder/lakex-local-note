/**
 * 思维导图重做（261222）的接线护栏：
 * - 标记层挂在 plait element g 内（SVG 坐标随画布缩放/平移）；
 * - scene 变化后 sync + MutationObserver 幂等补回（文字/布局重绘会冲掉）；
 * - 根下划线补 CSS（plait underline 的根无入边）；
 * - 入口只有一份（防止再次出现重复菜单）。
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const dir = "../../../vendor/lakex-doc-react/src/cards/DrawingBoard/";
const CORE = readFileSync(new URL(dir + "DrawnixBoardCore.tsx", import.meta.url), "utf8");
const CSS = readFileSync(new URL(dir + "DrawnixBoardCore.css", import.meta.url), "utf8");
const MENU = readFileSync(new URL(dir + "LakexBoardContextMenu.tsx", import.meta.url), "utf8");
const PANEL = readFileSync(new URL(dir + "LakexMindMapMenu.tsx", import.meta.url), "utf8");
const ACTIONS = readFileSync(new URL(dir + "mindMapMenuActions.ts", import.meta.url), "utf8");
const DECOR = readFileSync(new URL(dir + "mindMapDecorations.ts", import.meta.url), "utf8");

describe("画板思维导图菜单接线（261222 重做）", () => {
  it("菜单入口只有一份；子面板只有一份，不复制主菜单", () => {
    expect(MENU.match(/data-mind-entry/g)).toHaveLength(1);
    expect(MENU).toContain("LakexMindMapMenu");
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
    // branchShape 读 parent.origin.branchShape（plait 原生语义）——不要写到后代上
    expect(ACTIONS).not.toContain("getMindBranchTargets");
  });

  it("菜单点击后选区被 pointerup 清掉：捕获选区 + ensure 回选区", () => {
    expect(MENU).toContain("mindSelectionPinned");
    expect(ACTIONS).toContain("ensureMindElementsSelected");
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

