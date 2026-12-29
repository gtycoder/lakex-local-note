/**
 * 行内格式 marks 纯逻辑测试（261229）：
 * 用无头 Milkdown（enableView(false)）跑真实 remark 解析 + mark 解析 + serializer 往返，
 * 并覆盖颜色/字号合法性、嵌套/同类覆盖、非目标与畸形 HTML 保留、preserveSource 块级保留、命令语义、
 * DOM（剪贴板）parseDOM/toDOM 映射，以及与 obsidianSyntax 的共存。
 */
import {
  Editor,
  commandsCtx,
  defaultValueCtx,
  documentSerializerCtx,
  editorStateCtx,
  markdownSourceKey,
  parserCtx,
  preserveSourceCtx,
  schemaCtx,
  serializerCtx,
} from "@milkdown/kit/core";
import { commonmark } from "@milkdown/kit/preset/commonmark";
import { gfm } from "@milkdown/kit/preset/gfm";
import type { MilkdownPlugin } from "@milkdown/kit/ctx";
import type { Node as ProseNode } from "@milkdown/kit/prose/model";
import { EditorState, TextSelection, type Command } from "@milkdown/kit/prose/state";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { obsidianSyntax } from "./obsidianSyntax";
import {
  INLINE_MARK_IDS,
  clearBackgroundColorCommand,
  clearFontSizeCommand,
  clearInlineFormatCommand,
  clearTextColorCommand,
  isValidInlineFontSize,
  inlineFormatMarks,
  isValidInlineColor,
  normalizeInlineColor,
  normalizeInlineFontSize,
  setBackgroundColorCommand,
  setFontSizeCommand,
  setTextColorCommand,
  toggleSubscriptCommand,
  toggleSuperscriptCommand,
  toggleUnderlineCommand,
} from "./inlineFormatMarks";

interface Pipeline {
  editor: Editor;
  parse: (markdown: string) => ProseNode;
  serialize: (doc: ProseNode) => string;
}

let pipeline: Pipeline;

type PluginInput = MilkdownPlugin | readonly MilkdownPlugin[];

async function withEditor<T>(
  markdown: string,
  fn: (editor: Editor) => T | Promise<T>,
  options: { preserveSource?: boolean; plugins?: readonly PluginInput[] } = {}
): Promise<T> {
  const editor = Editor.make();
  editor.enableView(false);
  editor.config((ctx) => {
    ctx.set(defaultValueCtx, markdown);
    if (options.preserveSource) ctx.set(preserveSourceCtx, true);
  });
  editor.use(commonmark);
  editor.use(gfm);
  // 模拟实际宿主：obsidianSyntax 等额外插件先注册，本扩展后注册。
  for (const plugin of options.plugins ?? []) editor.use(plugin);
  editor.use(inlineFormatMarks);
  await editor.create();
  try {
    return await fn(editor);
  } finally {
    await editor.destroy().catch(() => {});
  }
}

beforeAll(async () => {
  const editor = Editor.make();
  editor.enableView(false);
  editor.config((ctx) => {
    ctx.set(defaultValueCtx, "");
  });
  editor.use(commonmark);
  editor.use(gfm);
  editor.use(inlineFormatMarks);
  await editor.create();
  pipeline = {
    editor,
    parse: editor.ctx.get(parserCtx),
    serialize: editor.ctx.get(serializerCtx),
  };
});

afterAll(async () => {
  await pipeline.editor.destroy().catch(() => {});
});

/** 序列化结果（去掉文档末尾换行，便于断言单段/多段内容）。 */
function canonical(markdown: string): string {
  return pipeline.serialize(pipeline.parse(markdown)).trimEnd();
}

function serializeState(state: EditorState): string {
  return pipeline.serialize(state.doc).trimEnd();
}

function markSummary(mark: { type: { name: string }; attrs: Record<string, unknown> }): string {
  switch (mark.type.name) {
    case INLINE_MARK_IDS.textColor:
      return "textColor:" + String(mark.attrs.color);
    case INLINE_MARK_IDS.fontSize:
      return "fontSize:" + String(mark.attrs.size);
    case INLINE_MARK_IDS.backgroundColor:
      return "backgroundColor:" + String(mark.attrs.color);
    case INLINE_MARK_IDS.underline:
      return "underline";
    case INLINE_MARK_IDS.superscript:
      return "superscript";
    case INLINE_MARK_IDS.subscript:
      return "subscript";
    default:
      return mark.type.name;
  }
}

interface InlineRun {
  text: string;
  marks: string[];
}

/** 按 ProseMirror 中的文本节点收集正文与 mark（HTML atom 节点不计入 text run）。 */
function inlineRuns(doc: ProseNode): InlineRun[] {
  const runs: InlineRun[] = [];
  doc.descendants((node) => {
    if (!node.isText) return;
    runs.push({
      text: node.text ?? "",
      marks: node.marks.map((mark) => markSummary(mark as never)).sort(),
    });
  });
  return runs;
}

function storedMarkLabels(state: EditorState): string[] {
  return (state.storedMarks ?? []).map((mark) => markSummary(mark as never)).sort();
}

/** 仅用于单段文本：按子串定位选区，返回带选区的 EditorState。 */
function stateWithSelection(markdown: string, needle: string): EditorState {
  const schema = pipeline.editor.ctx.get(schemaCtx);
  const doc = pipeline.parse(markdown);
  const at = needle ? doc.textContent.indexOf(needle) : 0;
  if (at < 0) throw new Error("selection needle not found: " + needle);
  const from = 1 + at;
  const selection = TextSelection.create(doc, from, from + needle.length);
  return EditorState.create({ schema, doc, selection });
}

interface CommandResult {
  ok: boolean;
  state: EditorState;
  dispatched: boolean;
}

function runCommand(state: EditorState, command: Command): CommandResult {
  let next = state;
  let dispatched = false;
  const ok = command(state, (tr) => {
    dispatched = true;
    next = state.apply(tr);
  });
  return { ok, state: next, dispatched };
}

function commands() {
  return pipeline.editor.ctx.get(commandsCtx);
}

/* -------------------------------------------------------------------------- */
/* 颜色合法性                                                                  */
/* -------------------------------------------------------------------------- */

describe("normalizeInlineColor / isValidInlineColor 颜色合法性", () => {
  it.each([
    ["#f00", "#ff0000"],
    ["#F00A", "#ff0000aa"],
    ["#FF4D4F", "#ff4d4f"],
    ["#ff000080", "#ff000080"],
    ["#ff0000ff", "#ff0000"],
    [" #AbC ", "#aabbcc"],
    ["red", "#ff0000"],
    ["RebeccaPurple", "#663399"],
    ["grey", "#808080"],
    ["rgb(255, 0, 0)", "#ff0000"],
    ["rgb(0,0,0)", "#000000"],
    ["rgba(255, 0, 0, 0.5)", "#ff000080"],
    ["rgba(0, 0, 0, 0)", "#00000000"],
  ])("规范化 %j → %s", (input, expected) => {
    expect(normalizeInlineColor(input)).toBe(expected);
    expect(isValidInlineColor(input)).toBe(true);
  });

  it.each([
    "",
    "   ",
    null,
    undefined,
    42,
    {},
    "#12",
    "#12345",
    "#1234567",
    "#gg0000",
    "transparent",
    "currentColor",
    "rgb(256, 0, 0)",
    "rgba(0, 0, 0, 2)",
    "rgb(1 2 3)",
    "red;background:url(x)",
    "red !important",
    "url(javascript:alert(1))",
    "var(--x)",
    "color:red",
    "#ff0000;color:blue",
  ])("拒绝非法颜色 %j", (input) => {
    expect(normalizeInlineColor(input)).toBeNull();
    expect(isValidInlineColor(input)).toBe(false);
  });
});

describe("normalizeInlineFontSize / isValidInlineFontSize 字号合法性", () => {
  it.each([
    [18, "18px"],
    ["22px", "22px"],
    [" 29PX ", "29px"],
    ["8px", "8px"],
    ["48px", "48px"],
    ["96px", "96px"],
    ["018px", "18px"],
  ])("规范化 %j → %s", (input, expected) => {
    expect(normalizeInlineFontSize(input)).toBe(expected);
    expect(isValidInlineFontSize(input)).toBe(true);
  });

  it.each([
    "",
    "   ",
    null,
    undefined,
    18.5,
    "7px",
    "97px",
    "0px",
    "-12px",
    "18.5px",
    "1.2em",
    "120%",
    "12pt",
    "18",
    "abc",
    "12px; color:red",
    "font-size:18px",
    "18px !important",
    "var(--x)",
  ])("拒绝非法字号 %j", (input) => {
    expect(normalizeInlineFontSize(input)).toBeNull();
    expect(isValidInlineFontSize(input)).toBe(false);
  });
});

/* -------------------------------------------------------------------------- */
/* 解析 + 序列化往返                                                           */
/* -------------------------------------------------------------------------- */

interface RoundTripCase {
  name: string;
  input: string;
  output: string;
  runs: InlineRun[];
}

const ROUND_TRIPS: RoundTripCase[] = [
  {
    name: "span 文字颜色（3 位 hex 规范化）",
    input: '<span style="color:#f00">red</span>',
    output: '<span style="color:#ff0000">red</span>',
    runs: [{ text: "red", marks: ["textColor:#ff0000"] }],
  },
  {
    name: "font 命名色转为 canonical span",
    input: '<font color="red">red</font>',
    output: '<span style="color:#ff0000">red</span>',
    runs: [{ text: "red", marks: ["textColor:#ff0000"] }],
  },
  {
    name: "mark 背景色",
    input: '<mark style="background-color:#ff0">hi</mark>',
    output: '<mark style="background-color:#ffff00">hi</mark>',
    runs: [{ text: "hi", marks: ["backgroundColor:#ffff00"] }],
  },
  {
    name: "span 背景色归一到 mark",
    input: '<span style="background-color:#ff0">hi</span>',
    output: '<mark style="background-color:#ffff00">hi</mark>',
    runs: [{ text: "hi", marks: ["backgroundColor:#ffff00"] }],
  },
  {
    name: "下划线 / 上标 / 下标",
    input: "<u>under</u> <sup>2</sup> <sub>1</sub>",
    output: "<u>under</u> <sup>2</sup> <sub>1</sub>",
    runs: [
      { text: "under", marks: ["underline"] },
      { text: " ", marks: [] },
      { text: "2", marks: ["superscript"] },
      { text: " ", marks: [] },
      { text: "1", marks: ["subscript"] },
    ],
  },
  {
    name: "同一 span 同时设置文字色与背景色",
    input: '<span style="color:#FF0000; background-color:#FFFF00">both</span>',
    output: '<mark style="background-color:#ffff00"><span style="color:#ff0000">both</span></mark>',
    runs: [{ text: "both", marks: ["backgroundColor:#ffff00", "textColor:#ff0000"] }],
  },
  {
    name: "颜色内嵌套下划线",
    input: '<span style="color:#f00">a <u>b</u> c</span>',
    output: '<span style="color:#ff0000">a <u>b</u> c</span>',
    runs: [
      { text: "a ", marks: ["textColor:#ff0000"] },
      { text: "b", marks: ["textColor:#ff0000", "underline"] },
      { text: " c", marks: ["textColor:#ff0000"] },
    ],
  },
  {
    name: "同类颜色嵌套按最内层拆分为相邻 span",
    input: '<span style="color:#f00">a<span style="color:#0f0">b</span>c</span>',
    output: '<span style="color:#ff0000">a</span><span style="color:#00ff00">b</span><span style="color:#ff0000">c</span>',
    runs: [
      { text: "a", marks: ["textColor:#ff0000"] },
      { text: "b", marks: ["textColor:#00ff00"] },
      { text: "c", marks: ["textColor:#ff0000"] },
    ],
  },
  {
    name: "同名下划线嵌套合并",
    input: "<u>a<u>b</u>c</u>",
    output: "<u>abc</u>",
    runs: [{ text: "abc", marks: ["underline"] }],
  },
  {
    name: "颜色包住 Markdown 粗体（Markdown 标记在外层）",
    input: '<span style="color:#f00">a **b** c</span>',
    output: '<span style="color:#ff0000">a **b** c</span>',
    runs: [
      { text: "a ", marks: ["textColor:#ff0000"] },
      { text: "b", marks: ["strong", "textColor:#ff0000"] },
      { text: " c", marks: ["textColor:#ff0000"] },
    ],
  },
  {
    name: "粗体包颜色归一为颜色在外",
    input: '**<span style="color:#f00">a</span>**',
    output: '<span style="color:#ff0000">**a**</span>',
    runs: [{ text: "a", marks: ["strong", "textColor:#ff0000"] }],
  },
  {
    name: "颜色包住链接",
    input: '<span style="color:#f00">[x](https://example.com)</span>',
    output: '<span style="color:#ff0000">[x](https://example.com)</span>',
    runs: [{ text: "x", marks: ["link", "textColor:#ff0000"] }],
  },
  {
    name: "颜色包住行内代码",
    input: '<span style="color:#f00">\x60code\x60</span>',
    output: '<span style="color:#ff0000">\x60code\x60</span>',
    runs: [{ text: "code", marks: ["inlineCode", "textColor:#ff0000"] }],
  },
  {
    name: "颜色包住非目标 HTML（kbd）",
    input: '<span style="color:#f00">press <kbd>K</kbd> now</span>',
    output: '<span style="color:#ff0000">press <kbd>K</kbd> now</span>',
    runs: [
      { text: "press ", marks: ["textColor:#ff0000"] },
      { text: "K", marks: ["textColor:#ff0000"] },
      { text: " now", marks: ["textColor:#ff0000"] },
    ],
  },
  {
    name: "非目标 HTML（kbd）包住颜色",
    input: '<kbd>a <span style="color:#f00">b</span> c</kbd>',
    output: '<kbd>a <span style="color:#ff0000">b</span> c</kbd>',
    runs: [
      { text: "a ", marks: [] },
      { text: "b", marks: ["textColor:#ff0000"] },
      { text: " c", marks: [] },
    ],
  },
  {
    name: "下划线包粗体",
    input: "<u>**a**</u>",
    output: "<u>**a**</u>",
    runs: [{ text: "a", marks: ["strong", "underline"] }],
  },
  {
    name: "rgb() 颜色规范化",
    input: '<span style="color:rgb(255, 0, 0)">x</span>',
    output: '<span style="color:#ff0000">x</span>',
    runs: [{ text: "x", marks: ["textColor:#ff0000"] }],
  },
  {
    name: "标签 / 属性 / 颜色大小写不敏感",
    input: '<SPAN STYLE="COLOR: #F00">x</SPAN>',
    output: '<span style="color:#ff0000">x</span>',
    runs: [{ text: "x", marks: ["textColor:#ff0000"] }],
  },
  {
    name: "8 位 hex 保留 alpha",
    input: '<span style="color:#ff000080">x</span>',
    output: '<span style="color:#ff000080">x</span>',
    runs: [{ text: "x", marks: ["textColor:#ff000080"] }],
  },
  {
    name: "mark 同时带背景色与文字色",
    input: '<mark style="background-color:#ff0; color:#f00">x</mark>',
    output: '<mark style="background-color:#ffff00"><span style="color:#ff0000">x</span></mark>',
    runs: [{ text: "x", marks: ["backgroundColor:#ffff00", "textColor:#ff0000"] }],
  },
  {
    name: "相邻颜色 span",
    input: '<span style="color:#f00">a</span> <span style="color:#0f0">b</span>',
    output: '<span style="color:#ff0000">a</span> <span style="color:#00ff00">b</span>',
    runs: [
      { text: "a", marks: ["textColor:#ff0000"] },
      { text: " ", marks: [] },
      { text: "b", marks: ["textColor:#00ff00"] },
    ],
  },
  {
    name: "span 字号（px 规范化）",
    input: '<span style="font-size:18px">big</span>',
    output: '<span style="font-size:18px">big</span>',
    runs: [{ text: "big", marks: ["fontSize:18px"] }],
  },
  {
    name: "字号标签 / 属性 / 单位大小写不敏感",
    input: '<SPAN STYLE="FONT-SIZE: 22PX">x</SPAN>',
    output: '<span style="font-size:22px">x</span>',
    runs: [{ text: "x", marks: ["fontSize:22px"] }],
  },
  {
    name: "同一 span 同时设置文字色与字号",
    input: '<span style="color:#F00; font-size:22px">both</span>',
    output: '<span style="color:#ff0000"><span style="font-size:22px">both</span></span>',
    runs: [{ text: "both", marks: ["fontSize:22px", "textColor:#ff0000"] }],
  },
  {
    name: "嵌套 span：颜色在外、字号在内（Obsidian 可识别的内联 HTML）",
    input: '<span style="color:#f00"><span style="font-size:18px">x</span></span>',
    output: '<span style="color:#ff0000"><span style="font-size:18px">x</span></span>',
    runs: [{ text: "x", marks: ["fontSize:18px", "textColor:#ff0000"] }],
  },
  {
    name: "同一 span 同时设置背景色 / 文字色 / 字号",
    input: '<span style="color:#f00; font-size:22px; background-color:#ff0">both</span>',
    output: '<mark style="background-color:#ffff00"><span style="color:#ff0000"><span style="font-size:22px">both</span></span></mark>',
    runs: [{ text: "both", marks: ["backgroundColor:#ffff00", "fontSize:22px", "textColor:#ff0000"] }],
  },
  {
    name: "字号 + 下划线 + 粗体（nested 顺序稳定）",
    input: '<span style="font-size:24px"><u>**big**</u></span>',
    output: '<span style="font-size:24px"><u>**big**</u></span>',
    runs: [{ text: "big", marks: ["fontSize:24px", "strong", "underline"] }],
  },
  {
    name: "同类字号嵌套按最内层拆分为相邻 span",
    input: '<span style="font-size:18px">a<span style="font-size:22px">b</span>c</span>',
    output: '<span style="font-size:18px">a</span><span style="font-size:22px">b</span><span style="font-size:18px">c</span>',
    runs: [
      { text: "a", marks: ["fontSize:18px"] },
      { text: "b", marks: ["fontSize:22px"] },
      { text: "c", marks: ["fontSize:18px"] },
    ],
  },
  {
    name: "字号包住 Markdown 粗体",
    input: '<span style="font-size:18px">a **b** c</span>',
    output: '<span style="font-size:18px">a **b** c</span>',
    runs: [
      { text: "a ", marks: ["fontSize:18px"] },
      { text: "b", marks: ["fontSize:18px", "strong"] },
      { text: " c", marks: ["fontSize:18px"] },
    ],
  },
];

describe("Markdown 解析 + canonical 序列化往返", () => {
  it.each(ROUND_TRIPS)("$name", ({ input, output, runs }) => {
    const doc = pipeline.parse(input);
    expect(inlineRuns(doc)).toEqual(runs);
    const serialized = pipeline.serialize(doc).trimEnd();
    expect(serialized).toBe(output);

    // 再解析一次：mark 不变且输出幂等（未编辑块由 preserveSource 保留，这里是规范化后的稳定态）。
    const reparsed = pipeline.parse(serialized);
    expect(inlineRuns(reparsed)).toEqual(runs);
    expect(pipeline.serialize(reparsed).trimEnd()).toBe(serialized);
  });
});

/* -------------------------------------------------------------------------- */
/* 非目标 / 畸形 HTML 保留                                                     */
/* -------------------------------------------------------------------------- */

const RAW_HTML_CASES: Array<{ name: string; input: string }> = [
  { name: "普通 span（带 class）", input: '<span class="x">plain</span>' },
  { name: "kbd", input: "<kbd>Ctrl</kbd>" },
  { name: "无 style 的 mark", input: "<mark>plain</mark>" },
  { name: "带属性的 u", input: '<u class="x">u</u>' },
  { name: "u 带 style", input: '<u style="color:red">x</u>' },
  { name: "font 带额外属性", input: '<font color="red" face="Arial">x</font>' },
  { name: "span 带额外属性", input: '<span data-x="1" style="color:#f00">x</span>' },
  { name: "span 带额外样式声明", input: '<span style="color:#f00; font-weight:bold">x</span>' },
  { name: "字号使用非整数 px", input: '<span style="font-size:18.5px">x</span>' },
  { name: "字号使用 em", input: '<span style="font-size:1.2em">x</span>' },
  { name: "字号使用百分比", input: '<span style="font-size:120%">x</span>' },
  { name: "字号越界", input: '<span style="font-size:200px">x</span>' },
  { name: "字号为零", input: '<span style="font-size:0">x</span>' },
  { name: "字号带额外样式声明", input: '<span style="font-size:18px; font-weight:bold">x</span>' },
  { name: "font size 标签属性", input: '<font size="5">x</font>' },
  { name: "span 使用 background 简写", input: '<span style="color: #f00; background: #0f0">x</span>' },
  { name: "mark 使用 background 简写", input: '<mark style="background:#ff0">x</mark>' },
  { name: "css 注入值", input: '<span style="color:url(javascript:alert(1))">x</span>' },
  { name: "css 变量", input: '<span style="color:var(--x)">x</span>' },
  { name: "!important", input: '<span style="color:red !important">x</span>' },
  { name: "空目标标签", input: '<span style="color:#f00"></span>' },
  { name: "未闭合目标标签", input: '<span style="color:#f00">unclosed' },
  { name: "开闭标签不匹配", input: '<span style="color:#f00">x</font>' },
  { name: "错位嵌套的 u/span", input: "<u>a</span>" },
  { name: "块级 HTML 内的目标标签", input: '<div><span style="color:#f00">block</span></div>' },
  { name: "HTML 注释", input: "<!-- keep comment -->" },
  { name: "br 标签", input: "x<br>y" },
];

describe("非目标 / 畸形标签保持原样，不产生 mark", () => {
  it.each(RAW_HTML_CASES)("$name", ({ input }) => {
    const doc = pipeline.parse(input);
    expect(inlineRuns(doc).every((run) => run.marks.length === 0)).toBe(true);
    const serialized = pipeline.serialize(doc).trimEnd();
    expect(serialized).toBe(input);
    expect(canonical(serialized)).toBe(input);
  });

  it("错位嵌套保持原始 HTML 与文本顺序", () => {
    const input = '<span style="color:#f00">a <u>b</span> c</u>';
    expect(canonical(input)).toBe(input);
    expect(inlineRuns(pipeline.parse(input)).map((run) => run.text).join("")).toBe("a b c");
  });

  it("原始 HTML 包住目标标签时只规范化内部目标标签", () => {
    const cases: Array<[string, string]> = [
      ['<span class="x"><span style="color:#f00">a</span></span>', '<span class="x"><span style="color:#ff0000">a</span></span>'],
      ['<span style="color:#f00"><span class="x">a</span></span>', '<span style="color:#ff0000"><span class="x">a</span></span>'],
      ['<span class="x">a <span style="color:#f00">b</span> c</span>', '<span class="x">a <span style="color:#ff0000">b</span> c</span>'],
      ['<span style="font-size:1.2em"><span style="color:#f00">x</span></span>', '<span style="font-size:1.2em"><span style="color:#ff0000">x</span></span>'],
      ['<span style="font-size:18.5px">a <span style="font-size:22px">b</span> c</span>', '<span style="font-size:18.5px">a <span style="font-size:22px">b</span> c</span>'],
      ["<u><i>a</i></u>", "<u><i>a</i></u>"],
      ['<span style="color:#f00">a <em>b</em> c</span>', '<span style="color:#ff0000">a <em>b</em> c</span>'],
    ];
    for (const [input, output] of cases) {
      expect(canonical(input)).toBe(output);
    }
  });
});

/* -------------------------------------------------------------------------- */
/* preserveSource：未编辑块逐字节保留                                           */
/* -------------------------------------------------------------------------- */

function markdownOf(editor: Editor, state: EditorState): string {
  return editor.ctx.get(documentSerializerCtx)(state.doc, markdownSourceKey.getState(state));
}

function blockStart(doc: ProseNode, index: number): number {
  let pos = 0;
  for (let i = 0; i < index; i++) pos += doc.child(i).nodeSize;
  return pos;
}

/** 在指定顶层块末尾插入文本（单段 textblock 场景）。 */
function insertAtBlockEnd(state: EditorState, index: number, text: string): EditorState {
  const start = blockStart(state.doc, index);
  const end = start + 1 + state.doc.child(index).content.size;
  return state.apply(state.tr.insertText(text, end));
}

const PRESERVE_SOURCE = [
  "# 标题",
  '<font color="red">红色</font> 与 <span style="color:#0F0">绿色</span> 和 **粗体**',
  '<mark style="background-color:#ff0">高亮</mark> 与 <u>下划线</u>',
  "<kbd>Ctrl</kbd> 普通块",
  "普通段落",
].join("\n\n");

describe("preserveSource 未编辑块保留", () => {
  it("未编辑文档逐字节返回原文（含 font/mark/原样 HTML）", async () => {
    await withEditor(
      PRESERVE_SOURCE,
      (editor) => {
        const state = editor.ctx.get(editorStateCtx);
        expect(markdownOf(editor, state)).toBe(PRESERVE_SOURCE);
      },
      { preserveSource: true }
    );
  });

  it("编辑普通块时，带标记块与非目标 HTML 块保持原文", async () => {
    await withEditor(
      PRESERVE_SOURCE,
      (editor) => {
        let state = editor.ctx.get(editorStateCtx);
        state = insertAtBlockEnd(state, 4, "!");
        const out = markdownOf(editor, state);
        expect(out).toContain("普通段落!");
        expect(out).toContain("# 标题");
        expect(out).toContain('<font color="red">红色</font>');
        expect(out).toContain('<span style="color:#0F0">绿色</span>');
        expect(out).toContain('<mark style="background-color:#ff0">高亮</mark>');
        expect(out).toContain("<u>下划线</u>");
        expect(out).toContain("<kbd>Ctrl</kbd> 普通块");
      },
      { preserveSource: true }
    );
  });

  it("只重写被编辑的带标记块，其它带标记块仍保留原文", async () => {
    await withEditor(
      PRESERVE_SOURCE,
      (editor) => {
        let state = editor.ctx.get(editorStateCtx);
        state = insertAtBlockEnd(state, 1, "!");
        const out = markdownOf(editor, state);
        // 被编辑的块按 canonical 语法重写
        expect(out).toContain('<span style="color:#ff0000">红色</span>');
        expect(out).toContain('<span style="color:#00ff00">绿色</span>');
        expect(out).toContain("**粗体!**");
        expect(out).not.toContain('<font color="red">');
        // 其它块逐字节保留
        expect(out).toContain('<mark style="background-color:#ff0">高亮</mark> 与 <u>下划线</u>');
        expect(out).toContain("<kbd>Ctrl</kbd> 普通块");
        expect(out).toContain("普通段落");
      },
      { preserveSource: true }
    );
  });

  it("未配对/非目标 HTML 与普通块在其它块编辑后仍保留原文", async () => {
    const source = [
      '<span class="x">raw</span>',
      '<span style="color:#f00">unclosed',
      "普通段落",
    ].join("\n\n");
    await withEditor(
      source,
      (editor) => {
        let state = editor.ctx.get(editorStateCtx);
        expect(markdownOf(editor, state)).toBe(source);
        state = insertAtBlockEnd(state, 2, "!");
        const out = markdownOf(editor, state);
        expect(out).toContain('<span class="x">raw</span>');
        expect(out).toContain('<span style="color:#f00">unclosed');
        expect(out).toContain("普通段落!");
      },
      { preserveSource: true }
    );
  });
});

/* -------------------------------------------------------------------------- */
/* 命令                                                                        */
/* -------------------------------------------------------------------------- */

describe("命令：颜色 / 背景色 / 下划线 / 上下标", () => {
  it("设置文字色与背景色，按 canonical 顺序嵌套", () => {
    let state = stateWithSelection("hello world", "world");
    let result = runCommand(state, commands().get(setTextColorCommand.key)("#F00"));
    expect(result.ok).toBe(true);
    expect(serializeState(result.state)).toBe('hello <span style="color:#ff0000">world</span>');

    state = result.state;
    result = runCommand(state, commands().get(setBackgroundColorCommand.key)("yellow"));
    expect(result.ok).toBe(true);
    expect(serializeState(result.state)).toBe(
      'hello <mark style="background-color:#ffff00"><span style="color:#ff0000">world</span></mark>'
    );
    expect(inlineRuns(result.state.doc)[1]).toEqual({
      text: "world",
      marks: ["backgroundColor:#ffff00", "textColor:#ff0000"],
    });
  });

  it("非法颜色返回 false，不派发事务、不改文档", () => {
    const state = stateWithSelection("hello world", "world");
    const result = runCommand(state, commands().get(setTextColorCommand.key)("not-a-color"));
    expect(result.ok).toBe(false);
    expect(result.dispatched).toBe(false);
    expect(result.state.doc.eq(state.doc)).toBe(true);

    const bgResult = runCommand(state, commands().get(setBackgroundColorCommand.key)("#f00; background:url(x)"));
    expect(bgResult.ok).toBe(false);
    expect(bgResult.dispatched).toBe(false);
  });

  it("再次设置颜色替换旧颜色而不是叠加", () => {
    let state = stateWithSelection("hello world", "world");
    state = runCommand(state, commands().get(setTextColorCommand.key)("#f00")).state;
    const result = runCommand(state, commands().get(setTextColorCommand.key)("#0f0"));
    expect(result.ok).toBe(true);
    expect(inlineRuns(result.state.doc)[1]).toEqual({ text: "world", marks: ["textColor:#00ff00"] });
    expect(serializeState(result.state)).toBe('hello <span style="color:#00ff00">world</span>');
  });

  it("设置/清除字号：整数 px、与颜色/下划线独立共存；非法字号拒绝", () => {
    let state = stateWithSelection("hello world", "world");
    let result = runCommand(state, commands().get(setFontSizeCommand.key)(22));
    expect(result.ok).toBe(true);
    expect(serializeState(result.state)).toBe('hello <span style="font-size:22px">world</span>');
    expect(inlineRuns(result.state.doc)[1]).toEqual({ text: "world", marks: ["fontSize:22px"] });

    // 颜色在外、字号在内；再设置字号替换旧字号而不是叠加。
    state = runCommand(result.state, commands().get(setTextColorCommand.key)("#f00")).state;
    expect(serializeState(state)).toBe('hello <span style="color:#ff0000"><span style="font-size:22px">world</span></span>');
    state = runCommand(state, commands().get(setFontSizeCommand.key)("29px")).state;
    expect(serializeState(state)).toBe('hello <span style="color:#ff0000"><span style="font-size:29px">world</span></span>');
    expect(inlineRuns(state.doc)[1]).toEqual({ text: "world", marks: ["fontSize:29px", "textColor:#ff0000"] });

    // 清除颜色保留字号；再设置颜色后清除字号，保留颜色。
    state = runCommand(state, commands().get(clearTextColorCommand.key)()).state;
    expect(serializeState(state)).toBe('hello <span style="font-size:29px">world</span>');
    state = runCommand(state, commands().get(setTextColorCommand.key)("#0f0")).state;
    state = runCommand(state, commands().get(clearFontSizeCommand.key)()).state;
    expect(serializeState(state)).toBe('hello <span style="color:#00ff00">world</span>');

    // 字号与下划线互不影响；清除字号后下划线仍在。
    state = runCommand(state, commands().get(setFontSizeCommand.key)("18px")).state;
    state = runCommand(state, commands().get(toggleUnderlineCommand.key)()).state;
    expect(serializeState(state)).toBe('hello <span style="color:#00ff00"><span style="font-size:18px"><u>world</u></span></span>');
    state = runCommand(state, commands().get(setFontSizeCommand.key)(null)).state;
    expect(serializeState(state)).toBe('hello <span style="color:#00ff00"><u>world</u></span>');
  });

  it("非法字号返回 false，不派发事务、不改文档", () => {
    const state = stateWithSelection("hello world", "world");
    for (const bad of [200, 7, "18.5px", "1.2em", "120%", "abc", "12px; color:red"]) {
      const result = runCommand(state, commands().get(setFontSizeCommand.key)(bad));
      expect(result.ok).toBe(false);
      expect(result.dispatched).toBe(false);
      expect(result.state.doc.eq(state.doc)).toBe(true);
    }
  });

  it("toggleMark 下划线可反复切换，且不影响颜色", () => {
    let state = stateWithSelection("hello world", "world");
    state = runCommand(state, commands().get(setTextColorCommand.key)("#f00")).state;
    let result = runCommand(state, commands().get(toggleUnderlineCommand.key)());
    expect(result.ok).toBe(true);
    expect(inlineRuns(result.state.doc)[1].marks).toEqual(["textColor:#ff0000", "underline"]);
    expect(serializeState(result.state)).toBe('hello <span style="color:#ff0000"><u>world</u></span>');

    result = runCommand(result.state, commands().get(toggleUnderlineCommand.key)());
    expect(result.ok).toBe(true);
    expect(inlineRuns(result.state.doc)[1].marks).toEqual(["textColor:#ff0000"]);
  });

  it("上标 / 下标互斥：切换下标会替换上标", () => {
    let state = stateWithSelection("hello world", "world");
    state = runCommand(state, commands().get(toggleSuperscriptCommand.key)()).state;
    expect(inlineRuns(state.doc)[1].marks).toEqual(["superscript"]);
    expect(serializeState(state)).toBe("hello <sup>world</sup>");

    state = runCommand(state, commands().get(toggleSubscriptCommand.key)()).state;
    expect(inlineRuns(state.doc)[1].marks).toEqual(["subscript"]);
    expect(serializeState(state)).toBe("hello <sub>world</sub>");

    state = runCommand(state, commands().get(toggleSubscriptCommand.key)()).state;
    expect(inlineRuns(state.doc)).toEqual([{ text: "hello world", marks: [] }]);
    expect(serializeState(state)).toBe("hello world");
  });

  it("清除文字色 / 背景色只移除对应 mark，保留其它格式", () => {
    let state = stateWithSelection("hello world", "world");
    state = runCommand(state, commands().get(setTextColorCommand.key)("#f00")).state;
    state = runCommand(state, commands().get(setBackgroundColorCommand.key)("#ff0")).state;
    state = runCommand(state, commands().get(setFontSizeCommand.key)(22)).state;
    state = runCommand(state, commands().get(toggleUnderlineCommand.key)()).state;
    expect(inlineRuns(state.doc)[1].marks).toEqual([
      "backgroundColor:#ffff00",
      "fontSize:22px",
      "textColor:#ff0000",
      "underline",
    ]);

    // clearTextColorCommand
    let result = runCommand(state, commands().get(clearTextColorCommand.key)());
    expect(result.ok).toBe(true);
    expect(inlineRuns(result.state.doc)[1].marks).toEqual(["backgroundColor:#ffff00", "fontSize:22px", "underline"]);

    // setTextColorCommand(null) 等价于清除
    state = runCommand(result.state, commands().get(setTextColorCommand.key)("#0f0")).state;
    state = runCommand(state, commands().get(setTextColorCommand.key)(null)).state;
    expect(inlineRuns(state.doc)[1].marks).toEqual(["backgroundColor:#ffff00", "fontSize:22px", "underline"]);

    // clearBackgroundColorCommand
    state = runCommand(state, commands().get(clearBackgroundColorCommand.key)()).state;
    expect(inlineRuns(state.doc)[1].marks).toEqual(["fontSize:22px", "underline"]);
    expect(serializeState(state)).toBe('hello <span style="font-size:22px"><u>world</u></span>');

    // clearFontSizeCommand
    state = runCommand(state, commands().get(clearFontSizeCommand.key)()).state;
    expect(inlineRuns(state.doc)[1].marks).toEqual(["underline"]);
    expect(serializeState(state)).toBe("hello <u>world</u>");
  });

  it("clearInlineFormatCommand 清除选区上的全部六种格式（含字号）", () => {
    let state = stateWithSelection("hello world", "world");
    state = runCommand(state, commands().get(setTextColorCommand.key)("#f00")).state;
    state = runCommand(state, commands().get(setBackgroundColorCommand.key)("#ff0")).state;
    state = runCommand(state, commands().get(setFontSizeCommand.key)(32)).state;
    state = runCommand(state, commands().get(toggleUnderlineCommand.key)()).state;
    state = runCommand(state, commands().get(toggleSuperscriptCommand.key)()).state;
    expect(inlineRuns(state.doc)[1].marks).toEqual([
      "backgroundColor:#ffff00",
      "fontSize:32px",
      "superscript",
      "textColor:#ff0000",
      "underline",
    ]);

    const cleared = runCommand(state, commands().get(clearInlineFormatCommand.key)());
    expect(cleared.ok).toBe(true);
    expect(inlineRuns(cleared.state.doc)).toEqual([{ text: "hello world", marks: [] }]);
    expect(serializeState(cleared.state)).toBe("hello world");
  });

  it("空选区：设置/清除颜色写入 storedMarks，后续输入生效", () => {
    const caret = stateWithSelection("hello world", "");
    const setColor = runCommand(caret, commands().get(setTextColorCommand.key)("#f00"));
    expect(setColor.ok).toBe(true);
    expect(storedMarkLabels(setColor.state)).toEqual(["textColor:#ff0000"]);

    const typed = setColor.state.apply(setColor.state.tr.insertText("X", 1));
    expect(inlineRuns(typed.doc)).toEqual([
      { text: "X", marks: ["textColor:#ff0000"] },
      { text: "hello world", marks: [] },
    ]);

    const cleared = runCommand(setColor.state, commands().get(clearTextColorCommand.key)());
    expect(cleared.ok).toBe(true);
    expect(storedMarkLabels(cleared.state)).toEqual([]);
  });

  it("空选区：字号写入 storedMarks，后续输入生效；清除文字色保留字号", () => {
    const caret = stateWithSelection("hello world", "");
    const setColor = runCommand(caret, commands().get(setTextColorCommand.key)("#f00"));
    const setSize = runCommand(setColor.state, commands().get(setFontSizeCommand.key)(24));
    expect(setSize.ok).toBe(true);
    expect(storedMarkLabels(setSize.state)).toEqual(["fontSize:24px", "textColor:#ff0000"]);

    const typed = setSize.state.apply(setSize.state.tr.insertText("X", 1));
    expect(inlineRuns(typed.doc)).toEqual([
      { text: "X", marks: ["fontSize:24px", "textColor:#ff0000"] },
      { text: "hello world", marks: [] },
    ]);

    const colorCleared = runCommand(setSize.state, commands().get(clearTextColorCommand.key)());
    expect(storedMarkLabels(colorCleared.state)).toEqual(["fontSize:24px"]);
    const sizeCleared = runCommand(colorCleared.state, commands().get(clearFontSizeCommand.key)());
    expect(storedMarkLabels(sizeCleared.state)).toEqual([]);
  });

  it("空选区：上标/下标 stored marks 互斥，clearInlineFormat 清空全部", () => {
    let state = stateWithSelection("hello world", "");
    state = runCommand(state, commands().get(setFontSizeCommand.key)(22)).state;
    state = runCommand(state, commands().get(toggleSuperscriptCommand.key)()).state;
    expect(storedMarkLabels(state)).toEqual(["fontSize:22px", "superscript"]);
    state = runCommand(state, commands().get(toggleSubscriptCommand.key)()).state;
    expect(storedMarkLabels(state)).toEqual(["fontSize:22px", "subscript"]);
    state = runCommand(state, commands().get(clearInlineFormatCommand.key)()).state;
    expect(storedMarkLabels(state)).toEqual([]);
  });
});

/* -------------------------------------------------------------------------- */
/* DOM 映射（剪贴板 parseDOM/toDOM；纯逻辑桩，不依赖 jsdom）                     */
/* -------------------------------------------------------------------------- */

interface ParseRuleLike {
  tag?: string;
  style?: string;
  getAttrs?: (value: unknown) => unknown;
}

interface MarkSpecLike {
  parseDOM?: ParseRuleLike[];
  toDOM?: (mark: unknown) => unknown;
}

function markSpec(id: string): MarkSpecLike {
  return pipeline.editor.ctx.get(schemaCtx).marks[id].spec as unknown as MarkSpecLike;
}

function markOf(id: string, attrs?: Record<string, unknown>) {
  return pipeline.editor.ctx.get(schemaCtx).marks[id].create(attrs);
}

function fakeElement(values: Record<string, string | null>) {
  return { getAttribute: (name: string) => values[name] ?? null };
}

describe("DOM 映射（复制粘贴 parseDOM / toDOM）", () => {
  it("文字色：识别 style color（含 CSSOM 的 rgb 形式）与 font[color]", () => {
    const spec = markSpec(INLINE_MARK_IDS.textColor);
    const colorRule = spec.parseDOM?.find((rule) => rule.style === "color");
    expect(colorRule?.getAttrs?.("rgb(255, 0, 0)")).toEqual({ color: "#ff0000" });
    expect(colorRule?.getAttrs?.("#f00")).toEqual({ color: "#ff0000" });
    expect(colorRule?.getAttrs?.("url(javascript:alert(1))")).toBe(false);

    const fontRule = spec.parseDOM?.find((rule) => rule.tag === "font[color]");
    expect(fontRule?.getAttrs?.(fakeElement({ color: "red" }))).toEqual({ color: "#ff0000" });
    expect(fontRule?.getAttrs?.(fakeElement({ color: "not-a-color" }))).toBe(false);

    expect(spec.toDOM?.(markOf(INLINE_MARK_IDS.textColor, { color: "#FF0000" }))).toEqual([
      "span",
      { class: "mdstudio-inline-text-color", style: "color:#ff0000" },
      0,
    ]);
  });

  it("字号：识别 style font-size 与 span[style]，toDOM 输出 span style font-size", () => {
    const spec = markSpec(INLINE_MARK_IDS.fontSize);
    const styleRule = spec.parseDOM?.find((rule) => rule.style === "font-size");
    expect(styleRule?.getAttrs?.("22px")).toEqual({ size: "22px" });
    expect(styleRule?.getAttrs?.("18.5px")).toBe(false);
    expect(styleRule?.getAttrs?.("1.2em")).toBe(false);
    expect(styleRule?.getAttrs?.("200px")).toBe(false);

    const spanRule = spec.parseDOM?.find((rule) => rule.tag === "span[style]");
    expect(spanRule?.getAttrs?.(fakeElement({ style: "color:#f00; font-size: 22px; font-weight:bold" }))).toEqual({ size: "22px" });
    expect(spanRule?.getAttrs?.(fakeElement({ style: "color:#f00" }))).toBe(false);
    expect(spanRule?.getAttrs?.(fakeElement({ style: "font-size: 1.2em" }))).toBe(false);

    expect(spec.toDOM?.(markOf(INLINE_MARK_IDS.fontSize, { size: "22px" }))).toEqual([
      "span",
      { class: "mdstudio-inline-font-size", style: "font-size:22px" },
      0,
    ]);
  });

  it("背景色：只从 span[style] 解析，toDOM 也用 span，避免与 obsidianSyntax 的 mark 冲突", () => {
    const spec = markSpec(INLINE_MARK_IDS.backgroundColor);
    expect(spec.parseDOM?.length).toBe(1);
    expect(spec.parseDOM?.[0]?.tag).toBe("span[style]");
    expect(spec.parseDOM?.some((rule) => rule.tag === "mark")).toBe(false);

    const rule = spec.parseDOM?.[0];
    expect(
      rule?.getAttrs?.(fakeElement({ style: "background-color: rgb(255, 255, 0)" }))
    ).toEqual({ color: "#ffff00" });
    expect(rule?.getAttrs?.(fakeElement({ style: "background-color:#ff0; font-weight:bold" }))).toBe(false);
    expect(rule?.getAttrs?.(fakeElement({ style: "color:rgb(255, 0, 0)" }))).toBe(false);

    expect(spec.toDOM?.(markOf(INLINE_MARK_IDS.backgroundColor, { color: "#FFFF00" }))).toEqual([
      "span",
      { class: "mdstudio-inline-background-color", style: "background-color:#ffff00" },
      0,
    ]);
  });

  it("下划线 / 上标 / 下标：toDOM 输出对应标签", () => {
    expect(markSpec(INLINE_MARK_IDS.underline).toDOM?.(markOf(INLINE_MARK_IDS.underline))).toEqual([
      "u",
      { class: "mdstudio-inline-underline" },
      0,
    ]);
    expect(markSpec(INLINE_MARK_IDS.superscript).toDOM?.(markOf(INLINE_MARK_IDS.superscript))).toEqual([
      "sup",
      { class: "mdstudio-inline-superscript" },
      0,
    ]);
    expect(markSpec(INLINE_MARK_IDS.subscript).toDOM?.(markOf(INLINE_MARK_IDS.subscript))).toEqual([
      "sub",
      { class: "mdstudio-inline-subscript" },
      0,
    ]);
  });
});

/* -------------------------------------------------------------------------- */
/* 与 obsidianSyntax 共存                                                      */
/* -------------------------------------------------------------------------- */

const OBSIDIAN_MIXED =
  '==高亮== <span style="color:#f00">**红**</span> [[笔记|别名]] <mark style="background-color:#ff0">HTML高亮</mark> <u>下划线</u>';

describe("与 obsidianSyntax 共存", () => {
  it("==高亮== / wikilink / 颜色 / 下划线可往返且互不破坏", async () => {
    await withEditor(
      OBSIDIAN_MIXED,
      (editor) => {
        const out = editor.ctx.get(serializerCtx)(editor.ctx.get(parserCtx)(OBSIDIAN_MIXED)).trimEnd();
        expect(out).toBe(
          '==高亮== <span style="color:#ff0000">**红**</span> [[笔记|别名]] <mark style="background-color:#ffff00">HTML高亮</mark> <u>下划线</u>'
        );
        const reparsed = editor.ctx.get(parserCtx)(out);
        expect(editor.ctx.get(serializerCtx)(reparsed).trimEnd()).toBe(out);
      },
      { plugins: [obsidianSyntax] }
    );
  });

  it("Obsidian 可识别的内联 HTML 字号：与高亮 / wikilink / 颜色嵌套共存", async () => {
    const source = '==高亮== <span style="font-size:18px">大字</span> <span style="color:#f00"><span style="font-size:22px">红大</span></span> [[笔记]]';
    const expected = '==高亮== <span style="font-size:18px">大字</span> <span style="color:#ff0000"><span style="font-size:22px">红大</span></span> [[笔记]]';
    await withEditor(
      source,
      (editor) => {
        const out = editor.ctx.get(serializerCtx)(editor.ctx.get(parserCtx)(source)).trimEnd();
        expect(out).toBe(expected);
        const reparsed = editor.ctx.get(parserCtx)(out);
        expect(editor.ctx.get(serializerCtx)(reparsed).trimEnd()).toBe(out);
      },
      { plugins: [obsidianSyntax] }
    );
  });

  it("preserveSource 下混合文档逐字节保留原文", async () => {
    const source = [
      '==高亮== 与 <span style="color:#f00">**红**</span> 和 [[笔记|别名]]',
      '<mark style="background-color:#ff0">HTML高亮</mark> <u>下划线</u>',
      "普通段落",
    ].join("\n\n");
    await withEditor(
      source,
      (editor) => {
        const state = editor.ctx.get(editorStateCtx);
        expect(markdownOf(editor, state)).toBe(source);
      },
      { preserveSource: true, plugins: [obsidianSyntax] }
    );
  });
});
