/**
 * 本地 Markdown 代码块 Lakex 浅色样式护栏（261231）。
 *
 * ① CSS 必须全部限定在 .mdstudio-wysiwyg .milkdown .milkdown-code-block 下，且零颜色 / 字号字面量、
 *    零 !important、零装饰性过渡（与 scripts/ui-metrics.mjs 门禁同口径，新文件不踩红线）；
 * ② Lakex 对照点：浅色细边小圆角卡片、38px 头部（浅灰底 + 0.5px 下边、左语言常显、右复制 icon + 文案常显、
 *    hover 浅底）、浅色占位、语言弹层浅色菜单 / 搜索框 / 36px 行 / 选中态；
 * ③ CodeMirror 主题：复用 theme.ts 的 localMarkdownHighlighting（--syn-* 浅色色板），不引入 oneDark；
 *    代码区 JetBrains Mono 500 / 14px / 1.5、行号 --lake-text-4 弱化、浅色选区 / 光标 / 搜索面板；
 * ④ 共享 theme.ts 的既有导出保持不变。
 */
import { readFileSync } from "node:fs";
import { EditorState } from "@codemirror/state";
import { describe, expect, it } from "vitest";
import {
  localCodeBlockHighlightRules,
  localCodeBlockTheme,
  localCodeBlockViewThemeSpec,
} from "./localCodeBlockTheme";
import { localMarkdownHighlighting } from "./theme";

const cssRaw = readFileSync(new URL("./localMarkdownCodeBlock.css", import.meta.url), "utf8");
const css = cssRaw.replace(/\/\*[\s\S]*?\*\//g, "");
const themeSource = readFileSync(new URL("./localCodeBlockTheme.ts", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const sharedThemeSource = readFileSync(new URL("./theme.ts", import.meta.url), "utf8");

interface CssRule {
  selector: string;
  body: string;
}
const rules: CssRule[] = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((match) => ({
  selector: match[1].trim().replace(/\s+/g, " "),
  body: match[2].trim().replace(/\s+/g, " "),
}));
const SCOPE = ".mdstudio-wysiwyg .milkdown .milkdown-code-block";
const scoped = (tail: string): string => SCOPE + tail;
const rule = (selector: string): CssRule => {
  const hit = rules.find((entry) => entry.selector === selector || entry.selector.split(/,\s*/).includes(selector));
  expect(hit, `missing CSS rule: ${selector}`).toBeTruthy();
  return hit!;
};
const COLOR_LITERAL = /#[0-9a-fA-F]{3,8}\b|\b(?:rgb|rgba|hsl|hsla)\(/;

describe("本地 Markdown 代码块 Lakex 浅色样式", () => {
  it("CSS 全部限定在本地 MD 渲染态作用域；零颜色/字号字面量、零 !important、零过渡", () => {
    expect(rules.length).toBeGreaterThanOrEqual(30);
    const unscoped = rules
      .flatMap((entry) => entry.selector.split(/,\s*/))
      .filter((selector) => !selector.startsWith(SCOPE));
    expect(unscoped, "新增样式必须挂在 .milkdown-code-block 作用域下").toEqual([]);
    expect(css).not.toMatch(COLOR_LITERAL);
    expect(css).not.toMatch(/font-size:\s*[0-9.]+px|font:\s*[^;]*[0-9.]+px/);
    expect(css).not.toContain("!important");
    expect(css).not.toMatch(/\b(?:transition|animation)\s*:/);
    expect(css).not.toContain("--crepe-");
  });

  it("卡片 / 38px 头部对齐 Lakex 浅色卡片：浅色底、0.5px 边、左语言常显、右复制 icon+文案常显", () => {
    const card = rule(scoped(""));
    expect(card.body).toContain("margin: var(--lake-space-lg) 0");
    expect(card.body).toContain("padding: 0");
    expect(card.body).toContain("background: var(--lake-bg-canvas)");
    expect(card.body).toContain("border: 0.5px solid var(--lake-border-1)");
    expect(card.body).toContain("border-radius: var(--lake-radius-xs)");
    expect(card.body).toContain("color: var(--lake-text-1)");
    expect(card.body).not.toContain("overflow: hidden");
    expect(card.body).not.toContain("box-shadow");

    const selected = rule(scoped(".selected"));
    expect(selected.body).toContain("outline: 1px solid var(--lake-accent)");

    const tools = rule(scoped(" .tools"));
    expect(tools.body).toContain("display: flex");
    expect(tools.body).toContain("align-items: center");
    expect(tools.body).toContain("justify-content: space-between");
    expect(tools.body).toContain("height: 38px");
    expect(tools.body).toContain("padding: 0 var(--lake-space-lg)");
    expect(tools.body).toContain("background: var(--lake-bg-block)");
    expect(tools.body).toContain("border-bottom: 0.5px solid var(--lake-border-1)");
    expect(tools.body).toContain("font-size: var(--lake-font-size-body)");
    // .tools 不得成为定位包含块：语言弹层以 .milkdown-code-block 为包含块（floating-ui 算 left/top）。
    expect(tools.body).not.toContain("position:");
    expect(tools.body).not.toContain("overflow:");

    const language = rule(scoped(" .tools .language-button"));
    expect(language.body).toContain("display: inline-flex");
    expect(language.body).toContain("height: 24px");
    expect(language.body).toContain("background: transparent");
    expect(language.body).toContain("color: var(--lake-text-1)");
    expect(language.body).toContain("font-family: var(--lake-font-family)");
    expect(language.body).toContain("font-size: var(--lake-font-size-body)");
    expect(language.body).toContain("opacity: 1");
    expect(rule(scoped(" .tools .language-button:hover")).body).toContain("background: var(--lake-bg-hover)");
    expect(rule(scoped(" .tools .language-button[data-expanded='true']")).body).toContain("background: var(--lake-bg-hover)");
    expect(rule(scoped(" .tools .language-button:focus-visible")).body).toContain("outline: var(--lake-focus-ring-width) solid var(--lake-accent)");
    expect(rule(scoped(" .tools .language-button .expand-icon svg")).body).toContain("width: 12px");

    const group = rule(scoped(" .tools .tools-button-group"));
    expect(group.body).toContain("display: flex");
    expect(group.body).toContain("gap: var(--lake-space-xxs)");
    const copy = rule(scoped(" .tools .tools-button-group > button"));
    expect(copy.body).toContain("display: inline-flex");
    expect(copy.body).toContain("gap: var(--lake-space-xs)");
    expect(copy.body).toContain("height: 24px");
    expect(copy.body).toContain("padding: 0 var(--lake-space-sm)");
    expect(copy.body).toContain("border-radius: var(--lake-radius-2xs)");
    expect(copy.body).toContain("background: transparent");
    expect(copy.body).toContain("color: var(--lake-text-2)");
    expect(copy.body).toContain("font-size: var(--lake-font-size-body)");
    expect(copy.body).toContain("opacity: 1");
    expect(rule(scoped(" .tools .tools-button-group > button:hover")).body).toContain("background: var(--lake-bg-hover)");
    expect(rule(scoped(" .tools .tools-button-group > button:hover")).body).toContain("color: var(--lake-text-1)");
    expect(rule(scoped(" .tools .tools-button-group > button svg")).body).toContain("fill: currentColor");
    expect(rule(scoped(" .tools .tools-button-group > button svg")).body).toContain("width: 14px");
  });

  it("代码区占位 / 语言弹层为 Lakex 浅色菜单与搜索框", () => {
    const placeholder = rule(scoped(" .milkdown-code-block-placeholder"));
    expect(placeholder.body).toContain("padding: var(--lake-space-lg) var(--lake-space-xl)");
    expect(placeholder.body).toContain("background: transparent");
    expect(placeholder.body).toContain("font-family: var(--lake-font-family-mono)");
    expect(placeholder.body).toContain("font-size: var(--lake-font-size-body)");
    expect(placeholder.body).toContain("font-weight: var(--lake-font-weight-medium)");
    expect(placeholder.body).toContain("line-height: var(--lake-line-height-snug)");
    expect(placeholder.body).toContain("color: var(--lake-text-1)");

    expect(rule(scoped(" .language-picker")).body).toContain("padding-top: var(--lake-space-lg)");
    expect(rule(scoped(" .language-picker[data-placement^='top']")).body).toContain("padding-bottom: var(--lake-space-lg)");

    const menu = rule(scoped(" .language-picker .list-wrapper"));
    expect(menu.body).toContain("display: flex");
    expect(menu.body).toContain("flex-direction: column");
    expect(menu.body).toContain("width: 240px");
    expect(menu.body).toContain("max-height: 400px");
    expect(menu.body).toContain("padding: var(--lake-space-sm)");
    expect(menu.body).toContain("background: var(--lake-bg-raised)");
    expect(menu.body).toContain("border: 0.5px solid var(--lake-border-1)");
    expect(menu.body).toContain("border-radius: var(--lake-radius-xs)");
    expect(menu.body).toContain("box-shadow: var(--lake-shadow-popover)");

    const searchBox = rule(scoped(" .language-picker .search-box"));
    expect(searchBox.body).toContain("display: flex");
    expect(searchBox.body).toContain("flex: none");
    expect(searchBox.body).toContain("height: 30px");
    expect(searchBox.body).toContain("background: var(--lake-bg-subtle)");
    expect(searchBox.body).toContain("border: 0.5px solid var(--lake-border-1)");
    expect(searchBox.body).toContain("border-radius: var(--lake-radius-2xs)");
    const searchFocus = rule(scoped(" .language-picker .search-box:focus-within"));
    expect(searchFocus.body).toContain("outline: 0");
    expect(searchFocus.body).toContain("border-color: var(--lake-accent)");
    expect(searchFocus.body).toContain("box-shadow: 0 0 0 var(--lake-focus-ring-width) var(--lake-focus-halo)");
    expect(rule(scoped(" .language-picker .search-box .search-icon")).body).toContain("display: flex");
    expect(rule(scoped(" .language-picker .search-box .search-icon")).body).toContain("color: var(--lake-text-4)");
    const searchInput = rule(scoped(" .language-picker .search-box .search-input"));
    expect(searchInput.body).toContain("background: transparent");
    expect(searchInput.body).toContain("color: var(--lake-text-1)");
    expect(searchInput.body).toContain("font-family: var(--lake-font-family)");
    expect(searchInput.body).toContain("font-size: var(--lake-font-size-small)");
    expect(rule(scoped(" .language-picker .search-box .search-input::placeholder")).body).toContain("color: var(--lake-text-4)");
    expect(rule(scoped(" .language-picker .search-box .clear-icon")).body).toContain("color: var(--lake-text-3)");
    expect(rule(scoped(" .language-picker .search-box .clear-icon:hover")).body).toContain("background: var(--lake-bg-hover)");

    const list = rule(scoped(" .language-picker .language-list"));
    expect(list.body).toContain("flex: 1 1 auto");
    expect(list.body).toContain("min-height: 0");
    expect(list.body).toContain("height: auto");
    const item = rule(scoped(" .language-picker .language-list-item"));
    expect(item.body).toContain("height: 36px");
    expect(item.body).toContain("padding: 0 var(--lake-space-md)");
    expect(item.body).toContain("border-radius: var(--lake-radius-2xs)");
    expect(item.body).toContain("color: var(--lake-text-1)");
    expect(item.body).toContain("font-size: var(--lake-font-size-body)");
    expect(rule(scoped(" .language-picker .language-list-item:hover")).body).toContain("background: var(--lake-bg-hover)");
    const itemFocus = rule(scoped(" .language-picker .language-list-item:focus-visible"));
    expect(itemFocus.body).toContain("background: var(--lake-bg-hover)");
    expect(itemFocus.body).toContain("outline: var(--lake-focus-ring-width) solid var(--lake-accent)");
    const selectedItem = rule(scoped(" .language-picker .language-list-item[aria-selected='true']"));
    expect(selectedItem.body).toContain("background: var(--lake-bg-selected)");
    expect(selectedItem.body).toContain("color: var(--lake-fg-selected)");
    expect(selectedItem.body).toContain("font-weight: var(--lake-font-weight-semibold)");
    expect(rule(scoped(" .language-picker .language-list-item[aria-selected='true']:hover")).body).toContain("background: var(--lake-bg-selected-hover)");
    expect(rule(scoped(" .language-picker .language-list-item.no-result")).body).toContain("color: var(--lake-text-4)");
    expect(rule(scoped(" .language-picker .language-list-item.no-result:hover")).body).toContain("background: transparent");
  });

  it("CodeMirror 主题复用 --syn-* 浅色高亮，不引入 oneDark；代码区等宽 500 / 14px / 1.5、行号弱化", () => {
    expect(Array.isArray(localCodeBlockTheme)).toBe(true);
    expect(localCodeBlockTheme as unknown[]).toContain(localMarkdownHighlighting);
    const state = EditorState.create({ doc: "const answer = 42;", extensions: [localCodeBlockTheme] });
    expect(state.doc.toString()).toBe("const answer = 42;");

    expect(localCodeBlockViewThemeSpec["&"].backgroundColor).toBe("transparent");
    expect(localCodeBlockViewThemeSpec["&"].color).toBe("var(--lake-text-1)");
    const scroller = localCodeBlockViewThemeSpec[".cm-scroller"];
    expect(scroller.fontFamily).toBe("var(--lake-font-family-mono)");
    expect(scroller.fontSize).toBe("var(--lake-font-size-body)");
    expect(scroller.fontWeight).toBe("var(--lake-font-weight-medium)");
    expect(scroller.lineHeight).toBe("var(--lake-line-height-snug)");
    expect(scroller.overflow).toBe("auto");
    expect(localCodeBlockViewThemeSpec[".cm-content"].padding).toBe("var(--lake-space-lg) 0");
    expect(localCodeBlockViewThemeSpec[".cm-content"].caretColor).toBe("var(--lake-accent)");
    const gutters = localCodeBlockViewThemeSpec[".cm-gutters"];
    expect(gutters.backgroundColor).toBe("transparent");
    expect(gutters.border).toBe("none");
    expect(gutters.color).toBe("var(--lake-text-4)");
    expect(gutters.paddingLeft).toBe("var(--lake-space-lg)");
    const lineNumbers = localCodeBlockViewThemeSpec[".cm-lineNumbers .cm-gutterElement"];
    expect(lineNumbers.color).toBe("var(--lake-text-4)");
    expect(lineNumbers.fontWeight).toBe("var(--lake-font-weight-regular)");
    expect(localCodeBlockViewThemeSpec[".cm-foldGutter"].width).toBe("0");
    expect(localCodeBlockViewThemeSpec[".cm-foldGutter"].overflow).toBe("hidden");
    expect(localCodeBlockViewThemeSpec[".cm-foldGutter .cm-gutterElement"].width).toBe("0");
    expect(localCodeBlockViewThemeSpec[".cm-activeLine"].backgroundColor).toBe("var(--lake-bg-subtle)");
    expect(localCodeBlockViewThemeSpec[".cm-activeLineGutter"].backgroundColor).toBe("transparent");
    expect(localCodeBlockViewThemeSpec["&:not(.cm-focused) .cm-activeLine, &:not(.cm-focused) .cm-activeLineGutter"].backgroundColor).toBe("transparent");
    expect(localCodeBlockViewThemeSpec[".cm-cursor, .cm-dropCursor"].borderLeftColor).toBe("var(--lake-accent)");
    expect(localCodeBlockViewThemeSpec[".cm-panel.cm-search"].backgroundColor).toBe("var(--lake-bg-subtle)");
    expect(localCodeBlockViewThemeSpec[".cm-panel.cm-search"].borderTop).toBe("0.5px solid var(--lake-border-1)");
    expect(localCodeBlockViewThemeSpec[".cm-panel.cm-search .cm-textfield"].backgroundColor).toBe("var(--lake-bg-canvas)");
    expect(localCodeBlockViewThemeSpec[".cm-panel.cm-search .cm-button"].backgroundImage).toBe("none");

    const selectionSelector = "&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection";
    expect(localCodeBlockViewThemeSpec[selectionSelector].backgroundColor).toBe("var(--lake-bg-selected)");
    const specValues = Object.values(localCodeBlockViewThemeSpec).flatMap((entry) => Object.values(entry));
    expect(specValues.filter((value) => COLOR_LITERAL.test(value))).toEqual([]);
    expect(specValues.some((value) => value.includes("--lake-") || value.includes("--syn-"))).toBe(true);

    expect(themeSource).not.toMatch(/oneDark|one-dark/i);
    expect(themeSource).not.toMatch(COLOR_LITERAL);
    expect(themeSource).toContain("localMarkdownHighlighting");
    expect(themeSource).toContain("var(--syn-");
    const highlightRules = localCodeBlockHighlightRules as Array<Record<string, unknown>>;
    expect(highlightRules.length).toBeGreaterThanOrEqual(8);
    for (const entry of highlightRules) {
      if (typeof entry.color === "string") expect(entry.color).toMatch(/^var\(--(?:syn|lake)-[a-z0-9-]+\)$/);
      if (typeof entry.fontFamily === "string") expect(entry.fontFamily).toBe("var(--lake-font-family-mono)");
    }
    expect(highlightRules.some((entry) => entry.fontSize === "inherit")).toBe(true);
    expect(highlightRules.filter((entry) => typeof entry.color === "string" && entry.color.startsWith("var(--syn-")).length).toBeGreaterThanOrEqual(6);

    // 共享 theme.ts 既有导出保持原样（本任务只复用，不破坏源码模式高亮）。
    expect(sharedThemeSource).toContain("export const localMarkdownHighlighting = syntaxHighlighting(");
    expect(sharedThemeSource).toContain("color: \"var(--syn-keyword)\"");
    expect(sharedThemeSource).toContain("color: \"var(--syn-comment)\"");
  });
});
