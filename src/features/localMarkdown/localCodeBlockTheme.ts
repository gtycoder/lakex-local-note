/**
 * 本地 Markdown 代码块（Crepe CodeMirror）浅色主题（261231）。
 *
 * 背景：Crepe 默认给代码块挂 oneDark（深色代码区），与 Lakex 浅色页面割裂；用户在 261231 反馈
 * 「md 代码块好像有点问题，可以模仿 lakex 的样式来做」。Lakex 代码块（vendor/lakex-doc-react 的
 * .ne-codeblock[theme='Github Light'|'default']）是浅色卡片：浅灰 38px 头部、浅色代码区、等宽正文、弱化行号。
 *
 * 分工：
 * - 本文件只换代码区内部（CodeMirror 根元素 .cm-editor）：背景 / 字体 / 行号 / 选区 / 当前行 / 搜索面板；
 *   语法高亮复用 theme.ts 的 localMarkdownHighlighting（--syn-* 浅色色板），不引入 oneDark；
 * - 卡片外框、38px 头部、语言弹层在 localMarkdownCodeBlock.css；
 * - 接入（lead 接线）：Crepe featureConfigs 的 [Crepe.Feature.CodeMirror]: { theme: localCodeBlockTheme }。
 * 不写颜色字面量：颜色只走 --lake-* / --syn-*，随主题/皮肤联动。
 */
import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import type { Extension } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { tags as t } from "@lezer/highlight";
import { localMarkdownHighlighting } from "./theme";

/**
 * 代码区内部（.cm-editor）样式规格。导出供样式护栏测试直接断言；运行期由 EditorView.theme 编译。
 * - 背景透明：卡片底色由 localMarkdownCodeBlock.css 的 .milkdown-code-block 承担，矩形底不会盖住卡片圆角；
 * - 等宽正文：JetBrains Mono 500 / 14px / 1.5（对齐 Lakex 代码区 14px + 1.45 行高；字号/字重走令牌）；
 *   content 内边距 / 行左右内边距取本仓 --lake-space-* 令牌（12/16px），为本地折中而非 Lakex 原值；
 * - 行号：弱化色 --lake-text-4 + 400 字重（Lakex Github Light 行号 #8e9499 的令牌近似）；
 * - 选区 / 光标 / 当前行 / 搜索面板全部接浅色令牌，不落回 oneDark 或浏览器默认深色。
 */
export const localCodeBlockViewThemeSpec = {
  "&": {
    backgroundColor: "transparent",
    color: "var(--lake-text-1)",
  },
  ".cm-scroller": {
    fontFamily: "var(--lake-font-family-mono)",
    fontSize: "var(--lake-font-size-body)",
    fontWeight: "var(--lake-font-weight-medium)",
    lineHeight: "var(--lake-line-height-snug)",
    overflow: "auto",
  },
  ".cm-content": {
    padding: "var(--lake-space-lg) 0",
    caretColor: "var(--lake-accent)",
  },
  ".cm-line": {
    padding: "0 var(--lake-space-xl) 0 0",
  },
  ".cm-gutters": {
    paddingLeft: "var(--lake-space-lg)",
    backgroundColor: "transparent",
    border: "none",
    color: "var(--lake-text-4)",
  },
  ".cm-lineNumbers .cm-gutterElement": {
    minWidth: "var(--lake-space-xxl)",
    padding: "0 var(--lake-space-md) 0 0",
    color: "var(--lake-text-4)",
    fontWeight: "var(--lake-font-weight-regular)",
  },
  // Lakex 代码块没有折叠箭头；Crepe basicSetup 带的 foldGutter 收起（仅隐藏视觉，键盘折叠能力仍在），
  // 否则行号与代码之间会夹一枚箭头，破坏 Lakex 的干净等宽排版。
  // 不能用 display:none：CodeMirror baseTheme 对 .cm-gutter 写了 display:flex !important。
  ".cm-foldGutter": {
    width: "0",
    minWidth: "0",
    overflow: "hidden",
  },
  ".cm-foldGutter .cm-gutterElement": {
    width: "0",
    padding: "0",
  },
  ".cm-activeLine": {
    backgroundColor: "var(--lake-bg-subtle)",
  },
  ".cm-activeLineGutter": {
    backgroundColor: "transparent",
    color: "var(--lake-text-3)",
  },
  "&:not(.cm-focused) .cm-activeLine, &:not(.cm-focused) .cm-activeLineGutter": {
    backgroundColor: "transparent",
  },
  "&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection": {
    backgroundColor: "var(--lake-bg-selected)",
  },
  ".cm-selectionMatch": {
    backgroundColor: "var(--lake-bg-selected-hover)",
  },
  ".cm-searchMatch": {
    backgroundColor: "var(--lake-bg-selected-hover)",
  },
  ".cm-matchingBracket, &.cm-focused .cm-matchingBracket": {
    backgroundColor: "var(--lake-bg-selected)",
    outline: "1px solid var(--lake-border-strong)",
  },
  ".cm-cursor, .cm-dropCursor": {
    borderLeftColor: "var(--lake-accent)",
  },
  ".cm-panel.cm-search": {
    backgroundColor: "var(--lake-bg-subtle)",
    borderTop: "0.5px solid var(--lake-border-1)",
    color: "var(--lake-text-1)",
    fontFamily: "var(--lake-font-family)",
  },
  ".cm-panel.cm-search .cm-textfield": {
    backgroundColor: "var(--lake-bg-canvas)",
    border: "0.5px solid var(--lake-border-1)",
    borderRadius: "var(--lake-radius-2xs)",
    color: "var(--lake-text-1)",
  },
  ".cm-panel.cm-search .cm-button": {
    backgroundColor: "var(--lake-bg-block)",
    backgroundImage: "none",
    border: "0.5px solid var(--lake-border-1)",
    borderRadius: "var(--lake-radius-2xs)",
    color: "var(--lake-text-2)",
  },
  ".cm-panel.cm-search .cm-button:hover": {
    backgroundColor: "var(--lake-bg-hover)",
    color: "var(--lake-text-1)",
  },
} satisfies Record<string, Record<string, string>>;

/**
 * 代码 token 补充规则：keyword / string / number / comment / function / type / property / variable /
 * operator / link 等主标签由 theme.ts 的 localMarkdownHighlighting 覆盖（同属 --syn-* 浅色色板）；
 * 这里只补代码语言常见、但共享表未覆盖的标签，并把 monospace 在代码区收回 inherit（避免 0.92em 缩小）。
 * 颜色同样只走 --syn-* / --lake-*；导出供护栏测试直接断言。
 */
export const localCodeBlockHighlightRules = [
  { tag: t.monospace, fontFamily: "var(--lake-font-family-mono)", fontSize: "inherit" },
  { tag: [t.atom], color: "var(--syn-number)" },
  { tag: [t.constant(t.variableName), t.constant(t.propertyName)], color: "var(--syn-number)" },
  { tag: [t.attributeValue, t.escape], color: "var(--syn-string)" },
  { tag: [t.labelName], color: "var(--syn-property)" },
  { tag: [t.color], color: "var(--syn-number)" },
  { tag: [t.macroName], color: "var(--syn-function)" },
  { tag: [t.standard(t.variableName), t.local(t.variableName), t.special(t.variableName)], color: "var(--syn-variable)" },
  { tag: [t.bracket, t.squareBracket, t.paren, t.brace, t.angleBracket, t.punctuation, t.separator], color: "var(--syn-operator)" },
  { tag: [t.invalid], color: "var(--lake-status-error)" },
];

export const localCodeBlockEditorTheme: Extension = EditorView.theme(localCodeBlockViewThemeSpec);
export const localCodeBlockHighlighting: Extension = syntaxHighlighting(HighlightStyle.define(localCodeBlockHighlightRules));

/**
 * 接入点：featureConfigs[Crepe.Feature.CodeMirror].theme = localCodeBlockTheme。
 * 顺序 = 代码区视窗主题 → 共享 --syn-* 高亮 → 代码补充高亮（后者在同名属性上覆盖前者，例如 monospace 字号）。
 */
export const localCodeBlockTheme: Extension = [
  localCodeBlockEditorTheme,
  localMarkdownHighlighting,
  localCodeBlockHighlighting,
];
