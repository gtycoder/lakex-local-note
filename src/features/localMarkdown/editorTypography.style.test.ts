/** 本地 Markdown 编辑器排版护栏（261230）：
 *  ① 渲染态正文行高 / 段距对齐 Lakex 默认（1.85 行高 + 约 8px 段距），不得被 Crepe 自带的
 *     `p { line-height: 1.5; padding: 4px 0 }` 或全局 legacy antd reset 的 `p/ul/ol { margin-bottom: 1em }` 覆盖；
 *  ② 顶部文件名栏 / Lakex 工具栏高度对齐 Lakex 面包屑（26px）与桌面文档工具栏（30px）；
 *  ③ 字体（261231 用户定稿，纠正上一轮全 MiSans）：与 Lakex 对齐——正文 MiSans weight 500；行内代码 / 代码块
 *     JetBrains Mono 500（全局 font-overrides + Crepe --crepe-font-code）；源码正文 MiSans 500、代码 token 等宽；
 *     KaTeX 保留 KaTeX_* 功能性字体，不在 MD 作用域覆盖。
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync(new URL("./localMarkdown.css", import.meta.url), "utf8");
const theme = readFileSync(new URL("./theme.ts", import.meta.url), "utf8");
const block = (selector: string): string => {
  const start = css.indexOf(selector + " {");
  expect(start, `missing rule: ${selector}`).toBeGreaterThanOrEqual(0);
  return css.slice(start, css.indexOf("}", start) + 1);
};

describe("本地 Markdown 编辑器排版", () => {
  it("渲染态正文 / 段落 / 列表间距对齐 Lakex 默认（1.85 行高 + 8px 段距）", () => {
    const pm = block(".mdstudio-wysiwyg .milkdown .ProseMirror");
    expect(pm).toContain("font-family: var(--lake-font-family)");
    expect(pm).toContain("font-weight: var(--lake-font-weight-medium)");
    expect(pm).toContain("line-height: var(--lake-line-height-reading)");
    expect(pm).toContain("letter-spacing: 0.012em");
    const p = block(".mdstudio-wysiwyg .milkdown .ProseMirror p");
    expect(p).toContain("margin: 0 0 var(--lake-space-md)");
    expect(p).toContain("padding: 0");
    expect(p).toContain("font-size: inherit");
    expect(p).toContain("line-height: inherit");
    expect(css).toContain(".mdstudio-wysiwyg .milkdown .ProseMirror .milkdown-list-item-block li p { margin: 0; padding: 0; }");
    expect(css).toContain(".mdstudio-wysiwyg .milkdown .ProseMirror .milkdown-list-item-block li .label-wrapper { height: 1.85em; padding: 0; }");
  });

  it("标题字号 / 行高 / 上下距对齐 Lakex 默认", () => {
    expect(css).toContain(".mdstudio-wysiwyg .milkdown .ProseMirror h1 { font-size: 1.85em; line-height: 36px; margin: 26px 0 10px; }");
    expect(css).toContain(".mdstudio-wysiwyg .milkdown .ProseMirror h2 { font-size: var(--lake-font-size-h1); line-height: 32px; margin: 32px 0 14px; }");
    expect(css).toContain(".mdstudio-wysiwyg .milkdown .ProseMirror h6 { font-size: var(--lake-font-size-bodyMd); line-height: 24px; margin: 8px 0 5px; color: var(--lake-text-2); }");
  });

  it("顶部文件名栏 / Lakex 工具栏高度对齐 Lakex（26px 面包屑 / 30px 工具栏）", () => {
    const topbar = block(".mdstudio-topbar");
    expect(topbar).toContain("height: var(--breadcrumb-height)");
    expect(topbar).toContain("min-height: var(--breadcrumb-height)");
    expect(topbar).toContain("padding: 0 var(--lake-space-lg)");
    expect(block(".mdstudio-lakex-toolbar")).toContain("height: var(--editor-toolbar-height)");
    expect(css).toContain(".mdstudio-lakex-toolbar .ant-dropdown-trigger,\n.mdstudio-lakex-toolbar .ne-ui-toolbar-color-button { height: 26px; }");
  });

  it("字体与 Lakex 对齐：正文 MiSans 500；行内代码 / 代码块恢复 JetBrains Mono；KaTeX 不覆盖", () => {
    expect(css).toContain("--crepe-font-code: var(--lake-font-family-mono);");
    expect(css).not.toContain("--crepe-font-code: var(--lake-font-family);");
    expect(css).toContain(".mdstudio-insert-menu .ne-menu-item-container-key { font-family: var(--lake-font-family-mono); }");
    // 上一轮把代码 / 源码收成 MiSans 的规则已撤；等宽由全局 font-overrides + Crepe 变量 + theme.ts 接管。
    expect(css).not.toContain(".mdstudio-wysiwyg .milkdown .ProseMirror code,");
    expect(css).not.toContain(".mdstudio-wysiwyg .milkdown .milkdown-code-block .cm-line,");
    expect(theme).toContain('".cm-scroller": { fontFamily: "var(--lake-font-family)"');
    expect(theme).toContain('{ tag: t.monospace, fontFamily: "var(--lake-font-family-mono)", fontSize: "0.92em" }');
    // KaTeX 数学字形是 Lakex 同款功能性字体，不在 MD 作用域覆盖。
    expect(css).not.toContain(".katex");
    expect(theme).not.toContain("KaTeX");
  });

  it("源码模式正文 MiSans 500；代码 token 仍由 t.monospace 走 JetBrains Mono", () => {
    expect(css).toContain(".mdstudio-source-editor .cm-editor,\n.mdstudio-source-editor .cm-content { font-family: var(--lake-font-family); font-weight: var(--lake-font-weight-medium); }");
  });
});
