/**
 * 内核品牌绿（Lake 固定工具栏最左边的「+」）护栏（260928）。
 *
 * 背景：260926 统一内核样式时把 --lakex-editor-color-theme 映射成了本项目的主题 accent，
 * 于是 Lake 固定工具栏那个绿加号也跟着主题变色了。用户要求保留内核绿 —— 它是 Lake 的亮眼标志、
 * 也是「正文由 lakex 内核渲染」的可见证据 ⇒ 只给**这一个图标**开了例外。
 *
 * 这里钉三条不变量，防止后人「顺手统一」把它改掉：
 *   1. 品牌绿取 Lake 原生 schema：浅色 #00B96B，深色 #2ED790；light/warm 不额外覆写；
 *   2. 例外规则只针对 .ne-ui-toolbar-insert-card 的图标，且必须用 :root 提特异性
 *      （内核那条是 0-5-0，且它的 <style> 注入在编辑器根、比我们更晚生效）；
 *   3. --lakex-editor-color-theme 本身仍映射 accent（链接/光标/选区/表格高亮要继续跟主题）。
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel: string) => readFileSync(path.join(SRC, rel), "utf8");
const KERNEL_THEME = read("styles/kernel-theme.css");
const BASE = read("styles/themes/base.css");
const DARK = read("styles/themes/dark.css");

describe("内核品牌绿：Lake 固定工具栏加号保持内核原生配色", () => {
  it("基础令牌 = 浅色 #00B96B，深色主题覆写为 #2ED790", () => {
    const baseValues = [...BASE.matchAll(/--lake-kernel-brand-green\s*:\s*([^;]+);/g)].map((m) => m[1].trim());
    expect(baseValues).toEqual(["#00b96b"]);
    const darkValues = [...DARK.matchAll(/--lake-kernel-brand-green\s*:\s*([^;]+);/g)].map((m) => m[1].trim());
    expect(darkValues).toEqual(["#2ed790"]);
    for (const theme of ["light", "warm"]) {
      expect(read(`styles/themes/${theme}.css`), theme + " 不该重复定义品牌绿").not.toContain("--lake-kernel-brand-green");
    }
  });

  it("例外只钉固定工具栏那个加号，且特异性高于内核规则", () => {
    expect(KERNEL_THEME).toMatch(/:root \.ne-ui-toolbar \.ne-toolbar-widget \.ne-ui-toolbar-insert-card \.ne-icon-t-insert-card\.ne-icon,[\s\S]{0,200}?color: var\(--lake-kernel-brand-green\)/);
    // 别把它拆成等特异性写法（同特异性下后注入的内核样式会赢）
    expect(KERNEL_THEME).not.toMatch(/(^|\n)\.ne-ui-toolbar \.ne-toolbar-widget \.ne-ui-toolbar-insert-card/);
  });

  it("主题适配仍作用于 --lakex-editor-color-theme（例外不外溢）", () => {
    expect(KERNEL_THEME).toMatch(/--lakex-editor-color-theme: var\(--lake-accent\)/);
    expect(KERNEL_THEME).not.toMatch(/--lakex-editor-color-theme:\s*var\(--lake-kernel-brand-green\)/);
  });
});

/**
 * 261218：小记编辑区（QuickNoteEditor / .quick-note-editor）的内核待办复选框已勾选态：
 * 内核 legacy 层用 --lakex-editor-color-theme（= --lake-accent，浅色 #3f5fa0 蓝）；
 * 这里只在 kit 层给 .quick-note-editor 作用域覆盖 border-color / background-color 为内核品牌绿，
 * 与 261218 预览（.quick-note-preview-task）一致。不动 --lakex-editor-color-theme，避免链接/选区/其它内核控件跟改；
 * 也不动普通文档编辑器（.lake-editor-tab）与 app 表单复选框。实时 computedStyle 实测 light #00b96b / dark #2ed790。
 */
describe("小记编辑区已勾选待办：对齐内核品牌绿（仅 .quick-note-editor）", () => {
  const KIT = read("styles/kit.css");
  const rule = /\.app-shell \.quick-note-editor \.ne-checkbox\.ne-checkbox-checked \.ne-checkbox-inner \{([^}]*)\}/.exec(KIT);

  it("kit 层只覆盖已勾选的 border-color/background-color 为品牌绿（不碰未勾选几何/勾号）", () => {
    expect(rule, "缺少 .quick-note-editor 的已勾选待办规则").not.toBeNull();
    const block = rule![1];
    expect(block).toContain("border-color: var(--lake-kernel-brand-green);");
    expect(block).toContain("background-color: var(--lake-kernel-brand-green);");
    // 不改几何（16px / 1px / 4px 是内核原样）；也不写颜色字面量，light/dark/warm 全走 token。
    expect(block).not.toMatch(/(?:^|[;\s])(?:width|height|border-width|border-radius)\s*:/);
    expect(block).not.toMatch(/#[0-9a-f]{3,8}|rgba?\(/i);
    // 不把 --lakex-editor-color-theme 全局改绿（内核链接/选区/其它控件仍跟主题 accent）。
    expect(KERNEL_THEME).not.toMatch(/--lakex-editor-color-theme:\s*var\(--lake-kernel-brand-green\)/);
  });

  it("只作用于 .quick-note-editor：普通文档编辑器与 app 表单不跟改；261218 预览规则保留", () => {
    const qualified = KIT.match(/^\.app-shell[^{]*\.ne-checkbox[^{]*\{/gm) ?? [];
    expect(qualified.length).toBeGreaterThan(0);
    for (const selector of qualified) expect(selector).toContain(".quick-note-editor");
    // 预览的 261218 规则仍在（没有在加编辑态时被顺手动掉）。
    expect(KIT).toMatch(/\.app-shell \.quick-note-preview-task input\[type="checkbox"\]:not\(\.bt-keep-native\):checked \{[^}]*--lake-kernel-brand-green/);
  });
});
