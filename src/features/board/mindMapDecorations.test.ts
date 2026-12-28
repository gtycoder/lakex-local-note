/**
 * 画板思维导图（261222 B2）的源码护栏：
 * - 语雀式独立 contextual toolbar（不再塞 popup-toolbar）；
 * - 标记走 plait 原生 data.emojis + renderEmoji（自动内联给文字留位）；
 * - 根下划线 CSS、结构与分支 transform、preset 单根等历史护栏。
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const dir = "../../../vendor/lakex-doc-react/src/cards/DrawingBoard/";
const CORE = readFileSync(new URL(dir + "DrawnixBoardCore.tsx", import.meta.url), "utf8");
const VIEWER = readFileSync(new URL(dir + "DrawingBoardViewer.tsx", import.meta.url), "utf8");
const EDITOR = readFileSync(new URL(dir + "DrawingBoardEditor.tsx", import.meta.url), "utf8");
const CSS = readFileSync(new URL(dir + "DrawnixBoardCore.css", import.meta.url), "utf8");
const MENU = readFileSync(new URL(dir + "LakexBoardContextMenu.tsx", import.meta.url), "utf8");
const PANEL = readFileSync(new URL(dir + "LakexMindMapMenu.tsx", import.meta.url), "utf8");
const FLOAT = readFileSync(new URL(dir + "LakexMindMapFloatingToolbar.tsx", import.meta.url), "utf8");
const ZOOM = readFileSync(new URL(dir + "LakexBoardZoomActions.tsx", import.meta.url), "utf8");
const ACTIONS = readFileSync(new URL(dir + "mindMapMenuActions.ts", import.meta.url), "utf8");
const DECOR = readFileSync(new URL(dir + "mindMapDecorations.ts", import.meta.url), "utf8");
const MARKER_EMOJI = readFileSync(new URL(dir + "mindMapMarkerEmoji.ts", import.meta.url), "utf8");
const MODEL = readFileSync(new URL(dir + "mindMapMenuModel.ts", import.meta.url), "utf8");

describe("画板思维导图菜单接线（261222 重做 + 261222 B2 语雀式改版）", () => {
  it("子面板不复制；选项按钮各一份；没有「返回」按钮", () => {
    expect(PANEL.match(/data-mind-nav="layout"/g)).toHaveLength(1);
    expect(PANEL.match(/data-mind-nav="branch"/g)).toHaveLength(1);
    expect(PANEL.match(/data-mind-nav="shape"/g)).toHaveLength(1);
    expect(PANEL.match(/data-mind-nav="markers"/g)).toHaveLength(1);
    expect(PANEL).not.toContain("lakex-board-context-menu__row");
    expect(PANEL).not.toContain('data-mind-nav="back"');
    expect(PANEL).not.toContain("‹ ");
  });

  it("结构/分支/形状走 plait 原生 transform；分支写在所选的父节点上", () => {
    expect(ACTIONS).toContain("MindTransforms.setLayout(board, layout as never)");
    expect(ACTIONS).toContain("MindTransforms.setShape(board, shape as never)");
    expect(ACTIONS).toContain("MindTransforms.setBranchShape(board, branchShape as never)");
    expect(ACTIONS).toContain("getAvailableSubLayoutsByElement");
    expect(ACTIONS).not.toContain("getMindBranchTargets");
    expect(ACTIONS).toContain("ensureMindElementsSelected");
  });

  it("261222 B5：导图按钮挂回原 .popup-toolbar（改小、不隐藏原条，背景/边框/链接/字号/字色保留）", () => {
    expect(MENU).not.toContain("LakexMindMapMenu");
    expect(MENU).not.toContain("data-mind-entry");
    expect(FLOAT).toContain("data-lakex-mind-toolbar");
    for (const action of ["layout", "branch", "shape", "markers", "abstract"]) {
      expect(FLOAT).toContain(`data-mind-toolbar-action="${action}"`);
    }
    expect(FLOAT).toContain(".popup-toolbar .stack_horizontal");
    expect(CSS).toContain('[data-lakex-mind-context="true"] .popup-toolbar');
    expect(FLOAT).toContain("data-lakex-mind-context");
    // B10：hasBeenTextEditing 新增只用于文字编辑 Enter 快捷键守卫，不再用它过滤选区。
    // 261223：字号显示校准时在文字编辑中不覆盖选区字号 → 再多一处（3）。
    expect((FLOAT.match(/hasBeenTextEditing/g) ?? []).length).toBe(3);
    expect(FLOAT).toContain("initialView={panel.view}");
    expect(FLOAT).not.toContain("position: fixed");
  });

  it("261222 B18：恢复字号/字色后左右压缩（自建按钮 28×32 / 原按钮宽 30 高 34 / gap0），不禁用原控件", () => {
    expect(CSS).toContain(".lakex-mind-toolbar {");
    expect(CSS).toContain(".lakex-mind-toolbar__btn {");
    expect(CSS).toContain("width: 28px;");
    expect(CSS).toContain("--lg-button-size: 34px;");
    expect(CSS).toContain("column-gap: 0px;");
    expect(CSS).toContain("data-tooltip");
    expect(CSS).not.toContain(' .popup-toolbar {\n  display: none;');
  });

  it("261222 B2：标记走 plait 原生 data.emojis + renderEmoji（自动内联，不画 SVG overlay）", () => {
    expect(MODEL).toContain("MIND_MARKER_EMOJI_PREFIX");
    expect(MODEL).toContain("mindMarkerEmojiName");
    expect(MODEL).toContain("parseMindMarkerEmojiName");
    expect(ACTIONS).toContain("data.emojis = emojis");
    expect(ACTIONS).toContain("migrateMindMarkersToEmojis");
    expect(CORE).toContain("installMindMarkerEmojiRenderer(board)");
    expect(CORE).toContain("migrateMindMarkersToEmojis(board)");
    expect(MARKER_EMOJI).toContain("renderEmoji");
    expect(MARKER_EMOJI).toContain("dataset.mindMarker");
    expect(MARKER_EMOJI).toContain("MIND_MARKER_CLICK_EVENT");
    expect(DECOR).not.toContain("data-lakex-mind-markers");
    expect(CSS).toContain(".lakex-mind-marker-emoji");
    expect(CSS).toContain(".lakex-mind-marker-edit");
    expect(MARKER_EMOJI).toContain("span.style.width = `${props.fontSize}px`");
    expect(MARKER_EMOJI).toContain("span.style.flex = `0 0 ${props.fontSize}px`");
    expect(CSS).toContain(".lakex-drawnix-core .node-emojis-container {");
    expect(CSS).toContain("gap: 4px;");
  });

  it("261222 B：实际尺寸/自适应在 zoom 左侧；右键删除恢复捕获选区并走 core deleteFragment", () => {
    expect(MENU).not.toContain("实际尺寸");
    expect(MENU).not.toContain("自适应");
    expect(CORE).toContain("<LakexBoardZoomActions");
    expect(ZOOM).toContain(".zoom-toolbar .stack_horizontal");
    expect(ZOOM).toContain("BoardTransforms.updateZoom(board, 1)");
    expect(ZOOM).toContain("BoardTransforms.fitViewport(board)");
    expect(CSS).toContain(".lakex-board-zoom-action {");
    expect(CSS).toContain("order: -1;");
    expect(MENU).toContain("data-context-action=\"delete\"");
    expect(MENU).toContain("clearSelectedElement(board);");
    expect(MENU).toContain("addSelectedElement(board, actionSelection);");
    expect(MENU).toContain("deleteFragment(board);");
    expect(MENU).toContain("selectionSnapshot");
    expect(CORE).toContain('document.querySelector(".lakex-mind-marker-edit")');
    expect(FLOAT).toContain("event.stopImmediatePropagation();");
  });

  it("261222 B3：window 捕获拦截 pointerdown/up（防 Plait 清选区→点条没效果）；分支图标照语雀三叉", () => {
    expect(FLOAT).toContain("window.addEventListener(type, stop, true)");
    expect(FLOAT).toContain("event.stopPropagation()");
    expect(FLOAT).toContain('["pointerdown", "pointerup", "mousedown", "mouseup"]');
    expect(PANEL).toContain("M4 12C9 12 9.2 5 20 5");
    expect(PANEL).toContain("M10 5V19");
    expect(PANEL).not.toContain("M2 12C10 12 10 4 22 4");
  });

  it("261223：T 行与字体色 A 融合；原条控件（字号/字色/边框/填充/链接/更多）全保留", () => {
    // T 条按钮移除 → 由字体颜色 A 打开的原 ColorPicker 在其上方带出 B/I/S/U 行。
    expect(FLOAT).not.toContain('data-mind-toolbar-action="text-style"');
    expect(FLOAT).toContain("findNativeTextColorPicker");
    expect(FLOAT).toContain("colorPickerSourceRef");
    expect(FLOAT).toContain("data-lakex-mind-text-picker");
    expect(FLOAT).toContain("data-mind-text-mark");
    expect(FLOAT).not.toContain("injectMoreMenuLink");
    expect(FLOAT).not.toContain("data-lakex-mind-more-link");
    expect(FLOAT).not.toContain("data-mind-appearance-link");
    expect(FLOAT).not.toContain('data-mind-toolbar-action="appearance"');
    expect(FLOAT).not.toContain("data-mind-text-color-trigger");
    expect(FLOAT).not.toContain("revealNativeColorPicker");
    expect(CSS).toContain(".lakex-mind-textstyle {");
    expect(CSS).not.toContain(".lakex-mind-appearance {");
    expect(CSS).not.toContain(".popup-toolbar .popup-font-size,");
    expect(CSS).not.toContain('[aria-label="字体颜色"]');
    expect(CSS).not.toContain('[aria-label="边框"]');
    expect(CSS).not.toContain('[aria-label="填充颜色"]');
    // 261223：链接恢复原条原按钮 —— CSS 不再隐藏它。
    expect(CSS).not.toContain('property-button[aria-label="链接"]');
  });

  it("261222 B13/B14：二级菜单统一侧边定位 + 手形工具搬到右上角", () => {
    expect(FLOAT).toContain("chooseMindSidePosition");
    expect(FLOAT).toContain("placeNativeColorPickerBesideMind");
    expect(FLOAT).toContain('style.setProperty("translate"');
    expect(FLOAT).toContain('if (view === "markers")');
    expect(CSS).toContain('.island[data-lakex-mind-text-picker="true"]');
    expect(CSS).toContain('.island[data-lakex-mind-text-picker="true"] > .lakex-mind-textstyle');
    expect(CSS).toContain('.island[data-lakex-mind-text-picker="true"] .lakex-mind-textstyle__mark[data-active="true"]');
    expect(FLOAT).toContain("setTextPickerHost");
    expect(FLOAT).toContain('outer.style.position = "fixed"');
    expect(FLOAT).toContain("--lakex-mind-popup-transform");
    expect(FLOAT).toContain("lakexPopupPlaced");
    expect(CSS).toContain('[data-lakex-popup-placed="true"]');
    expect(FLOAT).not.toContain("data-mind-text-align-cycle");
    expect(ZOOM).toContain('data-lakex-zoom-action="hand"');
    expect(ZOOM).toContain("activateDrawTool");
    expect(ZOOM).toContain('["手形工具", "Hand"]');
    expect(CSS).toContain('.tool-icon:has(input[aria-label^="手形工具"])');
    expect(CSS).toContain('.lakex-board-zoom-action[data-active="true"]');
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

  it("261223：手形工具最左 + 字号显示对齐当前节点 + 选区换对象后重找", () => {
    expect(ZOOM.indexOf('data-lakex-zoom-action="hand"')).toBeLessThan(ZOOM.indexOf('data-lakex-zoom-action="actual"'));
    expect(FLOAT).toContain("getFontSizeByMindElement");
    expect(FLOAT).toContain("syncMindFontSizeDisplay");
    expect(FLOAT).toContain("freshMindElements");
    expect(FLOAT).toContain("sameMindSelection");
    expect(FLOAT).toContain("findElementG");
  });

  it("261228：主题只在真正变化时更新，首帧不清导图根 paint（避免丢 MIND_ELEMENT_TO_NODE）", () => {
    expect(CORE).toContain("const appliedThemeRef = React.useRef(themeColorMode);");
    expect(CORE).toContain("if (appliedThemeRef.current === themeColorMode) return;");
    expect(CORE).toContain("BoardTransforms.updateThemeColor(boardRef.current, themeColorMode);");
    // afterInit 曾同步 updateThemeColor；@plait/mind 会清导图根 fill/stroke 并 setNode，重开必坏。
    expect((CORE.match(/BoardTransforms\.updateThemeColor/g) ?? []).length).toBe(1);
    // 运行期切换主题仍要保留导图根自定义 paint（否则 withMind.applyTheme setNode 清空）。
    expect(CORE).toContain("preserveMindRootPaint(board);");
  });

  it("261228：文档内画板卡编辑/只读都跟随宿主 data-theme（不再依赖未注入的 editor.theme）", () => {
    expect(CORE).toContain("function useHostDark(enabled: boolean)");
    expect(CORE).toContain('theme === "host" && hostDark');
    expect(EDITOR).toContain('theme="host"');
    expect(VIEWER).toContain('theme="host"');
    expect(EDITOR).not.toContain("currentThemeSchema");
    expect(VIEWER).not.toContain("currentThemeSchema");
  });

  it("261228：多画板并排时 ColorPicker 作用域只在当前画板容器内", () => {
    expect(FLOAT).toContain('root?.querySelector<HTMLElement>(".color-select-item")');
    expect(FLOAT).not.toContain('document.querySelector<HTMLElement>(".color-select-item")');
    expect(FLOAT).toContain("!root.contains(target)");
    expect(FLOAT).toContain("placeNativeColorPickerBesideMind(live, root)");
    expect(FLOAT).toContain('rootRef.current?.querySelector("[data-lakex-mind-text-picker]")');
    expect(FLOAT).not.toContain('document.querySelector("[data-lakex-mind-text-picker]")');
  });

  it("261228：多画板并排时原生字号浮层同步只作用于当前画板", () => {
    expect(CORE).toContain("if (!root || !element || !root.contains(element)) return false;");
    expect(CORE).toContain("rootRef.current?.querySelector<HTMLInputElement>(");
    expect(CORE).not.toContain("document.querySelector<HTMLInputElement>(");
  });

  it("261223：删除线渲染与中心节点继承样式（依赖最小补丁）", () => {
    const reactText = readFileSync(new URL("../../../node_modules/lakex-drawnix-react-text/index.mjs", import.meta.url), "utf8");
    expect(reactText).toContain('t.strike && (e = /* @__PURE__ */ p("s", { children: e }))');
    const mind = readFileSync(new URL("../../../node_modules/@plait/mind/fesm2022/plait-mind.mjs", import.meta.url), "utf8");
    expect(mind).toContain("getMindMeasureFontFamily");
    expect(mind).not.toContain("if (!PlaitMind.isMind(inheritNode)) {");
  });
});
