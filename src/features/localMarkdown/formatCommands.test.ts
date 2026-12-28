// @vitest-environment jsdom
/** 本地 Markdown 格式命令（261228）：选区包裹、标题、列表、链接、表格及源码表格增删行列。 */
import { EditorSelection, EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { history } from "@codemirror/commands";
import { afterEach, describe, expect, it } from "vitest";
import { applyFormatCommand } from "./formatCommands";

let view: EditorView | null = null;
let host: HTMLDivElement | null = null;

function makeView(doc: string, from = doc.length, to = from): EditorView {
  host = document.createElement("div");
  document.body.appendChild(host);
  view = new EditorView({
    state: EditorState.create({ doc, selection: EditorSelection.range(from, to), extensions: [history()] }),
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
