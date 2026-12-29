// @vitest-environment jsdom
/**
 * 261229 端到端：行内样式引擎 + formatCommands + livePreview。
 * 验证工具栏命令切换后：文档语义正确、渲染态不露 Markdown 源码标记、内外层样式类同时保留。
 */
import { EditorSelection, EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { history } from "@codemirror/commands";
import { afterEach, describe, expect, it } from "vitest";
import { applyFormatCommand } from "./formatCommands";
import { analyzeInlineMarkdown } from "./inlineStyles";
import { livePreview } from "./livePreview";

const BT = String.fromCharCode(96);

// jsdom 没有 Range.getClientRects；CodeMirror 测量字符宽度时会因此抛错并留下临时测量节点。
if (typeof Range !== "undefined" && typeof Range.prototype.getClientRects !== "function") {
  Range.prototype.getClientRects = function getClientRects() {
    return [] as unknown as DOMRectList;
  };
  Range.prototype.getBoundingClientRect = function getBoundingClientRect() {
    return { x: 0, y: 0, width: 0, height: 0, top: 0, right: 0, bottom: 0, left: 0, toJSON: () => ({}) } as DOMRect;
  };
}

let host: HTMLDivElement | null = null;
let view: EditorView | null = null;

async function makeView(doc: string, from = 0, to = from): Promise<EditorView> {
  host = document.createElement("div");
  document.body.appendChild(host);
  view = new EditorView({
    state: EditorState.create({
      doc,
      selection: EditorSelection.range(from, to),
      extensions: [markdown({ base: markdownLanguage }), history(), livePreview({ resolveImage: async () => null })],
    }),
    parent: host,
  });
  await new Promise((resolve) => setTimeout(resolve, 10));
  return view;
}

async function flush(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 10));
}

function format(command: Parameters<typeof applyFormatCommand>[1]): void {
  applyFormatCommand(view!, command, { sourceMode: false });
}

afterEach(() => {
  view?.destroy();
  host?.remove();
  view = null;
  host = null;
  document.body.innerHTML = "";
});

describe("本地 Markdown：格式命令 + 实时预览端到端（261229）", () => {
  it("连续 B → I → S：生成三层嵌套、渲染不露标记、可逐步撤销", async () => {
    const v = await makeView("hello world", 6, 11);
    format("bold");
    expect(v.state.doc.toString()).toBe("hello **world**");
    format("italic");
    format("strike");
    const doc = v.state.doc.toString();
    expect(doc).toBe("hello ***~~world~~***");
    await flush();
    const dom = v.contentDOM;
    expect(dom.textContent).toBe("hello world");
    expect(dom.querySelector(".cm-lp-strong")).not.toBeNull();
    expect(dom.querySelector(".cm-lp-em")).not.toBeNull();
    expect(dom.querySelector(".cm-lp-strike")).not.toBeNull();
    expect(dom.textContent).not.toContain("*");
    expect(dom.textContent).not.toContain("~");
    // 连续撤销三步回到原文（input.format 不跟普通输入合并）
    format("undo");
    format("undo");
    format("undo");
    expect(v.state.doc.toString()).toBe("hello world");
  });

  it("交叉选择加粗：扩展到其它样式后渲染仍正确（*ab*cd 选中 bcd）", async () => {
    const v = await makeView("*ab*cd", 2, 6);
    format("bold");
    expect(v.state.doc.toString()).toBe("***ab*cd**");
    await flush();
    expect(v.contentDOM.textContent).toBe("abcd");
    expect(v.contentDOM.querySelector(".cm-lp-strong")).not.toBeNull();
    expect(v.contentDOM.querySelector(".cm-lp-em")).not.toBeNull();
    expect(v.contentDOM.textContent).not.toContain("*");
  });

  it("取消嵌套里的粗体：外层拆开、斜体保留（GIF 同型场景）", async () => {
    const v = await makeView("**bold *italic* bold**", 8, 14);
    format("bold");
    expect(v.state.doc.toString()).toBe("**bold** *italic* **bold**");
    await flush();
    expect(v.contentDOM.textContent).toBe("bold italic bold");
    expect(v.contentDOM.querySelectorAll(".cm-lp-strong").length).toBeGreaterThanOrEqual(2);
    expect(v.contentDOM.querySelector(".cm-lp-em")).not.toBeNull();
    expect(v.contentDOM.textContent).not.toContain("*");
  });

  it("整段加粗包住链接与行内代码：渲染后链接/代码仍生效且无标记泄漏", async () => {
    const source = "See [docs](https://x.test) and " + BT + "npm i" + BT + " now";
    const v = await makeView(source, 0, source.length);
    format("bold");
    expect(v.state.doc.toString()).toBe("**" + source + "**");
    await flush();
    const dom = v.contentDOM;
    expect(dom.textContent).toBe("See docs and npm i now");
    expect(dom.querySelector(".cm-lp-strong .cm-lp-link")?.textContent).toBe("docs");
    expect(dom.querySelector(".cm-lp-strong .cm-lp-code-inline")?.textContent).toBe("npm i");
    expect(dom.textContent).not.toContain("**");
    expect(dom.textContent).not.toContain("[");
    expect(dom.textContent).not.toContain(BT);
  });

  it("链接文字内加粗：URL 不显示、链接与粗体同时保留", async () => {
    const v = await makeView("[docs](https://x.test)", 1, 5);
    format("bold");
    expect(v.state.doc.toString()).toBe("[**docs**](https://x.test)");
    await flush();
    expect(v.contentDOM.textContent).toBe("docs");
    expect(v.contentDOM.querySelector(".cm-lp-link .cm-lp-strong")?.textContent).toBe("docs");
    expect(v.contentDOM.textContent).not.toContain("docs(");
  });

  it("行内代码命令：整段选区生成代码 span，渲染为行内代码", async () => {
    const v = await makeView("run tests now", 4, 13);
    format("inlineCode");
    expect(v.state.doc.toString()).toBe("run " + BT + "tests now" + BT);
    await flush();
    expect(v.contentDOM.textContent).toBe("run tests now");
    expect(v.contentDOM.querySelector(".cm-lp-code-inline")?.textContent).toBe("tests now");
    expect(v.contentDOM.textContent).not.toContain(BT);
  });

  it("空光标点加粗：输入后实时预览正常渲染为粗体（C10 端到端）", async () => {
    const v = await makeView("hello world", 5, 5);
    format("bold");
    expect(v.state.doc.toString()).toBe("hello**** world");
    const pos = v.state.selection.main.head;
    expect(pos).toBe(7);
    v.dispatch({ changes: { from: pos, insert: "x" }, selection: { anchor: pos + 1 } });
    expect(v.state.doc.toString()).toBe("hello**x** world");
    await flush();
    expect(v.contentDOM.textContent).toBe("hellox world");
    expect(v.contentDOM.querySelector(".cm-lp-strong")?.textContent).toBe("x");
    expect(v.contentDOM.textContent).not.toContain("*");
  });

  it("引擎产出语料在渲染态都不漏标记", async () => {
    const cases: Array<[string, string]> = [
      ["***~~abc~~***", "abc"],
      ["***ab*cd**", "abcd"],
      ["**a " + BT + "b" + BT + " c**", "a b c"],
      ["**a *b* c**", "a b c"],
      ["**你好**世界", "你好世界"],
      ["~~a~~ **b** " + BT + "c" + BT, "a b c"],
      ["**bold** *italic* **bold**", "bold italic bold"],
      ["[**docs**](https://x.test)", "docs"],
    ];
    for (const [doc, expectedText] of cases) {
      const v = await makeView(doc);
      await flush();
      expect(v.contentDOM.textContent, doc).toBe(expectedText);
      expect(v.contentDOM.textContent, doc).not.toMatch(/[*~]|\[/);
      const analysis = analyzeInlineMarkdown(doc);
      expect(analysis.units.length, doc).toBeGreaterThan(0);
      v.destroy();
      host?.remove();
      view = null;
      host = null;
    }
  });

  it("渲染态执行命令后源文档仍是合法 Markdown（可再次解析）", async () => {
    const v = await makeView("**a *b* c**", 5, 6);
    format("bold");
    const doc = v.state.doc.toString();
    expect(doc).toBe("**a** *b* **c**");
    const analysis = analyzeInlineMarkdown(doc);
    expect(analysis.units.filter((u) => u.styles.has("bold")).map((u) => u.text).join("")).toBe("ac");
    await flush();
    expect(v.contentDOM.textContent).toBe("a b c");
  });
});
