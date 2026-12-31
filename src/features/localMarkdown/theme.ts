// Adapted from MDnotes v0.4.3 (web/src/editor/theme.ts), MIT License, Copyright (c) 2026 liqiang.
// Source: https://gitee.com/lq-588/mdnotes — mapped to LakexLocalNote design tokens.
import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { EditorView } from "@codemirror/view";
import { tags as t } from "@lezer/highlight";

export const localMarkdownEditorTheme = EditorView.theme({
  "&": { height: "100%", fontSize: "var(--lake-font-size-body)", color: "var(--text)", backgroundColor: "var(--editor-bg)" },
  ".cm-scroller": { fontFamily: "var(--lake-font-family)", lineHeight: "var(--lake-line-height-reading)", overflow: "auto" },
  ".cm-content": {
    maxWidth: "880px",
    margin: "0 auto",
    padding: "32px 40px 160px",
    caretColor: "var(--lake-accent)",
  },
  ".cm-line": { padding: "0 2px" },
  "&.cm-focused": { outline: "none" },
  ".cm-cursor, .cm-dropCursor": { borderLeftColor: "var(--lake-accent)", borderLeftWidth: "2px" },
  "&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection": {
    backgroundColor: "var(--selection)",
  },
  ".cm-selectionMatch": { backgroundColor: "var(--selection-match)" },
  ".cm-matchingBracket": { backgroundColor: "var(--selection-match)", outline: "1px solid var(--lake-accent)" },
  ".cm-placeholder": { color: "var(--lake-text-4)" },
  "&.cm-focused .cm-matchingBracket": { backgroundColor: "var(--selection-match)" },
});

export const localMarkdownHighlighting = syntaxHighlighting(
  HighlightStyle.define([
    { tag: [t.keyword, t.operatorKeyword, t.modifier, t.controlKeyword, t.definitionKeyword], color: "var(--syn-keyword)" },
    { tag: [t.string, t.special(t.string), t.regexp, t.character], color: "var(--syn-string)" },
    { tag: [t.number, t.bool, t.null, t.integer, t.float], color: "var(--syn-number)" },
    { tag: [t.comment, t.lineComment, t.blockComment, t.docComment], color: "var(--syn-comment)", fontStyle: "italic" },
    { tag: [t.function(t.variableName), t.function(t.propertyName), t.function(t.definition(t.variableName))], color: "var(--syn-function)" },
    { tag: [t.typeName, t.className, t.definition(t.typeName), t.namespace], color: "var(--syn-type)" },
    { tag: [t.tagName, t.angleBracket], color: "var(--syn-keyword)" },
    { tag: [t.propertyName, t.attributeName, t.definition(t.propertyName)], color: "var(--syn-property)" },
    { tag: [t.variableName, t.definition(t.variableName)], color: "var(--syn-variable)" },
    { tag: t.operator, color: "var(--syn-operator)" },
    { tag: [t.meta, t.annotation, t.processingInstruction], color: "var(--syn-comment)" },
    { tag: t.link, color: "var(--syn-link)", textDecoration: "underline" },
    { tag: t.url, color: "var(--syn-link)" },
    { tag: t.emphasis, fontStyle: "italic" },
    { tag: t.strong, fontWeight: "700" },
    { tag: t.strikethrough, textDecoration: "line-through" },
    // 261231 与 Lakex 对齐：源码模式正文走 MiSans（.cm-scroller），代码 token 恢复 JetBrains Mono，字号仍收 0.92em。
    { tag: t.monospace, fontFamily: "var(--lake-font-family-mono)", fontSize: "0.92em" },
    { tag: t.quote, color: "var(--lake-text-2)" },
    { tag: t.heading, fontWeight: "700" },
  ]),
);
