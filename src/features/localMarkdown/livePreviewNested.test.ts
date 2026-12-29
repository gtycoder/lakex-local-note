// @vitest-environment jsdom
/** 261229 回归：嵌套/相邻行内样式不能在渲染态漏出 Markdown 源码标记，且内外层样式要同时保留。 */
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { afterEach, describe, expect, it } from "vitest";
import { livePreview } from "./livePreview";

let host: HTMLDivElement | null = null;
let view: EditorView | null = null;

async function renderDoc(doc: string): Promise<HTMLElement> {
  host = document.createElement("div");
  document.body.appendChild(host);
  view = new EditorView({
    state: EditorState.create({ doc, extensions: [markdown({ base: markdownLanguage }), livePreview({ resolveImage: async () => null })] }),
    parent: host,
  });
  await new Promise((resolve) => setTimeout(resolve, 10));
  return view.contentDOM;
}

afterEach(() => {
  view?.destroy();
  host?.remove();
  view = null; host = null;
  document.body.innerHTML = "";
});

describe("livePreview 嵌套行内样式（261229）", () => {
  it("粗体 + 斜体 + 删除线全选叠加：隐藏全部标记，三个样式同时保留", async () => {
    const dom = await renderDoc("***~~abc~~***");
    expect(dom.textContent).toBe("abc");
    expect(dom.querySelector(".cm-lp-em")).not.toBeNull();
    expect(dom.querySelector(".cm-lp-strong")).not.toBeNull();
    expect(dom.querySelector(".cm-lp-strike")).not.toBeNull();
    expect(dom.textContent).not.toContain("*");
    expect(dom.textContent).not.toContain("~");
  });

  it("外层删除线包内层加粗：只渲染文字，不留行内标记", async () => {
    const dom = await renderDoc("~~删除 **加粗** 文字~~");
    expect(dom.textContent).toBe("删除 加粗 文字");
    expect(dom.querySelector(".cm-lp-strike .cm-lp-strong")).not.toBeNull();
    expect(dom.textContent).not.toContain("~~");
    expect(dom.textContent).not.toContain("**");
  });

  it("外层加粗内的行内代码与链接也继续渲染（不再因外层 return false 被跳过）", async () => {
    const dom = await renderDoc("**a `code` [link](url) c**");
    expect(dom.textContent).toBe("a code link c");
    expect(dom.querySelector(".cm-lp-strong .cm-lp-code-inline")?.textContent).toBe("code");
    expect(dom.querySelector(".cm-lp-strong .cm-lp-link")?.textContent).toBe("link");
    expect(dom.textContent).not.toContain("`");
    expect(dom.textContent).not.toContain("**");
  });
});
