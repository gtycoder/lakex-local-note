// @vitest-environment jsdom
/** Obsidian Callout / 高亮块（calloutBlock.ts）：解析、渲染、落盘、preserveSource、命令与输入规则。 */
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { Crepe, type CrepeConfig } from "@milkdown/crepe";
import { editorViewCtx } from "@milkdown/kit/core";
import type { Node as ProseNode } from "@milkdown/kit/prose/model";
import { TextSelection } from "@milkdown/kit/prose/state";
import type { EditorView } from "@milkdown/kit/prose/view";
import { callCommand } from "@milkdown/kit/utils";
import {
  CALLOUT_TYPES,
  canonicalCalloutType,
  calloutBlock,
  calloutTypeLabel,
  getCalloutAtSelection,
  insertCalloutCommand,
  normalizeCalloutFold,
  normalizeCalloutType,
  parseCalloutMarker,
  setCalloutFoldCommand,
  setCalloutTypeCommand,
  toggleCalloutFoldCommand,
  unwrapCalloutCommand,
} from "./calloutBlock";
import { inlineFormatMarks } from "./inlineFormatMarks";
import { obsidianSyntax } from "./obsidianSyntax";

const ALL_FEATURES_OFF = {
  [Crepe.Feature.CodeMirror]: false,
  [Crepe.Feature.ListItem]: false,
  [Crepe.Feature.LinkTooltip]: false,
  [Crepe.Feature.Cursor]: false,
  [Crepe.Feature.ImageBlock]: false,
  [Crepe.Feature.BlockEdit]: false,
  [Crepe.Feature.Toolbar]: false,
  [Crepe.Feature.Placeholder]: false,
  [Crepe.Feature.Table]: false,
  [Crepe.Feature.Latex]: false,
  [Crepe.Feature.TopBar]: false,
  [Crepe.Feature.AI]: false,
  [Crepe.Feature.Mdx]: false,
  [Crepe.Feature.Frontmatter]: false,
  [Crepe.Feature.Mermaid]: false,
};

/** 与 LocalMarkdownEditor 当前启用项一致（TopBar 开、Cursor/Mermaid/AI/Mdx 关，其余默认开）。 */
const EDITOR_FEATURES = {
  [Crepe.Feature.TopBar]: true,
  [Crepe.Feature.Cursor]: false,
  [Crepe.Feature.Mermaid]: false,
  [Crepe.Feature.AI]: false,
  [Crepe.Feature.Mdx]: false,
};

beforeAll(() => {
  vi.stubGlobal("IntersectionObserver", class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  if (!document.elementFromPoint) document.elementFromPoint = () => null;
  Object.defineProperty(Element.prototype, "getClientRects", { configurable: true, value: () => ({ length: 0, item: () => null, [Symbol.iterator]: function* () {} }) });
  Object.defineProperty(Element.prototype, "getBoundingClientRect", { configurable: true, value: () => ({ x: 0, y: 0, width: 0, height: 0, top: 0, right: 0, bottom: 0, left: 0, toJSON: () => ({}) }) });
  Object.defineProperty(Element.prototype, "scrollIntoView", { configurable: true, value: () => {} });
});

afterEach(() => { document.body.innerHTML = ""; vi.unstubAllGlobals(); });

interface WithCrepeOptions {
  preserveSource?: boolean;
  withObsidian?: boolean;
  withInlineFormat?: boolean;
  reverseObsidianOrder?: boolean;
  reversePluginOrder?: boolean;
  features?: CrepeConfig["features"];
}

async function withCrepe<T>(
  markdown: string,
  fn: (crepe: Crepe, view: EditorView) => T | Promise<T>,
  options: WithCrepeOptions = {}
): Promise<T> {
  const root = document.createElement("div");
  document.body.appendChild(root);
  const crepe = new Crepe({
    root,
    defaultValue: markdown,
    preserveSource: options.preserveSource !== false,
    features: options.features ?? ALL_FEATURES_OFF,
  });
  const otherPlugins = [
    ...(options.withObsidian ? obsidianSyntax : []),
    ...(options.withInlineFormat ? inlineFormatMarks : []),
  ];
  const calloutFirst = options.reverseObsidianOrder || options.reversePluginOrder;
  crepe.editor.use(calloutFirst ? [...calloutBlock, ...otherPlugins] : [...otherPlugins, ...calloutBlock]);
  await crepe.create();
  try {
    const view = crepe.editor.action((ctx) => ctx.get(editorViewCtx));
    return await fn(crepe, view);
  } finally {
    await crepe.destroy();
    root.remove();
  }
}

function runCommand(crepe: Crepe, command: Parameters<typeof callCommand>[0], payload?: unknown): boolean {
  return crepe.editor.action(callCommand(command as never, payload as never));
}

interface CalloutInfo { type: string; fold: string; title: string; body: string; }

function calloutInfos(doc: ProseNode): CalloutInfo[] {
  const out: CalloutInfo[] = [];
  doc.descendants((node) => {
    if (node.type.name !== "callout") return true;
    const first = node.firstChild;
    const title = first && first.type.name === "paragraph" ? first.textContent : "";
    const bodyParts: string[] = [];
    node.forEach((child, _offset, index) => {
      if (index === 0 && child.type.name === "paragraph") return;
      bodyParts.push(child.textContent);
    });
    out.push({ type: String(node.attrs.type), fold: String(node.attrs.fold), title, body: bodyParts.join("|") });
    return true;
  });
  return out;
}

function textEndPosition(doc: ProseNode, needle: string): number {
  let found = -1;
  doc.descendants((node, pos) => {
    if (found >= 0) return false;
    if (node.isText && node.text) {
      const at = node.text.indexOf(needle);
      if (at >= 0) { found = pos + at + needle.length; return false; }
    }
    return true;
  });
  if (found < 0) throw new Error("未找到文本：" + needle);
  return found;
}

describe("Callout 语法与纯函数", () => {
  it("解析标记：类型/折叠/标题/自定义类型；非法标记返回 null", () => {
    expect(parseCalloutMarker("[!note] 标题")).toEqual({ type: "note", fold: "", title: "标题" });
    expect(parseCalloutMarker("[!tip]- 折叠标题")).toEqual({ type: "tip", fold: "-", title: "折叠标题" });
    expect(parseCalloutMarker("[!Warning]+   ")).toEqual({ type: "warning", fold: "+", title: "" });
    expect(parseCalloutMarker("[!my-custom] 自定义")).toEqual({ type: "my-custom", fold: "", title: "自定义" });
    expect(parseCalloutMarker("[!note] 标题\n正文")).toEqual({ type: "note", fold: "", title: "标题" });
    expect(parseCalloutMarker("[!] 空类型")).toBeNull();
    expect(parseCalloutMarker("[!bad type] 带空格")).toBeNull();
    expect(parseCalloutMarker("普通引用")).toBeNull();
  });

  it("类型规范化、别名归并、内置类型清单", () => {
    expect(normalizeCalloutType("  NOTE ")).toBe("note");
    expect(normalizeCalloutType(42)).toBe("");
    expect(normalizeCalloutType("bad type")).toBe("");
    expect(normalizeCalloutType("a[b]")).toBe("");
    expect(normalizeCalloutFold("+")).toBe("+");
    expect(normalizeCalloutFold("-")).toBe("-");
    expect(normalizeCalloutFold("x")).toBe("");
    expect(canonicalCalloutType("summary")).toBe("abstract");
    expect(canonicalCalloutType("hint")).toBe("tip");
    expect(canonicalCalloutType("caution")).toBe("warning");
    expect(canonicalCalloutType("cite")).toBe("quote");
    expect(canonicalCalloutType("my-custom")).toBe("my-custom");
    expect(calloutTypeLabel("tldr")).toBe(calloutTypeLabel("abstract"));
    expect(CALLOUT_TYPES.map((t) => t.id)).toEqual(["note", "abstract", "info", "todo", "tip", "success", "question", "warning", "failure", "danger", "bug", "example", "quote"]);
  });
});

describe("Callout 解析/渲染/落盘", () => {
  it("常见类型、折叠标记、标题/正文、嵌套的 Callout 渲染为 callout 节点与带类型 DOM", async () => {
    const markdown = [
      "> [!note] 标题",
      "> 正文",
      "",
      "> [!tip]+ 展开",
      "> 内容",
      "",
      "> [!warning]- 折叠",
      "> 内容",
      "",
      "> [!danger]",
      "> 只有正文没有标题",
      "",
      "> [!example] 示例",
      "> > [!info] 内层",
      "> > 内层正文",
      "",
      "> 普通引用",
    ].join("\n");
    await withCrepe(markdown, (crepe, view) => {
      const doc = view.state.doc;
      expect(calloutInfos(doc)).toEqual([
        { type: "note", fold: "", title: "标题", body: "正文" },
        { type: "tip", fold: "+", title: "展开", body: "内容" },
        { type: "warning", fold: "-", title: "折叠", body: "内容" },
        { type: "danger", fold: "", title: "", body: "只有正文没有标题" },
        { type: "example", fold: "", title: "示例", body: "内层内层正文" },
        { type: "info", fold: "", title: "内层", body: "内层正文" },
      ]);
      const blockquotes = doc.childCount;
      expect(blockquotes).toBe(6);
      expect(doc.child(5).type.name).toBe("blockquote");
      const domCallouts = [...view.dom.querySelectorAll<HTMLElement>(".mdstudio-callout")];
      expect(domCallouts).toHaveLength(6);
      expect(domCallouts[0]?.getAttribute("data-callout")).toBe("note");
      expect(domCallouts[0]?.getAttribute("data-callout-canonical")).toBe("note");
      expect(domCallouts[2]?.getAttribute("data-callout-fold")).toBe("-");
      expect(domCallouts[2]?.querySelector(".mdstudio-callout-fold-icon")?.getAttribute("data-callout-fold-icon")).toBe("-");
      expect(domCallouts[0]?.querySelector(".mdstudio-callout-badge-label")?.textContent).toBe("笔记");
      expect(domCallouts[2]?.querySelector(".mdstudio-callout-badge-label")?.textContent).toBe("警告");
      // 只有末尾的普通引用渲染为 <blockquote>；Callout 全部是带 data-callout 的 div。
      expect(view.dom.querySelectorAll("blockquote")).toHaveLength(1);
      // 未编辑：逐字节保留原 Markdown（含 tight 写法、折叠标记、嵌套）
      expect(crepe.getMarkdown()).toBe(markdown);
    });
  });

  it("普通引用、非法标记、转义标记保持 blockquote，不被改写", async () => {
    const markdown = [
      "> 普通引用第一行",
      "> 第二行",
      "",
      "> [!] 空类型",
      "",
      "> [!bad type] 带空格",
      "",
      "> 文本里有 [!note] 但不在行首",
      "",
      "> \\[!note] 被转义的标记",
    ].join("\n");
    await withCrepe(markdown, (crepe, view) => {
      expect(calloutInfos(view.state.doc)).toEqual([]);
      expect(view.state.doc.childCount).toBe(5);
      view.state.doc.forEach((child) => expect(child.type.name).toBe("blockquote"));
      expect(crepe.getMarkdown()).toBe(markdown);
    });
  });

  it("编辑其它块时，未编辑的 tight Callout 保持原文（preserveSource）", async () => {
    const markdown = "> [!note] 标题\n> 正文\n\n普通段落";
    await withCrepe(markdown, (crepe, view) => {
      const pos = textEndPosition(view.state.doc, "普通段落");
      view.dispatch(view.state.tr.insertText("!", pos));
      const markdownAfter = crepe.getMarkdown();
      expect(markdownAfter).toContain("> [!note] 标题\n> 正文");
      expect(markdownAfter).not.toContain("> [!note] 标题\n>\n> 正文");
      expect(markdownAfter).toContain("普通段落!");
    });
  });

  it("编辑 Callout 内部：按 canonical 形式写回，重新解析得到相同结构", async () => {
    const markdown = "> [!note] 标题\n> 正文\n\n普通段落";
    let output = "";
    await withCrepe(markdown, (crepe, view) => {
      const pos = textEndPosition(view.state.doc, "正文");
      view.dispatch(view.state.tr.insertText("!", pos));
      output = crepe.getMarkdown();
      expect(output).toContain("> [!note] 标题");
      expect(output).toContain("> 正文!");
      expect(output).toContain("普通段落");
      expect(output).not.toContain("普通段落!");
    });
    await withCrepe(output, (crepe, view) => {
      expect(calloutInfos(view.state.doc)).toEqual([{ type: "note", fold: "", title: "标题", body: "正文!" }]);
      expect(view.state.doc.lastChild?.textContent).toBe("普通段落");
      expect(crepe.getMarkdown()).toBe(output);
    });
  });

  it("标题里保留行内格式（加粗/链接/高亮/wikilink）并原样落盘", async () => {
    const markdown = "> [!note] **粗体** 标题与 [链接](https://example.com)\n> 正文";
    await withCrepe(markdown, (crepe, view) => {
      const callout = view.state.doc.firstChild;
      expect(callout?.type.name).toBe("callout");
      expect(callout?.firstChild?.textContent).toBe("粗体 标题与 链接");
      expect(crepe.getMarkdown()).toBe(markdown);
      // 编辑正文后 Callout 整块重写：标题里的行内格式必须保留
      const pos = textEndPosition(view.state.doc, "正文");
      view.dispatch(view.state.tr.insertText("!", pos));
      const output = crepe.getMarkdown();
      expect(output).toContain("> [!note] **粗体** 标题与 [链接](https://example.com)");
      expect(output).toContain("> 正文!");
    });
  });

  it("与 obsidianSyntax 协同：标题/正文里的 wikilink 与 ==高亮== 不被破坏（两种插件顺序）", async () => {
    const markdown = "> [!note] 看 [[目标]] 与 ==重点==\n> 正文 [[链接|别名]]";
    for (const reverseObsidianOrder of [false, true]) {
      await withCrepe(markdown, (crepe, view) => {
        const callout = view.state.doc.firstChild;
        expect(callout?.type.name).toBe("callout");
        const title = callout?.firstChild;
        // wiki_link 是原子节点（textContent 为空），DOM 里由 toDOM 渲染成 [[目标]]
        expect(title?.textContent).toBe("看  与 重点");
        const titleDom = view.dom.querySelector<HTMLElement>(".mdstudio-callout > p");
        expect(titleDom?.textContent).toContain("[[目标]]");
        expect(titleDom?.querySelector("mark.mdstudio-highlight")?.textContent).toBe("重点");
        const titleNodeNames: string[] = [];
        let hasHighlightMark = false;
        title?.descendants((node) => {
          titleNodeNames.push(node.type.name);
          if (node.isText && node.marks.some((m) => m.type.name === "highlight")) hasHighlightMark = true;
          return true;
        });
        expect(titleNodeNames).toContain("wiki_link");
        expect(hasHighlightMark).toBe(true);
        expect(calloutInfos(view.state.doc)).toEqual([{ type: "note", fold: "", title: "看  与 重点", body: "正文 " }]);
        expect(crepe.getMarkdown()).toBe(markdown);
        // 编辑正文 → 标题里的 obsidian 语法交由 obsidianSyntax 的序列化器还原
        const pos = textEndPosition(view.state.doc, "正文");
        view.dispatch(view.state.tr.insertText("!", pos));
        const output = crepe.getMarkdown();
        expect(output).toContain("> [!note] 看 [[目标]] 与 ==重点==");
        expect(output).toContain("正文! [[链接|别名]]");
      }, { withObsidian: true, reverseObsidianOrder });
    }
  });

  it("与 obsidianSyntax + inlineFormatMarks 三者协同：行内 HTML/高亮/wikilink 与 Callout 共存（两种顺序）", async () => {
    const markdown = "> [!note] <u>下划线</u> 标题与 [[目标]]\n> 正文 <sup>上标</sup>";
    for (const reversePluginOrder of [false, true]) {
      await withCrepe(markdown, (crepe, view) => {
        const callout = view.state.doc.firstChild;
        expect(callout?.type.name).toBe("callout");
        const title = callout?.firstChild;
        expect(title?.textContent).toBe("下划线 标题与 ");
        const titleDom = view.dom.querySelector<HTMLElement>(".mdstudio-callout > p");
        expect(titleDom?.querySelector("u")?.textContent).toBe("下划线");
        expect(titleDom?.textContent).toContain("[[目标]]");
        expect(crepe.getMarkdown()).toBe(markdown);
        const pos = textEndPosition(view.state.doc, "正文");
        view.dispatch(view.state.tr.insertText("!", pos));
        const output = crepe.getMarkdown();
        expect(output).toContain("> [!note] <u>下划线</u> 标题与 [[目标]]");
        expect(output).toContain("正文! <sup>上标</sup>");
      }, { withObsidian: true, withInlineFormat: true, reversePluginOrder });
    }
  });

  it("嵌套 Callout：解析、编辑外层正文、写回后重新解析结构稳定", async () => {
    const markdown = [
      "> [!note] 外层",
      "> > [!tip]+ 内层",
      "> > 内层正文",
      ">",
      "> 外层正文",
    ].join("\n");
    let output = "";
    await withCrepe(markdown, (crepe, view) => {
      expect(calloutInfos(view.state.doc)).toEqual([
        { type: "note", fold: "", title: "外层", body: "内层内层正文|外层正文" },
        { type: "tip", fold: "+", title: "内层", body: "内层正文" },
      ]);
      expect(crepe.getMarkdown()).toBe(markdown);
      const pos = textEndPosition(view.state.doc, "外层正文");
      view.dispatch(view.state.tr.insertText("!", pos));
      output = crepe.getMarkdown();
      expect(output).toContain("> [!note] 外层");
      expect(output).toContain("> > [!tip]+ 内层");
      expect(output).toContain("外层正文!");
    });
    await withCrepe(output, (crepe, view) => {
      expect(calloutInfos(view.state.doc)).toEqual([
        { type: "note", fold: "", title: "外层", body: "内层内层正文|外层正文!" },
        { type: "tip", fold: "+", title: "内层", body: "内层正文" },
      ]);
      expect(crepe.getMarkdown()).toBe(output);
    });
  });

  it("自定义类型与别名：保留原文类型 id，按内置基础类型着色/展示", async () => {
    const markdown = "> [!my-custom] 自定义\n> 内容\n\n> [!FAQ]- 常见问题\n> 回答";
    await withCrepe(markdown, (crepe, view) => {
      expect(calloutInfos(view.state.doc)).toEqual([
        { type: "my-custom", fold: "", title: "自定义", body: "内容" },
        { type: "faq", fold: "-", title: "常见问题", body: "回答" },
      ]);
      const domCallouts = [...view.dom.querySelectorAll<HTMLElement>(".mdstudio-callout")];
      expect(domCallouts[0]?.getAttribute("data-callout")).toBe("my-custom");
      expect(domCallouts[0]?.getAttribute("data-callout-canonical")).toBe("my-custom");
      expect(domCallouts[0]?.querySelector(".mdstudio-callout-badge-label")?.textContent).toBe("my-custom");
      expect(domCallouts[1]?.getAttribute("data-callout")).toBe("faq");
      expect(domCallouts[1]?.getAttribute("data-callout-canonical")).toBe("question");
      expect(domCallouts[1]?.querySelector(".mdstudio-callout-badge-label")?.textContent).toBe("问题");
      expect(crepe.getMarkdown()).toBe(markdown);
    });
  });

  it("列表内的 Callout：仍解析为 callout 且未编辑时原样保留", async () => {
    const markdown = ["- 列表项", "", "  > [!note] 列表内", "  > 内容"].join("\n");
    await withCrepe(markdown, (crepe, view) => {
      expect(calloutInfos(view.state.doc)).toEqual([{ type: "note", fold: "", title: "列表内", body: "内容" }]);
      expect(crepe.getMarkdown()).toBe(markdown);
    });
  });
});

describe("Callout 命令", () => {
  it("改类型 / 改折叠 / 切换折叠：更新节点、DOM 徽标与 Markdown；非法参数不改文档", async () => {
    const markdown = "> [!note] 标题\n>\n> 正文";
    await withCrepe(markdown, (crepe, view) => {
      const bodyPos = textEndPosition(view.state.doc, "正文");
      view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, bodyPos)));
      expect(getCalloutAtSelection(view.state)).toMatchObject({ type: "note", fold: "", canonicalType: "note", label: "笔记" });

      expect(runCommand(crepe, setCalloutTypeCommand.key, "warning")).toBe(true);
      expect(calloutInfos(view.state.doc)).toEqual([{ type: "warning", fold: "", title: "标题", body: "正文" }]);
      expect(view.dom.querySelector<HTMLElement>(".mdstudio-callout")?.getAttribute("data-callout")).toBe("warning");
      expect(view.dom.querySelector(".mdstudio-callout-badge-label")?.textContent).toBe("警告");
      expect(crepe.getMarkdown()).toContain("> [!warning] 标题");

      expect(runCommand(crepe, setCalloutTypeCommand.key, "bad type")).toBe(false);
      expect(runCommand(crepe, setCalloutTypeCommand.key, "")).toBe(false);
      expect(calloutInfos(view.state.doc)[0]?.type).toBe("warning");

      expect(runCommand(crepe, setCalloutFoldCommand.key, "-")).toBe(true);
      expect(calloutInfos(view.state.doc)[0]?.fold).toBe("-");
      expect(view.dom.querySelector<HTMLElement>(".mdstudio-callout")?.getAttribute("data-callout-fold")).toBe("-");
      expect(view.dom.querySelector(".mdstudio-callout-fold-icon")?.getAttribute("data-callout-fold-icon")).toBe("-");
      expect(crepe.getMarkdown()).toContain("> [!warning]- 标题");

      expect(runCommand(crepe, toggleCalloutFoldCommand.key)).toBe(true);
      expect(calloutInfos(view.state.doc)[0]?.fold).toBe("+");
      expect(crepe.getMarkdown()).toContain("> [!warning]+ 标题");
      expect(runCommand(crepe, toggleCalloutFoldCommand.key)).toBe(true);
      expect(calloutInfos(view.state.doc)[0]?.fold).toBe("-");

      expect(runCommand(crepe, setCalloutFoldCommand.key, "")).toBe(true);
      expect(calloutInfos(view.state.doc)[0]?.fold).toBe("");
      expect(view.dom.querySelector<HTMLElement>(".mdstudio-callout")?.hasAttribute("data-callout-fold")).toBe(false);
      expect(crepe.getMarkdown()).toContain("> [!warning] 标题");
    });
  });

  it("不在 Callout 内时改类型/折叠/取消均返回 false", async () => {
    await withCrepe("普通段落\n\n> [!note] 标题", (crepe, view) => {
      view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 1)));
      expect(getCalloutAtSelection(view.state)).toBeNull();
      expect(runCommand(crepe, setCalloutTypeCommand.key, "tip")).toBe(false);
      expect(runCommand(crepe, setCalloutFoldCommand.key, "-")).toBe(false);
      expect(runCommand(crepe, toggleCalloutFoldCommand.key)).toBe(false);
      expect(runCommand(crepe, unwrapCalloutCommand.key)).toBe(false);
      expect(calloutInfos(view.state.doc)).toEqual([{ type: "note", fold: "", title: "标题", body: "" }]);
    });
  });

  it("嵌套 Callout：光标在内层时只改内层，不误改外层", async () => {
    const markdown = "> [!note] 外层\n> > [!tip] 内层\n> > 内层正文\n>\n> 外层正文";
    await withCrepe(markdown, (crepe, view) => {
      const pos = textEndPosition(view.state.doc, "内层正文");
      view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, pos)));
      expect(getCalloutAtSelection(view.state)?.type).toBe("tip");
      expect(runCommand(crepe, setCalloutTypeCommand.key, "danger")).toBe(true);
      expect(calloutInfos(view.state.doc)).toEqual([
        { type: "note", fold: "", title: "外层", body: "内层内层正文|外层正文" },
        { type: "danger", fold: "", title: "内层", body: "内层正文" },
      ]);
    });
  });

  it("插入：空段落替换成 Callout，光标落在标题且可继续输入", async () => {
    await withCrepe("", (crepe, view) => {
      view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 1)));
      expect(runCommand(crepe, insertCalloutCommand.key, "tip")).toBe(true);
      // Crepe 的 trailing 插件会在文档末尾补一个空段落，所以 Callout 后还有一个空 paragraph
      expect(view.state.doc.childCount).toBe(2);
      expect(view.state.doc.firstChild?.type.name).toBe("callout");
      expect(view.state.doc.lastChild?.type.name).toBe("paragraph");
      expect(view.state.doc.lastChild?.content.size).toBe(0);
      expect(calloutInfos(view.state.doc)).toEqual([{ type: "tip", fold: "", title: "", body: "" }]);
      view.dispatch(view.state.tr.insertText("标题"));
      expect(calloutInfos(view.state.doc)[0]?.title).toBe("标题");
      expect(crepe.getMarkdown().trim()).toBe("> [!tip] 标题");
    });
  });

  it("插入：带 payload（类型/折叠/标题）与非法 payload", async () => {
    await withCrepe("", (crepe, view) => {
      view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 1)));
      expect(runCommand(crepe, insertCalloutCommand.key, { type: "warning", fold: "-", title: "注意" })).toBe(true);
      expect(calloutInfos(view.state.doc)).toEqual([{ type: "warning", fold: "-", title: "注意", body: "" }]);
      // 光标在标题末尾，继续输入追加到标题
      view.dispatch(view.state.tr.insertText("!"));
      expect(calloutInfos(view.state.doc)[0]?.title).toBe("注意!");
      // 非法类型/折叠不产生改动
      const before = view.state.doc;
      expect(runCommand(crepe, insertCalloutCommand.key, { type: "bad type" })).toBe(false);
      expect(runCommand(crepe, insertCalloutCommand.key, { fold: "x" as never })).toBe(false);
      expect(view.state.doc.eq(before)).toBe(true);
    });
  });

  it("插入：光标在非空段落时在后方插入新 Callout，不改原段落", async () => {
    await withCrepe("原文", (crepe, view) => {
      view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 3)));
      expect(runCommand(crepe, insertCalloutCommand.key, { type: "info" })).toBe(true);
      expect(view.state.doc.childCount).toBe(3);
      expect(view.state.doc.child(0).textContent).toBe("原文");
      expect(view.state.doc.child(1).type.name).toBe("callout");
      expect(view.state.doc.child(2).type.name).toBe("paragraph");
      expect(calloutInfos(view.state.doc)).toEqual([{ type: "info", fold: "", title: "", body: "" }]);
      view.dispatch(view.state.tr.insertText("新标题"));
      expect(calloutInfos(view.state.doc)[0]?.title).toBe("新标题");
      expect(crepe.getMarkdown()).toContain("原文");
      expect(crepe.getMarkdown()).toContain("> [!info] 新标题");
    });
  });

  it("插入：选区跨顶层块时把所选块包成正文，空标题在上、光标在标题", async () => {
    const markdown = "第一段\n\n第二段";
    await withCrepe(markdown, (crepe, view) => {
      const start = textEndPosition(view.state.doc, "第一段") - "第一段".length;
      const end = textEndPosition(view.state.doc, "第二段");
      view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, start, end)));
      expect(runCommand(crepe, insertCalloutCommand.key, { type: "note", fold: "-" })).toBe(true);
      expect(view.state.doc.childCount).toBe(2);
      expect(view.state.doc.firstChild?.type.name).toBe("callout");
      expect(view.state.doc.lastChild?.type.name).toBe("paragraph");
      expect(view.state.doc.lastChild?.content.size).toBe(0);
      expect(calloutInfos(view.state.doc)).toEqual([{ type: "note", fold: "-", title: "", body: "第一段|第二段" }]);
      view.dispatch(view.state.tr.insertText("总标题"));
      expect(calloutInfos(view.state.doc)[0]?.title).toBe("总标题");
      const md = crepe.getMarkdown();
      expect(md).toContain("> [!note]- 总标题");
      expect(md).toContain("> 第一段");
      expect(md).toContain("> 第二段");
    });
  });

  it("取消 Callout：标题成为普通段落、正文保留；空标题被丢弃", async () => {
    await withCrepe("> [!note] 标题\n>\n> 正文", (crepe, view) => {
      const pos = textEndPosition(view.state.doc, "正文");
      view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, pos)));
      expect(runCommand(crepe, unwrapCalloutCommand.key)).toBe(true);
      expect(calloutInfos(view.state.doc)).toEqual([]);
      expect(view.state.doc.childCount).toBe(3);
      expect(view.state.doc.child(0).textContent).toBe("标题");
      expect(view.state.doc.child(1).textContent).toBe("正文");
      expect(view.state.doc.child(2).content.size).toBe(0);
      const md = crepe.getMarkdown();
      expect(md).toContain("标题");
      expect(md).toContain("正文");
      expect(md).not.toContain("[!note]");
    });
    await withCrepe("> [!note]\n> 只有正文", (crepe, view) => {
      view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 5)));
      expect(runCommand(crepe, unwrapCalloutCommand.key)).toBe(true);
      expect(view.state.doc.childCount).toBe(2);
      expect(view.state.doc.firstChild?.textContent).toBe("只有正文");
      expect(view.state.doc.lastChild?.content.size).toBe(0);
    });
  });
});

describe("Callout 输入规则", () => {
  function setBlockquoteWithParagraph(view: EditorView, text: string): number {
    const schema = view.state.schema;
    const blockquote = schema.nodes.blockquote.create(null, schema.nodes.paragraph.create(null, schema.text(text)));
    view.dispatch(view.state.tr.replaceWith(0, view.state.doc.content.size, blockquote));
    return textEndPosition(view.state.doc, text);
  }

  function typeChar(view: EditorView, pos: number, char: string): boolean {
    let handled = false;
    view.someProp("handleTextInput", (fn) => {
      const result = fn(view, pos, pos, char, () => view.state.tr);
      if (result) handled = true;
      return result;
    });
    return handled;
  }

  it("在引用内输入「[!note] 」自动转成 Callout，光标落在标题", async () => {
    await withCrepe("", (_crepe, view) => {
      const end = setBlockquoteWithParagraph(view, "[!note]");
      view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, end)));
      expect(typeChar(view, end, " ")).toBe(true);
      expect(view.state.doc.firstChild?.type.name).toBe("callout");
      expect(calloutInfos(view.state.doc)).toEqual([{ type: "note", fold: "", title: "", body: "" }]);
      view.dispatch(view.state.tr.insertText("标题"));
      expect(calloutInfos(view.state.doc)[0]?.title).toBe("标题");
    });
  });

  it("折叠标记与自定义类型：「[!my-type]- 」自动转成折叠 Callout", async () => {
    await withCrepe("", (_crepe, view) => {
      const end = setBlockquoteWithParagraph(view, "[!my-type]-");
      view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, end)));
      expect(typeChar(view, end, " ")).toBe(true);
      expect(calloutInfos(view.state.doc)).toEqual([{ type: "my-type", fold: "-", title: "", body: "" }]);
    });
  });

  it("非引用段落里输入「[!note] 」不触发", async () => {
    await withCrepe("", (_crepe, view) => {
      const schema = view.state.schema;
      const paragraph = schema.nodes.paragraph.create(null, schema.text("[!note]"));
      view.dispatch(view.state.tr.replaceWith(0, view.state.doc.content.size, paragraph));
      const end = textEndPosition(view.state.doc, "[!note]");
      view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, end)));
      expect(typeChar(view, end, " ")).toBe(false);
      expect(view.state.doc.firstChild?.type.name).toBe("paragraph");
    });
  });

  it("已有引用文本行首补标记：标记后的内容保留为标题，不丢字", async () => {
    await withCrepe("", (_crepe, view) => {
      const end = setBlockquoteWithParagraph(view, "[!note]正文");
      const markerEnd = end - "正文".length;
      view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, markerEnd)));
      expect(typeChar(view, markerEnd, " ")).toBe(true);
      expect(calloutInfos(view.state.doc)).toEqual([{ type: "note", fold: "", title: "正文", body: "" }]);
      // 光标落在标题末尾，继续输入会追加到标题
      view.dispatch(view.state.tr.insertText("!", view.state.selection.from));
      expect(calloutInfos(view.state.doc)[0]?.title).toBe("正文!");
    });
  });

  it("已有引用（首段带正文 + 后续段落）行首补标记：首段变标题，后续段落保留为正文", async () => {
    await withCrepe("", (_crepe, view) => {
      const schema = view.state.schema;
      const first = schema.nodes.paragraph.create(null, schema.text("[!tip]-首段"));
      const second = schema.nodes.paragraph.create(null, schema.text("第二段"));
      const blockquote = schema.nodes.blockquote.create(null, [first, second]);
      view.dispatch(view.state.tr.replaceWith(0, view.state.doc.content.size, blockquote));
      const markerEnd = textEndPosition(view.state.doc, "[!tip]-");
      view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, markerEnd)));
      expect(typeChar(view, markerEnd, " ")).toBe(true);
      expect(calloutInfos(view.state.doc)).toEqual([{ type: "tip", fold: "-", title: "首段", body: "第二段" }]);
    });
  });

  it("已有引用首段含软换行时不触发（保持原引用，不丢行）", async () => {
    await withCrepe("", (_crepe, view) => {
      const schema = view.state.schema;
      const first = schema.nodes.paragraph.create(null, schema.text("[!note]第一行\n第二行"));
      const blockquote = schema.nodes.blockquote.create(null, first);
      view.dispatch(view.state.tr.replaceWith(0, view.state.doc.content.size, blockquote));
      const markerEnd = textEndPosition(view.state.doc, "[!note]");
      view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, markerEnd)));
      expect(typeChar(view, markerEnd, " ")).toBe(false);
      expect(view.state.doc.firstChild?.type.name).toBe("blockquote");
      expect(view.state.doc.textContent).toContain("第一行");
      expect(view.state.doc.textContent).toContain("第二行");
    });
  });
});

describe("Callout 边界与协同", () => {
  it("编辑标题 / 给空标题输入文字：标题可编辑并正确写回", async () => {
    await withCrepe("> [!note] 标题\n>\n> 正文", (crepe, view) => {
      const pos = textEndPosition(view.state.doc, "标题");
      view.dispatch(view.state.tr.insertText("（改）", pos));
      expect(calloutInfos(view.state.doc)).toEqual([{ type: "note", fold: "", title: "标题（改）", body: "正文" }]);
      const md = crepe.getMarkdown();
      expect(md).toContain("> [!note] 标题（改）");
      expect(md).toContain("> 正文");
    });
    await withCrepe("> [!note]\n> 正文", (crepe, view) => {
      // callout 位于 pos 0：标题段落起点 1、内容起点 2
      view.dispatch(view.state.tr.insertText("新标题", 2));
      expect(calloutInfos(view.state.doc)).toEqual([{ type: "note", fold: "", title: "新标题", body: "正文" }]);
      const md = crepe.getMarkdown();
      expect(md).toContain("> [!note] 新标题");
      expect(md).toContain("> 正文");
    });
  });

  it("正文支持列表/代码块等多块嵌套：写回后重新解析结构不变", async () => {
    const markdown = [
      "> [!tip] 清单",
      "> - 项一",
      "> - 项二",
      ">",
      "> ```js",
      "> console.log(1)",
      "> ```",
    ].join("\n");
    let output = "";
    await withCrepe(markdown, (crepe, view) => {
      const callout = view.state.doc.firstChild;
      expect(callout?.type.name).toBe("callout");
      const bodyTypes: string[] = [];
      callout?.forEach((child, _offset, index) => { if (index > 0) bodyTypes.push(child.type.name); });
      expect(bodyTypes).toEqual(["bullet_list", "code_block"]);
      expect(crepe.getMarkdown()).toBe(markdown);
      const titlePos = textEndPosition(view.state.doc, "清单");
      view.dispatch(view.state.tr.insertText("!", titlePos));
      output = crepe.getMarkdown();
      expect(output).toContain("> [!tip] 清单!");
      expect(output).toContain("项一");
      expect(output).toContain("console.log(1)");
    });
    await withCrepe(output, (crepe, view) => {
      const callout = view.state.doc.firstChild;
      expect(callout?.type.name).toBe("callout");
      const bodyTypes: string[] = [];
      callout?.forEach((child, _offset, index) => { if (index > 0) bodyTypes.push(child.type.name); });
      expect(callout?.firstChild?.textContent).toBe("清单!");
      expect(bodyTypes).toEqual(["bullet_list", "code_block"]);
      expect(crepe.getMarkdown()).toBe(output);
    });
  });

  it("Callout 位于文末时，编辑前面的普通段落仍保留 tight Callout 原文（trailing 空段落不干扰 preserveSource）", async () => {
    const markdown = "普通段落\n\n> [!note] 标题\n> 正文";
    await withCrepe(markdown, (crepe, view) => {
      const pos = textEndPosition(view.state.doc, "普通段落");
      view.dispatch(view.state.tr.insertText("!", pos));
      const md = crepe.getMarkdown();
      expect(md).toContain("普通段落!");
      expect(md).toContain("> [!note] 标题\n> 正文");
      expect(md).not.toContain("> [!note] 标题\n>\n> 正文");
    });
  });

  it("普通引用编辑后仍是普通引用，不会被误判为 Callout", async () => {
    const markdown = "> 普通引用\n> 第二行";
    let output = "";
    await withCrepe(markdown, (crepe, view) => {
      const pos = textEndPosition(view.state.doc, "普通引用");
      view.dispatch(view.state.tr.insertText("!", pos));
      output = crepe.getMarkdown();
      expect(output).toContain("> 普通引用!");
      expect(calloutInfos(view.state.doc)).toEqual([]);
      expect(view.state.doc.firstChild?.type.name).toBe("blockquote");
    });
    await withCrepe(output, (crepe, view) => {
      expect(calloutInfos(view.state.doc)).toEqual([]);
      expect(view.state.doc.firstChild?.type.name).toBe("blockquote");
      expect(crepe.getMarkdown()).toBe(output);
    });
  });

  it("跨多个 Callout 的选区一次改类型", async () => {
    const markdown = "> [!note] 一\n>\n> A\n\n> [!warning] 二\n>\n> B";
    await withCrepe(markdown, (crepe, view) => {
      const from = textEndPosition(view.state.doc, "A");
      const to = textEndPosition(view.state.doc, "B");
      view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, from, to)));
      expect(runCommand(crepe, setCalloutTypeCommand.key, "tip")).toBe(true);
      expect(calloutInfos(view.state.doc)).toEqual([
        { type: "tip", fold: "", title: "一", body: "A" },
        { type: "tip", fold: "", title: "二", body: "B" },
      ]);
      const md = crepe.getMarkdown();
      expect(md).toContain("> [!tip] 一");
      expect(md).toContain("> [!tip] 二");
    });
  });

  it("表格内插入 Callout：在表格后插入，不因表格单元格不接受块节点而抛错", async () => {
    const markdown = "| a | b |\n| - | - |\n| c | d |";
    await withCrepe(markdown, (crepe, view) => {
      const pos = textEndPosition(view.state.doc, "c");
      view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, pos)));
      expect(runCommand(crepe, insertCalloutCommand.key, "note")).toBe(true);
      expect(calloutInfos(view.state.doc)).toEqual([{ type: "note", fold: "", title: "", body: "" }]);
      const types: string[] = [];
      view.state.doc.forEach((child) => types.push(child.type.name));
      expect(types[0]).toBe("table");
      expect(types[1]).toBe("callout");
    });
  });

  it("只编辑第一个 Callout 时，第二个未编辑 Callout 保留 tight 原文", async () => {
    const markdown = "> [!note] 一\n> A\n\n> [!warning] 二\n> B";
    await withCrepe(markdown, (crepe, view) => {
      const pos = textEndPosition(view.state.doc, "A");
      view.dispatch(view.state.tr.insertText("!", pos));
      const md = crepe.getMarkdown();
      expect(md).toContain("> [!note] 一");
      expect(md).toContain("> A!");
      expect(md).toContain("> [!warning] 二\n> B");
      expect(md).not.toContain("> [!warning] 二\n>\n> B");
    });
  });

  it("无标题 Callout 编辑正文：写回空标题 + 正文，重新解析结构一致", async () => {
    const markdown = "> [!danger]\n> 只有正文没有标题";
    let output = "";
    await withCrepe(markdown, (crepe, view) => {
      expect(calloutInfos(view.state.doc)).toEqual([{ type: "danger", fold: "", title: "", body: "只有正文没有标题" }]);
      const pos = textEndPosition(view.state.doc, "只有正文没有标题");
      view.dispatch(view.state.tr.insertText("!", pos));
      output = crepe.getMarkdown();
      expect(output).toContain("> [!danger]");
      expect(output).toContain("只有正文没有标题!");
    });
    await withCrepe(output, (crepe, view) => {
      expect(calloutInfos(view.state.doc)).toEqual([{ type: "danger", fold: "", title: "", body: "只有正文没有标题!" }]);
      expect(crepe.getMarkdown()).toBe(output);
    });
  });

  it("徽标 widget 位于标题文本之前（不进入文档，不影响复制/落盘）", async () => {
    const markdown = "> [!tip] 标题\n> 正文";
    await withCrepe(markdown, (crepe, view) => {
      const titleParagraph = view.dom.querySelector<HTMLElement>(".mdstudio-callout > p");
      expect(titleParagraph?.firstElementChild?.classList.contains("mdstudio-callout-badge")).toBe(true);
      expect(titleParagraph?.textContent?.startsWith("提示 ")).toBe(true);
      expect(titleParagraph?.textContent).toContain("标题");
      expect(view.state.doc.firstChild?.firstChild?.textContent).toBe("标题");
      expect(crepe.getMarkdown()).toBe(markdown);
    });
  });

  it("折叠命令非法值（运行时）返回 false 且不改文档", async () => {
    await withCrepe("> [!note] 标题", (crepe, view) => {
      view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 2)));
      const before = view.state.doc;
      expect(runCommand(crepe, setCalloutFoldCommand.key, "x" as never)).toBe(false);
      expect(view.state.doc.eq(before)).toBe(true);
    });
  });

  it("与 LocalMarkdownEditor 相同的 Crepe 特性组合（TopBar 等开启）下解析与保留正常", async () => {
    const markdown = "> [!note] 标题\n> 正文\n\n> 普通引用";
    await withCrepe(markdown, (crepe, view) => {
      expect(calloutInfos(view.state.doc)).toEqual([{ type: "note", fold: "", title: "标题", body: "正文" }]);
      expect(view.state.doc.lastChild?.type.name).toBe("blockquote");
      expect(crepe.getMarkdown()).toBe(markdown);
      // 只要不抛错并保留结构即可：TopBar / 其余默认特性与 callout 节点共存
      expect(document.querySelector(".milkdown-top-bar")).not.toBeNull();
    }, { features: EDITOR_FEATURES, withObsidian: true });
  });

  it("标题内回车会在 Callout 内拆出正文段落（不退出 Callout）", async () => {
    await withCrepe("> [!note] 标题", (crepe, view) => {
      const pos = textEndPosition(view.state.doc, "标题");
      view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, pos)));
      const event = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
      const handled = view.someProp("handleKeyDown", (fn) => fn(view, event));
      expect(handled).toBe(true);
      const callout = view.state.doc.firstChild;
      expect(callout?.type.name).toBe("callout");
      const childTypes: string[] = [];
      callout?.forEach((child) => childTypes.push(child.type.name));
      expect(childTypes).toEqual(["paragraph", "paragraph"]);
      view.dispatch(view.state.tr.insertText("正文"));
      expect(calloutInfos(view.state.doc)).toEqual([{ type: "note", fold: "", title: "标题", body: "正文" }]);
      const md = crepe.getMarkdown();
      expect(md).toContain("> [!note] 标题");
      expect(md).toContain("> 正文");
    });
  });

  it("preserveSource 关闭时输出 canonical 形式（> 空行分隔标题与正文）且可回读", async () => {
    const markdown = "> [!note]+ 标题\n> 正文";
    let output = "";
    await withCrepe(markdown, (crepe, view) => {
      expect(calloutInfos(view.state.doc)).toEqual([{ type: "note", fold: "+", title: "标题", body: "正文" }]);
      output = crepe.getMarkdown();
      expect(output).toContain("> [!note]+ 标题");
      expect(output).toContain("> 正文");
      expect(output).not.toContain("\\[!note]");
    }, { preserveSource: false });
    await withCrepe(output, (crepe, view) => {
      expect(calloutInfos(view.state.doc)).toEqual([{ type: "note", fold: "+", title: "标题", body: "正文" }]);
      expect(crepe.getMarkdown()).toBe(output);
    }, { preserveSource: false });
  });
});
