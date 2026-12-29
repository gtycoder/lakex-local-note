// @vitest-environment jsdom
/** 本地 Markdown 格式命令（261228）：选区包裹、标题、列表、链接、表格及源码表格增删行列。 */
import { EditorSelection, EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { history } from "@codemirror/commands";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { analyzeInlineMarkdown } from "./inlineStyles";
import { afterEach, describe, expect, it } from "vitest";
import { applyFormatCommand } from "./formatCommands";

// jsdom 没有 Range.getClientRects；带 Markdown 语言扩展时 CodeMirror 会做字符宽度测量。
if (typeof Range !== "undefined" && typeof Range.prototype.getClientRects !== "function") {
  Range.prototype.getClientRects = function getClientRects() {
    return [] as unknown as DOMRectList;
  };
  Range.prototype.getBoundingClientRect = function getBoundingClientRect() {
    return { x: 0, y: 0, width: 0, height: 0, top: 0, right: 0, bottom: 0, left: 0, toJSON: () => ({}) } as DOMRect;
  };
}

let view: EditorView | null = null;
let host: HTMLDivElement | null = null;

function makeView(doc: string, from = doc.length, to = from): EditorView {
  host = document.createElement("div");
  document.body.appendChild(host);
  view = new EditorView({
    state: EditorState.create({
      doc,
      selection: EditorSelection.range(from, to),
      extensions: [markdown({ base: markdownLanguage }), history()],
    }),
    parent: host,
  });
  return view;
}

function text(v: EditorView): string { return v.state.doc.toString(); }
function putCursor(v: EditorView, pos: number): void {
  v.dispatch({ selection: EditorSelection.cursor(pos) });
}

afterEach(() => {
  view?.destroy();
  host?.remove();
  view = null;
  host = null;
});

describe("applyFormatCommand（261228）", () => {
  it("加粗/斜体/删除线包裹选区；再次应用取消包裹", () => {
    const v = makeView("hello", 0, 5);
    applyFormatCommand(v, "bold", { sourceMode: true });
    expect(text(v)).toBe("**hello**");
    v.dispatch({ selection: EditorSelection.range(2, 7) });
    applyFormatCommand(v, "bold", { sourceMode: true });
    expect(text(v)).toBe("hello");
    v.dispatch({ selection: EditorSelection.range(0, 5) });
    applyFormatCommand(v, "italic", { sourceMode: true });
    expect(text(v)).toBe("*hello*");
  });

  it("标题/段落/引用/列表/待办可切换且多行前缀正确", () => {
    const v = makeView("a\nb");
    v.dispatch({ selection: EditorSelection.range(0, 3) });
    applyFormatCommand(v, "h2", { sourceMode: true });
    expect(text(v)).toBe("## a\n## b");
    applyFormatCommand(v, "h1", { sourceMode: true });
    expect(text(v)).toBe("# a\n# b");
    applyFormatCommand(v, "paragraph", { sourceMode: true });
    expect(text(v)).toBe("a\nb");
    applyFormatCommand(v, "quote", { sourceMode: true });
    expect(text(v)).toBe("> a\n> b");
    applyFormatCommand(v, "todo", { sourceMode: true });
    expect(text(v)).toBe("- [ ] > a\n- [ ] > b");
  });

  it("链接/分隔线/表格插入在原光标处生成 Markdown", () => {
    let v = makeView("hello");
    putCursor(v, 5);
    applyFormatCommand(v, "link", { sourceMode: true });
    expect(text(v)).toContain("[链接文字](url)");
    view!.destroy(); host!.remove();
    v = makeView("");
    applyFormatCommand(v, "tableInsert", { sourceMode: true });
    expect(text(v)).toContain("| 列 1 | 列 2 | 列 3 |");
    expect(text(v)).toContain("| --- | --- | --- |");
  });

  it("源码模式表格：下方插行、右侧插列、删除行", () => {
    const doc = ["| A | B |", "| --- | --- |", "| 1 | 2 |"].join("\n");
    const row2 = doc.split("\n")[2];
    const start = doc.indexOf(row2) + 2;
    const v = makeView(doc, start);
    applyFormatCommand(v, "tableRowBelow", { sourceMode: true });
    expect(text(v).split("\n")).toHaveLength(4);
    expect(text(v).split("\n")[3]).toBe("|  |  |");
    const v2 = makeView(text(v), start);
    applyFormatCommand(v2, "tableColRight", { sourceMode: true });
    expect(text(v2).split("\n")[0]).toBe("| A |  | B |");
    expect(text(v2).split("\n")[2]).toBe("| 1 |  | 2 |");
    applyFormatCommand(v2, "tableDelete", { sourceMode: true });
    expect(text(v2)).toBe("");
  });

  it("无表格上下文时表格命令不破坏文档；撤销/重做可用", () => {
    const v = makeView("plain text");
    applyFormatCommand(v, "tableRowBelow", { sourceMode: true });
    expect(text(v)).toBe("plain text");
    v.dispatch({ selection: EditorSelection.range(0, 5) });
    applyFormatCommand(v, "bold", { sourceMode: true });
    applyFormatCommand(v, "undo", { sourceMode: true });
    expect(text(v)).toBe("plain text");
    applyFormatCommand(v, "redo", { sourceMode: true });
    expect(text(v)).toBe("**plain** text");
  });
});

describe("行内样式引擎接入 formatCommands（261229）", () => {
  it("连续加粗→斜体→删除线：三层嵌套正确，逐步撤销回原文", () => {
    const v = makeView("hello world", 6, 11);
    applyFormatCommand(v, "bold", { sourceMode: false });
    expect(text(v)).toBe("hello **world**");
    applyFormatCommand(v, "italic", { sourceMode: false });
    applyFormatCommand(v, "strike", { sourceMode: false });
    expect(text(v)).toBe("hello ***~~world~~***");
    expect(v.state.selection.main.from).toBe(11);
    expect(v.state.selection.main.to).toBe(16);
    applyFormatCommand(v, "undo", { sourceMode: false });
    applyFormatCommand(v, "undo", { sourceMode: false });
    applyFormatCommand(v, "undo", { sourceMode: false });
    expect(text(v)).toBe("hello world");
  });

  it("已有粗体上点斜体：嵌入 *** 而不是拆掉星号（原 toggleInline 的回归）", () => {
    const v = makeView("**abcdef**", 2, 8);
    applyFormatCommand(v, "italic", { sourceMode: false });
    expect(text(v)).toBe("***abcdef***");
    expect(v.state.doc.toString().includes("****")).toBe(false);
    applyFormatCommand(v, "italic", { sourceMode: false });
    expect(text(v)).toBe("**abcdef**");
    applyFormatCommand(v, "bold", { sourceMode: false });
    expect(text(v)).toBe("abcdef");
  });

  it("部分选区取消粗体：只拆选中的内容，选区保持在可见文字上", () => {
    const v = makeView("**hello world**", 8, 13);
    applyFormatCommand(v, "bold", { sourceMode: false });
    expect(text(v)).toBe("**hello** world");
    expect(v.state.selection.main.from).toBe(10);
    expect(v.state.selection.main.to).toBe(15);
    expect(v.state.doc.sliceString(v.state.selection.main.from, v.state.selection.main.to)).toBe("world");
  });

  it("嵌套里取消外层粗体：外层拆开、斜体保留（动图同型场景）", () => {
    const v = makeView("**bold *italic* bold**", 8, 14);
    applyFormatCommand(v, "bold", { sourceMode: false });
    expect(text(v)).toBe("**bold** *italic* **bold**");
    const analysis = analyzeInlineMarkdown(text(v));
    expect(analysis.units.filter((u) => u.styles.has("bold")).map((u) => u.text).join("")).toBe("boldbold");
    expect(analysis.units.filter((u) => u.styles.has("italic")).map((u) => u.text).join("")).toBe("italic");
  });

  it("空光标插入空标记对，再点一次删除；删除选区内的代码 no-op", () => {
    const v = makeView("hello world", 5, 5);
    applyFormatCommand(v, "bold", { sourceMode: false });
    expect(text(v)).toBe("hello**** world");
    expect(v.state.selection.main.head).toBe(7);
    applyFormatCommand(v, "bold", { sourceMode: false });
    expect(text(v)).toBe("hello world");
    expect(v.state.selection.main.head).toBe(5);

    const v2 = makeView("run " + String.fromCharCode(96) + "npm test" + String.fromCharCode(96) + " now", 5, 13);
    applyFormatCommand(v2, "bold", { sourceMode: false });
    expect(text(v2)).toBe("run " + String.fromCharCode(96) + "npm test" + String.fromCharCode(96) + " now");
  });

  it("反向选区（anchor > head）切换后方向与可见选区保持", () => {
    const v = makeView("hello world", 6, 11);
    v.dispatch({ selection: EditorSelection.range(11, 6) });
    applyFormatCommand(v, "bold", { sourceMode: false });
    expect(text(v)).toBe("hello **world**");
    expect(v.state.selection.main.anchor).toBe(13);
    expect(v.state.selection.main.head).toBe(8);
    expect(v.state.selection.main.from).toBe(8);
    expect(v.state.selection.main.to).toBe(13);
  });

  it("整段含链接与行内代码加粗：链接/代码结构保持", () => {
    const source = "See [docs](https://x.test) and " + String.fromCharCode(96) + "npm i" + String.fromCharCode(96) + " now";
    const v = makeView(source, 0, source.length);
    applyFormatCommand(v, "bold", { sourceMode: false });
    expect(text(v)).toBe("**" + source + "**");
    const analysis = analyzeInlineMarkdown(text(v));
    expect(analysis.links).toHaveLength(1);
    expect(analysis.atoms.filter((a) => a.type === "code")).toHaveLength(1);
  });
});
