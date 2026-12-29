// @vitest-environment jsdom
/** 行内 HTML 样式：下划线 / 文字颜色 / 上标 / 下标（Obsidian 可渲染的 inline HTML）。 */
import { EditorSelection, EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { afterEach, describe, expect, it } from "vitest";
import { applyFormatCommand, type FormatCommand } from "./formatCommands";
import { livePreview } from "./livePreview";
import { localMarkdownSyntax } from "./parsing";
import { collectHtmlInlineStyles, isSafeInlineColor, planHtmlInlineToggle, planHtmlTextColor } from "./htmlInlineStyles";
import type { InlineSelection } from "./inlineStyles";

if (typeof Range !== "undefined" && typeof Range.prototype.getClientRects !== "function") {
  Range.prototype.getClientRects = function getClientRects() { return [] as unknown as DOMRectList; };
  Range.prototype.getBoundingClientRect = function getBoundingClientRect() {
    return { x: 0, y: 0, width: 0, height: 0, top: 0, right: 0, bottom: 0, left: 0, toJSON: () => ({}) } as DOMRect;
  };
}

function rangeOf(source: string, needle: string): [number, number] {
  const from = source.indexOf(needle);
  expect(from, `${needle} in ${source}`).toBeGreaterThanOrEqual(0);
  return [from, from + needle.length];
}

function applyPlan(source: string, from: number, to: number, make: (source: string, selection: InlineSelection) => ReturnType<typeof planHtmlInlineToggle>): string {
  const plan = make(source, { anchor: from, head: to });
  expect(plan).not.toBeNull();
  return source.slice(0, plan!.from) + plan!.insert + source.slice(plan!.to);
}

function underline(source: string, from: number, to: number): string {
  return applyPlan(source, from, to, (s, sel) => planHtmlInlineToggle(s, sel, "underline"));
}

function color(source: string, from: number, to: number, value: string | null): string {
  return applyPlan(source, from, to, (s, sel) => planHtmlTextColor(s, sel, value));
}

describe("行内 HTML 样式规划", () => {
  it("下划线：纯文本、粗体内、跨行内代码与取消", () => {
    let [f, t] = rangeOf("hello world", "world");
    expect(underline("hello world", f, t)).toBe("hello <u>world</u>");
    [f, t] = rangeOf("**hello**", "hello");
    expect(underline("**hello**", f, t)).toBe("**<u>hello</u>**");
    [f, t] = rangeOf("<u>hello</u> world", "hello");
    expect(underline("<u>hello</u> world", f, t)).toBe("hello world");
    expect(underline("run `code` now", 0, "run `code` now".length)).toBe("<u>run</u> `code` <u>now</u>");
  });

  it("文字颜色：设置、换色、清除，并保持已有嵌套标签", () => {
    let [f, t] = rangeOf("hello world", "world");
    expect(color("hello world", f, t, "#FF4D4F")).toBe("hello <span style=\"color:#FF4D4F\">world</span>");
    let colored = "hello <span style=\"color:#FF4D4F\">world</span>";
    [f, t] = rangeOf(colored, "world");
    expect(color(colored, f, t, "#40A9FF")).toBe("hello <span style=\"color:#40A9FF\">world</span>");
    expect(color(colored, f, t, null)).toBe("hello world");
    const nested = "a<span style=\"color:red\"><u>b</u></span>c";
    const [b, bEnd] = rangeOf(nested, "b");
    expect(color(nested, b, bEnd, "#00ff00")).toBe("a<span style=\"color:#00ff00\"><u>b</u></span>c");
    const partial = "a<span style=\"color:red\">bc</span>d";
    const bc = partial.indexOf("bc");
    expect(color(partial, bc + 1, partial.length, "#0000ff")).toBe("a<span style=\"color:red\">b</span><span style=\"color:#0000ff\">cd</span>");
  });

  it("上标 / 下标可切换且互斥", () => {
    let [f, t] = rangeOf("x2", "2");
    expect(applyPlan("x2", f, t, (s, sel) => planHtmlInlineToggle(s, sel, "superscript"))).toBe("x<sup>2</sup>");
    [f, t] = rangeOf("x<sup>2</sup>", "2");
    expect(applyPlan("x<sup>2</sup>", f, t, (s, sel) => planHtmlInlineToggle(s, sel, "superscript"))).toBe("x2");
    [f, t] = rangeOf("H2O", "2");
    expect(applyPlan("H2O", f, t, (s, sel) => planHtmlInlineToggle(s, sel, "subscript"))).toBe("H<sub>2</sub>O");
    [f, t] = rangeOf("H<sub>2</sub>O", "2");
    expect(applyPlan("H<sub>2</sub>O", f, t, (s, sel) => planHtmlInlineToggle(s, sel, "superscript"))).toBe("H<sup>2</sup>O");
  });

  it("不认识的 HTML 不改写，颜色值不合法时 no-op", () => {
    const unsupported = "<span class=\"x\">hi</span>";
    const [f, t] = rangeOf(unsupported, "hi");
    expect(planHtmlInlineToggle(unsupported, { anchor: f, head: t }, "underline")).toBeNull();
    expect(planHtmlTextColor("abc", { anchor: 0, head: 3 }, "red;background:url(x)")).toBeNull();
  });

  it("嵌套文字颜色：内层换色只影响内层，整段换色/清除会规范化标签", () => {
    const nested = "甲<span style=\"color:red\">丙<span style=\"color:blue\">戊</span>庚</span>辛";
    const inner = nested.lastIndexOf("戊");
    expect(color(nested, inner, inner + 1, "#00ff00")).toBe(
      "甲<span style=\"color:red\">丙</span><span style=\"color:#00ff00\">戊</span><span style=\"color:red\">庚</span>辛",
    );
    const outerFrom = nested.indexOf("丙");
    const outerTo = nested.indexOf("庚") + 1;
    expect(color(nested, outerFrom, outerTo, "#00ff00")).toBe("甲<span style=\"color:#00ff00\">丙戊庚</span>辛");
    expect(color(nested, outerFrom, outerTo, null)).toBe("甲丙戊庚辛");
  });

  it("清除文字颜色保留其他样式；取消下划线保留文字颜色", () => {
    const nested = "a<span style=\"color:red\"><u>b</u></span>c";
    const b = nested.indexOf("b");
    expect(color(nested, b, b + 1, null)).toBe("a<u>b</u>c");
    expect(underline(nested, b, b + 1)).toBe("a<span style=\"color:red\">b</span>c");
  });

  it("空选区和纯空白是 no-op；反向选区、跨段落与 emoji 的映射正确", () => {
    expect(planHtmlInlineToggle("hello", { anchor: 2, head: 2 }, "underline")).toBeNull();
    expect(planHtmlInlineToggle("a   b", { anchor: 1, head: 4 }, "underline")).toBeNull();

    const source = "hello world";
    const reverse = planHtmlInlineToggle(source, { anchor: source.length, head: source.indexOf("world") }, "underline");
    expect(reverse).not.toBeNull();
    const reverseDoc = source.slice(0, reverse!.from) + reverse!.insert + source.slice(reverse!.to);
    expect(reverseDoc).toBe("hello <u>world</u>");
    expect(reverse!.anchor).toBeGreaterThan(reverse!.head);
    expect(reverseDoc.slice(Math.min(reverse!.anchor, reverse!.head), Math.max(reverse!.anchor, reverse!.head))).toBe("world");

    const para = "one\n\ntwo";
    const cross = planHtmlInlineToggle(para, { anchor: 0, head: para.length }, "underline");
    expect(cross).not.toBeNull();
    expect(para.slice(0, cross!.from) + cross!.insert + para.slice(cross!.to)).toBe("<u>one</u>\n\n<u>two</u>");

    const emoji = "a😀b";
    const emojiFrom = emoji.indexOf("😀");
    expect(applyPlan(emoji, emojiFrom, emojiFrom + "😀".length, (s, sel) => planHtmlInlineToggle(s, sel, "superscript"))).toBe("a<sup>😀</sup>b");
  });

  it("不支持的 HTML 不改写，周围文字照常处理；不完整的标签不渲染", () => {
    const around = "a<span class=\"x\">b</span>c";
    expect(underline(around, 0, around.length)).toBe("<u>a</u><span class=\"x\">b</span><u>c</u>");
    const attr = "<u title=\"x\">甲</u>";
    const f = attr.indexOf("甲");
    expect(planHtmlInlineToggle(attr, { anchor: f, head: f + 1 }, "underline")).toBeNull();
    expect(collectHtmlInlineStyles("<u>甲")).toEqual([]);
  });

  it("颜色只接受安全的 CSS 颜色值", () => {
    for (const valid of ["#FF4D4F", "#ff000080", "red", "currentColor", "rgb(1, 2, 3)", "hsl(120 50% 50%)"]) {
      expect(isSafeInlineColor(valid), valid).toBe(true);
    }
    for (const invalid of ["red;background:url(x)", "url(x)", "var(--x)", "rgb(calc(1))", "expression(alert(1))", "", "   "]) {
      expect(isSafeInlineColor(invalid), invalid).toBe(false);
    }
  });

  it("大小写标签、相邻元素与空元素重建后没有多余标签", () => {
    const upper = "<U>Hello</U> world";
    const [hf, ht] = rangeOf(upper, "Hello");
    expect(underline(upper, hf, ht)).toBe("Hello world");
    expect(underline("<u>a</u><u>b</u>", 3, 4)).toBe("a<u>b</u>");
    const emptyTag = "<u></u>abc";
    expect(underline(emptyTag, 0, emptyTag.length)).toBe("<u>abc</u>");
  });

  it("Markdown 链接文字可包下划线，链接目标与 wikilink 保持原样", () => {
    const link = "[文字](https://example.com)";
    expect(underline(link, 1, 3)).toBe("[<u>文字</u>](https://example.com)");
    const wiki = "甲 [[笔记|别名]] 乙";
    expect(underline(wiki, 0, wiki.length)).toBe("<u>甲</u> [[笔记|别名]] <u>乙</u>");
  });
});

let view: EditorView | null = null;
let host: HTMLDivElement | null = null;

afterEach(() => {
  view?.destroy();
  host?.remove();
  view = null;
  host = null;
  document.body.innerHTML = "";
});

async function makeView(doc: string, from = 0, to = 0): Promise<EditorView> {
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

describe("行内 HTML 样式工具栏命令与渲染", () => {
  it("工具栏命令：下划线 → 文字颜色 → 清除颜色，选区保持覆盖正文", async () => {
    const v = await makeView("hello world", 6, 11);
    applyFormatCommand(v, "underline", { sourceMode: false });
    expect(v.state.doc.toString()).toBe("hello <u>world</u>");
    expect(v.state.sliceDoc(v.state.selection.main.from, v.state.selection.main.to)).toBe("world");
    applyFormatCommand(v, "textColor:#FF4D4F" as FormatCommand, { sourceMode: false });
    expect(v.state.doc.toString()).toBe("hello <span style=\"color:#FF4D4F\"><u>world</u></span>");
    expect(v.state.sliceDoc(v.state.selection.main.from, v.state.selection.main.to)).toBe("world");
    applyFormatCommand(v, "textColor:none" as FormatCommand, { sourceMode: false });
    expect(v.state.doc.toString()).toBe("hello <u>world</u>");
    applyFormatCommand(v, "underline", { sourceMode: false });
    expect(v.state.doc.toString()).toBe("hello world");
    v.dispatch({ selection: { anchor: 1, head: 1 } });
    applyFormatCommand(v, "underline", { sourceMode: false });
    expect(v.state.doc.toString()).toBe("hello world");
  });

  it("工具栏命令：上标与下标互斥，上标可再次移除", async () => {
    const v = await makeView("H2O", 1, 2);
    applyFormatCommand(v, "subscript", { sourceMode: false });
    expect(v.state.doc.toString()).toBe("H<sub>2</sub>O");
    applyFormatCommand(v, "superscript", { sourceMode: false });
    expect(v.state.doc.toString()).toBe("H<sup>2</sup>O");
    applyFormatCommand(v, "superscript", { sourceMode: false });
    expect(v.state.doc.toString()).toBe("H2O");
  });

  it("渲染：隐藏受支持 HTML 标签并套用对应样式（含嵌套颜色与下划线）", async () => {
    const v = await makeView("<u>下划</u> <sup>上</sup> <sub>下</sub> <span style=\"color:#FF4D4F\">红</span> <span style=\"color:#40A9FF\"><u>嵌套</u></span> **粗体**");
    const dom = v.contentDOM;
    expect(dom.textContent).toBe("下划 上 下 红 嵌套 粗体");
    expect(dom.querySelectorAll(".cm-lp-underline").length).toBe(2);
    expect(dom.querySelectorAll(".cm-lp-sup").length).toBe(1);
    expect(dom.querySelectorAll(".cm-lp-sub").length).toBe(1);
    expect(dom.querySelectorAll(".cm-lp-color").length).toBe(2);
    const colorEl = dom.querySelector<HTMLElement>(".cm-lp-color");
    expect(colorEl?.style.color).toBe("rgb(255, 77, 79)");
    expect(colorEl?.getAttribute("style") ?? "").toContain("color");
    expect(dom.querySelector(".cm-lp-strong")?.textContent).toBe("粗体");
  });
});
