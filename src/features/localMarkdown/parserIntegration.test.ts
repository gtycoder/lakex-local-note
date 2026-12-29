// @vitest-environment jsdom
/** 解析器接入回归：Callout 引用线、自定义任务、wikilink / 公式等新节点保护。 */
import { EditorSelection, EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { afterEach, describe, expect, it } from "vitest";
import { applyFormatCommand } from "./formatCommands";
import { livePreview } from "./livePreview";
import { localMarkdownSyntax } from "./parsing";

if (typeof Range !== "undefined" && typeof Range.prototype.getClientRects !== "function") {
  Range.prototype.getClientRects = function getClientRects() { return [] as unknown as DOMRectList; };
  Range.prototype.getBoundingClientRect = function getBoundingClientRect() {
    return { x: 0, y: 0, width: 0, height: 0, top: 0, right: 0, bottom: 0, left: 0, toJSON: () => ({}) } as DOMRect;
  };
}

let view: EditorView | null = null;
let host: HTMLDivElement | null = null;

afterEach(() => {
  view?.destroy();
  host?.remove();
  view = null;
  host = null;
  document.body.innerHTML = "";
});

async function makeView(doc: string, from = 0, to = from): Promise<EditorView> {
  host = document.createElement("div");
  document.body.appendChild(host);
  view = new EditorView({
    state: EditorState.create({
      doc,
      selection: EditorSelection.range(from, to),
      extensions: [localMarkdownSyntax.language, livePreview({ resolveImage: async () => null })],
    }),
    parent: host,
  });
  await new Promise((resolve) => setTimeout(resolve, 20));
  return view;
}

describe("解析器接入回归", () => {
  it("全选自自定义任务标记加粗，只加样式在正文上", async () => {
    const v = await makeView("- [/] 任务", 2, 8);
    applyFormatCommand(v, "bold", { sourceMode: false });
    expect(v.state.doc.toString()).toBe("- [/] **任务**");
  });

  it("wikilink 内选区加粗会包住整个链接，不把 ** 塞进别名", async () => {
    const v = await makeView("[[笔记|别名]]", 5, 7);
    applyFormatCommand(v, "bold", { sourceMode: false });
    expect(v.state.doc.toString()).toBe("**[[笔记|别名]]**");
  });

  it("公式内选区加粗会包住整个公式，不把 ** 塞进公式", async () => {
    const v = await makeView("$x^2$", 1, 2);
    applyFormatCommand(v, "bold", { sourceMode: false });
    expect(v.state.doc.toString()).toBe("**$x^2$**");
  });

  it("Callout 保留引用行样式", async () => {
    const v = await makeView("> [!tip] 标题\n> 正文");
    expect(v.contentDOM.textContent).toContain("[!tip]");
    expect(v.contentDOM.querySelectorAll(".cm-lp-quote").length).toBeGreaterThan(0);
  });
});
