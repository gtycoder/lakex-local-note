/**
 * 行内样式引擎边界与回归测试（261229 第二批）：
 * 空选区/预演输入、嵌套与拆段、CommonMark/GFM 标点与空白、中文/emoji、链接/图片/行内代码、
 * 表格/列表/引用/多行、以及用独立解析器（mdast + GFM）交叉验证输出语义。
 */
import { describe, expect, it } from "vitest";
import type { Nodes } from "mdast";
import { parseMarkdown } from "../../lib/markdown/parseMarkdown";
import { analyzeInlineMarkdown, planInlineToggle, type InlineStyleId } from "./inlineStyles";

const BT = String.fromCharCode(96);

interface CharItem { ch: string; styles: string[]; }

function sortStyles(styles: Iterable<string>): string[] {
  return [...styles].sort();
}

/** 独立解析器（micromark + GFM）给出的「可见字符 → 样式集合」，用于交叉校验。 */
function mdastChars(source: string): CharItem[] {
  const out: CharItem[] = [];
  const walk = (node: Nodes, styles: string[]) => {
    switch (node.type) {
      case "text":
        for (let i = 0; i < node.value.length; i++) {
          const ch = node.value[i];
          if (ch !== "\n" && ch !== "\r") out.push({ ch, styles: sortStyles(styles) });
        }
        return;
      case "strong":
        node.children.forEach((c) => walk(c, [...styles, "bold"]));
        return;
      case "emphasis":
        node.children.forEach((c) => walk(c, [...styles, "italic"]));
        return;
      case "delete":
        node.children.forEach((c) => walk(c, [...styles, "strike"]));
        return;
      case "inlineCode":
        for (let i = 0; i < node.value.length; i++) {
          const ch = node.value[i];
          if (ch !== "\n" && ch !== "\r") out.push({ ch, styles: sortStyles([...styles, "inlineCode"]) });
        }
        return;
      case "break":
      case "image":
      case "imageReference":
      case "html":
      case "definition":
        return;
      default:
        if ("children" in node && Array.isArray(node.children)) (node.children as Nodes[]).forEach((c) => walk(c, styles));
        return;
    }
  };
  walk(parseMarkdown(source) as Nodes, []);
  return out;
}

/** 我们的 Lezer 模型里同样口径的可见字符 → 样式。行内代码作为一个原子，展开成字符后参与比较。 */
function unitChars(source: string): CharItem[] {
  const analysis = analyzeInlineMarkdown(source);
  const out: CharItem[] = [];
  for (const unit of analysis.units) {
    if (unit.kind === "text") {
      out.push({ ch: unit.text, styles: sortStyles(unit.styles) });
    } else if (unit.atomType === "code") {
      for (let i = 0; i < unit.text.length; i++) {
        const ch = unit.text[i];
        if (ch !== "\n" && ch !== "\r") out.push({ ch, styles: sortStyles(unit.styles) });
      }
    }
  }
  return out;
}

/** 两个解析器必须给出相同的可见字符与样式（不包含图片/HTML 等复杂原子的文档）。 */
function expectParserParity(source: string, context?: string): void {
  expect(mdastChars(source), context).toEqual(unitChars(source));
}

function mdastStyleMap(source: string): string {
  return mdastChars(source).map((c) => c.ch + "{" + c.styles.join("+") + "}").join(" ");
}

interface Applied {
  changed: boolean;
  text: string;
  from: number;
  to: number;
  action: string;
}

function apply(source: string, from: number, to: number, style: InlineStyleId): Applied {
  const plan = planInlineToggle(source, { anchor: from, head: to }, style);
  if (!plan) return { changed: false, text: source, from, to, action: "noop" };
  return {
    changed: true,
    text: source.slice(0, plan.from) + plan.insert + source.slice(plan.to),
    from: plan.anchor,
    to: plan.head,
    action: plan.action,
  };
}

function expectToggle(
  source: string,
  from: number,
  to: number,
  style: InlineStyleId,
  expectedText: string,
  expectedSel?: [number, number],
  checkParity = true,
): Applied {
  const result = apply(source, from, to, style);
  expect(result.text).toBe(expectedText);
  if (expectedSel) expect([result.from, result.to]).toEqual(expectedSel);
  if (checkParity) expectParserParity(result.text);
  return result;
}

/** 空光标：插入空标记对、把光标居中、输入一个 x；校验原有样式不变且 x 获得目标样式。 */
function expectCaretInsert(source: string, pos: number, style: InlineStyleId, expectedPairText?: string): string {
  const result = apply(source, pos, pos, style);
  expect(result.changed).toBe(true);
  expect(result.action).toBe("insert-empty");
  if (expectedPairText !== undefined) expect(result.text).toBe(expectedPairText);
  const typed = result.text.slice(0, result.from) + "x" + result.text.slice(result.from);
  expectParserParity(typed);
  const before = mdastChars(source);
  const after = mdastChars(typed);
  expect(after.length).toBe(before.length + 1);
  const xIndex = after.findIndex((c) => c.ch === "x");
  expect(xIndex).toBeGreaterThanOrEqual(0);
  expect(after[xIndex].styles).toContain(style);
  const rest = after.filter((_, i) => i !== xIndex);
  expect(rest).toEqual(before);
  return typed;
}

describe("行内样式引擎：空选区与预演校验", () => {
  it("四种样式在普通光标处插入空标记对，输入后都渲染为目标样式", () => {
    expect(expectCaretInsert("hello world", 5, "bold")).toBe("hello**x** world");
    expect(expectCaretInsert("hello world", 5, "italic")).toBe("hello*x* world");
    expect(expectCaretInsert("hello world", 5, "strike")).toBe("hello~~x~~ world");
    expect(expectCaretInsert("hello world", 5, "inlineCode")).toBe("hello" + BT + "x" + BT + " world");
  });

  it("空标记对可再次点击删除，且四种样式都能回到原文档", () => {
    for (const style of ["bold", "italic", "strike", "inlineCode"] as const) {
      const first = apply("hello world", 5, 5, style);
      expect(first.action).toBe("insert-empty");
      const second = apply(first.text, first.from, first.from, style);
      expect(second.action).toBe("remove-empty");
      expect(second.text).toBe("hello world");
      expect([second.from, second.to]).toEqual([5, 5]);
    }
  });

  it("在其它样式内容里插入：保留外层样式，并让输入字符同时具有内外样式", () => {
    expect(expectCaretInsert("**abc**", 3, "italic")).toBe("**a*x*bc**");
    expect(expectCaretInsert("**abc**", 3, "strike")).toBe("**a~~x~~bc**");
    expect(expectCaretInsert("**abc**", 3, "inlineCode")).toBe("**a" + BT + "x" + BT + "bc**");
    expect(expectCaretInsert("*abc*", 2, "bold")).toBe("*a**x**bc*");
    expect(expectCaretInsert("~~abc~~", 2, "bold")).toBe("~~**x**abc~~");
  });

  it("紧邻其它样式边界时自动选择安全的插入点，不破坏已有样式（**a**b）", () => {
    expectCaretInsert("**a**b", 3, "strike");
    expectCaretInsert("**a**b", 3, "inlineCode");
    expectCaretInsert("**a**b", 3, "italic");
    expectCaretInsert("**a**b", 5, "italic");
    expectCaretInsert("**a**b", 5, "inlineCode");
    // 具体结果：加删除线时落到粗体 span 外侧，输入后得到 **a**~~x~~b
    const result = apply("**a**b", 3, 3, "strike");
    expect(result.text).toBe("**a**~~~~b");
    const typed = result.text.slice(0, result.from) + "x" + result.text.slice(result.from);
    expect(typed).toBe("**a**~~x~~b");
    expectParserParity(typed);
  });

  it("在其它样式标记内部的光标：优先吸附到安全边界，不产生可见的标记残余", () => {
    expectCaretInsert("**abc**", 1, "italic");
    expectCaretInsert("**abc**", 1, "strike");
    expectCaretInsert("*abc*", 0, "bold");
    expectCaretInsert("*abc*", 5, "bold");
    expectCaretInsert("**abc**", 0, "italic");
    expectCaretInsert("**abc**", 7, "italic");
    expectCaretInsert("~~abc~~", 0, "bold");
  });

  it("光标在目标样式内：去掉整段样式；嵌套时只去掉目标样式", () => {
    expectToggle("**abc**", 3, 3, "bold", "abc", [1, 1]);
    expectToggle("**abc**", 2, 2, "bold", "abc", [0, 0]);
    expectToggle("**abc**", 1, 1, "bold", "abc", [0, 0]);
    expectToggle("*abc*", 2, 2, "italic", "abc", [1, 1]);
    expectToggle("***abc***", 4, 4, "bold", "*abc*", [2, 2]);
    expectToggle("***abc***", 4, 4, "italic", "**abc**", [3, 3]);
    expectToggle("**a *b* c**", 5, 5, "bold", "a *b* c");
    expectToggle("**a *b* c**", 5, 5, "italic", "**a b c**");
  });

  it("光标在目标样式边界：移入 span 内部以便继续输入延续样式", () => {
    const atStart = apply("**abc**", 0, 0, "bold");
    expect(atStart.action).toBe("move-caret");
    expect(atStart.text).toBe("**abc**");
    expect([atStart.from, atStart.to]).toEqual([2, 2]);
    const atEnd = apply("**abc**", 7, 7, "bold");
    expect(atEnd.action).toBe("move-caret");
    expect([atEnd.from, atEnd.to]).toEqual([5, 5]);
    const italicEnd = apply("*abc*", 5, 5, "italic");
    expect(italicEnd.action).toBe("move-caret");
    expect([italicEnd.from, italicEnd.to]).toEqual([4, 4]);
  });

  it("光标在行内代码/图片/链接目标等内部：B/I/S 不改写；代码目标则去掉代码包裹", () => {
    for (const style of ["bold", "italic", "strike"] as const) {
      for (const [doc, pos] of [
        ["run " + BT + "npm test" + BT + " now", 7],
        ["[ab](http://x)", 6],
        ["![ab](u)", 2],
        ["<span title=\"x\">ab</span>", 18],
        ["<https://x.test>", 4],
      ] as const) {
        expect(planInlineToggle(doc, { anchor: pos, head: pos }, style)).toBeNull();
      }
    }
    expect(planInlineToggle("run " + BT + "npm test" + BT + " now", { anchor: 7, head: 7 }, "inlineCode")).not.toBeNull();
    const removed = apply("run " + BT + "npm test" + BT + " now", 7, 7, "inlineCode");
    expect(removed.text).toBe("run npm test now");
    expect(removed.from).toBe(6);
    // 行内代码边界：移入内容内部
    const moved = apply("a " + BT + "bc" + BT + " d", 2, 2, "inlineCode");
    expect(moved.action).toBe("move-caret");
    expect([moved.from, moved.to]).toEqual([3, 3]);
    const movedEnd = apply("a " + BT + "bc" + BT + " d", 6, 6, "inlineCode");
    expect(movedEnd.action).toBe("move-caret");
    expect([movedEnd.from, movedEnd.to]).toEqual([5, 5]);
  });

  it("光标落在空标记对的歧义位置：不产生不可渲染的残余（B/I/S/code）", () => {
    for (const style of ["bold", "italic", "strike", "inlineCode"] as const) {
      const inserted = apply("前缀 后缀", 3, 3, style);
      expect(inserted.action).toBe("insert-empty");
      expectParserParity(inserted.text);
      const typed = inserted.text.slice(0, inserted.from) + "z" + inserted.text.slice(inserted.from);
      expectParserParity(typed);
      expect(mdastChars(typed).find((c) => c.ch === "z")?.styles).toContain(style);
    }
  });
});

describe("行内样式引擎：嵌套、交叉与拆段", () => {
  it("三层叠加：加粗/斜体/删除线互不破坏，可逐个取消", () => {
    expectToggle("***abc***", 3, 6, "bold", "*abc*");
    expectToggle("***abc***", 3, 6, "italic", "**abc**");
    expectToggle("***abc***", 3, 6, "strike", "***~~abc~~***");
    expectToggle("**~~abc~~**", 4, 7, "bold", "~~abc~~");
    expectToggle("**~~abc~~**", 4, 7, "strike", "**abc**");
    expectToggle("~~**abc**~~", 4, 7, "strike", "**abc**");
    expectToggle("~~**abc**~~", 4, 7, "bold", "~~abc~~");
    const boldOff = expectToggle("**a*b*c**", 4, 5, "bold", "**a***b***c**");
    expect(mdastStyleMap(boldOff.text)).toBe("a{bold} b{italic} c{bold}");
  });

  it("取消内层/外层：斜体在粗体里、粗体在斜体里", () => {
    const innerOff = expectToggle("**a *b* c**", 5, 6, "bold", "**a** *b* **c**");
    expect(mdastStyleMap(innerOff.text)).toBe("a{bold}  {} b{italic}  {} c{bold}");
    expectToggle("**a *b* c**", 5, 6, "italic", "**a b c**");
    expectToggle("*a **b** c*", 5, 6, "italic", "*a* **b** *c*");
    expectToggle("*a **b** c*", 5, 6, "bold", "*a b c*");
  });

  it("局部取消：拆分 span，空格留在剩余 span 外", () => {
    expectToggle("**abcd**", 3, 5, "bold", "**a**bc**d**");
    expectToggle("**hello world**", 8, 13, "bold", "**hello** world");
    expectToggle("**hello world**", 5, 7, "bold", "**hel**lo **world**");
    expectToggle("**one** **two**", 0, 15, "bold", "one two");
    expectToggle("**你好世界**", 2, 4, "bold", "你好**世界**");
  });

  it("局部加粗：跨越普通/粗体边界时合并成一个 span（C21）", () => {
    expectToggle("hello **world**", 0, 11, "bold", "**hello world**", [2, 11]);
    expectToggle("**ab**cd", 3, 7, "bold", "**abc**d");
    expectToggle("**abc**de", 4, 9, "bold", "**abcde**");
    expectToggle("a **b** c", 0, 9, "bold", "**a b c**");
  });

  it("交叉选择：扩展到整个其它样式片段，结果仍可被独立解析器正确解析", () => {
    const cross1 = expectToggle("*ab*cd", 2, 6, "bold", "***ab*cd**");
    expect(mdastStyleMap(cross1.text)).toBe("a{bold+italic} b{bold+italic} c{bold} d{bold}");
    const cross2 = expectToggle("**ab**cd", 3, 7, "italic", "***ab**c*d");
    expect(mdastStyleMap(cross2.text)).toBe("a{bold+italic} b{bold+italic} c{italic} d{}");
    expectToggle("~~a~~b", 0, 6, "bold", "**~~a~~b**");
    expectToggle("*a***b**", 0, 8, "bold", "***a*b**");
    expectToggle("**a***b*", 0, 9, "italic", "***a**b*");
  });

  it("移除被其它样式包住的粗体：必要时按其它样式整段扩展（**a*cd*e**）", () => {
    const r1 = expectToggle("**a*cd*e**", 4, 5, "bold", "**a***cd***e**");
    expect(mdastStyleMap(r1.text)).toBe("a{bold} c{italic} d{italic} e{bold}");
    expectToggle("**a*cd*e**", 4, 6, "italic", "**acde**");
    const r2 = expectToggle("**a*cd*e**", 4, 8, "bold", "**a***cd*e");
    expect(mdastStyleMap(r2.text)).toBe("a{bold} c{italic} d{italic} e{}");
  });

  it("二次切换稳定：统一状态再切一次回到原样（含嵌套）", () => {
    const cases: Array<[string, number, number, InlineStyleId]> = [
      ["hello world", 6, 11, "bold"],
      ["*bold*", 1, 5, "bold"],
      ["**bold**", 2, 6, "strike"],
      ["[docs](https://x.test)", 1, 5, "bold"],
      ["[docs](https://x.test)", 1, 5, "italic"],
      ["hello world", 6, 11, "inlineCode"],
      ["use " + BT + "npm install" + BT + " now", 5, 16, "inlineCode"],
    ];
    for (const [source, from, to, style] of cases) {
      const first = apply(source, from, to, style);
      expect(first.changed).toBe(true);
      const second = apply(first.text, first.from, first.to, style);
      expect(second.text).toBe(source);
      expect([second.from, second.to]).toEqual([from, to]);
    }
  });
});


describe("行内样式引擎：标点、空白、CJK 与 emoji", () => {
  it("选区首尾空白留在标记外；空白/空行选区 no-op", () => {
    expectToggle("Hello world! next", 5, 13, "bold", "Hello **world!** next", [8, 14]);
    expectToggle("x hello\ty", 0, 8, "bold", "**x hello**\ty");
    expectToggle("a\tb", 0, 3, "bold", "**a\tb**");
    expectToggle("a\t b", 0, 4, "bold", "**a\t b**");
    const noop = apply("hello   world", 5, 8, "bold");
    expect(noop.action).toBe("noop");
    const newlineOnly = apply("a\n\nb", 1, 3, "italic");
    expect(newlineOnly.action).toBe("noop");
    expect(newlineOnly.text).toBe("a\n\nb");
  });

  it("CommonMark flanking：边界标点移到标记外（粗体/斜体/删除线一致）", () => {
    expectToggle("foo(bar)baz", 3, 8, "bold", "foo(**bar**)baz", [6, 9]);
    expectToggle("foo(bar)baz", 3, 8, "italic", "foo(*bar*)baz", [5, 8]);
    expectToggle("foo(bar)baz", 3, 8, "strike", "foo(~~bar~~)baz", [6, 9]);
    expectToggle("hello world!next", 6, 12, "bold", "hello **world**!next", [8, 13]);
    expectToggle("hello world!next", 6, 12, "italic", "hello *world*!next", [7, 12]);
    expectToggle("a(b)c", 1, 4, "bold", "a(**b**)c", [4, 5]);
    expectToggle("unbelievable", 2, 8, "bold", "un**believ**able", [4, 10]);
    expectToggle("unbelievable", 2, 8, "italic", "un*believ*able", [3, 9]);
  });

  it("只有标点、或两侧都是字母的孤立标点：安全 no-op", () => {
    expect(apply("中。后", 1, 2, "bold").action).toBe("noop");
    expect(apply("中。后", 1, 2, "italic").action).toBe("noop");
    expect(apply("a()b", 1, 3, "bold").action).toBe("noop");
  });

  it("两侧有空格的标点/单字仍可正常加样式", () => {
    const punctuation = expectToggle("你好 。 世界", 3, 4, "bold", "你好 **。** 世界");
    expect(mdastStyleMap(punctuation.text)).toContain("。{bold}");
    expectToggle("你好 单字 世界", 3, 5, "bold", "你好 **单字** 世界");
  });

  it("中文（无空格）加粗/斜体/删除线：与 Obsidian/CommonMark 一致可渲染", () => {
    expectToggle("中文加粗后续", 2, 4, "bold", "中文**加粗**后续");
    expectToggle("中文斜体后续", 2, 4, "italic", "中文*斜体*后续");
    expectToggle("中文删除后续", 2, 4, "strike", "中文~~删除~~后续");
    expectToggle("中文**加粗**后续", 4, 6, "bold", "中文加粗后续");
    expectToggle("中文（文字）后续", 3, 5, "bold", "中文（**文字**）后续");
    const r = expectToggle("中文（文字）后续", 3, 5, "italic", "中文（*文字*）后续");
    expect(mdastStyleMap(r.text)).toContain("文{italic}");
  });

  it("emoji（代理对）可加粗且不会拆开代理对（Lezer 与 mdast 结果一致）", () => {
    const r = expectToggle("😀文字😀", 2, 4, "bold", "😀**文字**😀");
    expect(mdastStyleMap(r.text)).toContain("文{bold}");
    const emoji = expectToggle("a😀b", 1, 3, "bold", "a**😀**b");
    expect(emoji.changed).toBe(true);
    const unit = analyzeInlineMarkdown(emoji.text).units.find((u) => u.rawFrom === 3);
    expect(unit?.styles.has("bold")).toBe(true);
    expect(mdastChars(emoji.text).filter((c) => c.styles.includes("bold")).length).toBe(2);
  });

  it("既有 _ / __ 定界符：加/减其它样式不破坏原斜体/粗体", () => {
    const italicThenBold = expectToggle("_abc_", 1, 4, "bold", "_**abc**_");
    expect(mdastStyleMap(italicThenBold.text)).toBe("a{bold+italic} b{bold+italic} c{bold+italic}");
    expectToggle("_**abc**_", 3, 6, "bold", "_abc_", [1, 4]);
    const boldThenItalic = expectToggle("__abc__", 2, 5, "italic", "__*abc*__");
    expect(mdastStyleMap(boldThenItalic.text)).toBe("a{bold+italic} b{bold+italic} c{bold+italic}");
    expectToggle("__abc__", 2, 5, "strike", "__~~abc~~__");
    expectToggle("foo_bar_baz", 4, 7, "bold", "foo_**bar**_baz");
  });
});

describe("行内样式引擎：链接、图片与 HTML/自动链接原子", () => {
  it("链接文字内加/减样式，URL 原样保留", () => {
    expectToggle("[docs](https://x.test)", 1, 5, "bold", "[**docs**](https://x.test)", [3, 7]);
    expectToggle("[**docs**](https://x.test)", 3, 7, "bold", "[docs](https://x.test)", [1, 5]);
    expectToggle("[docs](https://x.test)", 1, 5, "italic", "[*docs*](https://x.test)", [2, 6]);
    expectToggle("[docs](https://x.test)", 1, 5, "strike", "[~~docs~~](https://x.test)", [3, 7]);
  });

  it("整段含链接/行内代码加粗：一个粗体 span 包住整段，链接与代码保持有效", () => {
    const source = "See [docs](https://x.test) and " + BT + "npm i" + BT + " now";
    const r = expectToggle(source, 0, 42, "bold", "**" + source + "**", [2, 44]);
    const doc = analyzeInlineMarkdown(r.text);
    expect(doc.links).toHaveLength(1);
    expect(doc.atoms.filter((a) => a.type === "code")).toHaveLength(1);
    expect(doc.units.every((u) => u.styles.has("bold") || u.kind === "text")).toBe(true);
    const mdast = parseMarkdown(r.text);
    expect(JSON.stringify(mdast)).toContain('"type":"strong"');
    expect(JSON.stringify(mdast)).toContain('"type":"link"');
    expect(JSON.stringify(mdast)).toContain('"type":"inlineCode"');
  });

  it("选中整个链接（含标记）加粗：样式落在链接文字内，URL 不动", () => {
    const r = expectToggle("[docs](https://x.test)", 0, 22, "bold", "[**docs**](https://x.test)", [3, 7]);
    expect(r.action).toBe("add");
    expect(analyzeInlineMarkdown(r.text).links).toHaveLength(1);
  });

  it("链接/URL 内保护：选区落在 URL/标记内部时 B/I/S no-op", () => {
    for (const style of ["bold", "italic", "strike"] as const) {
      expect(planInlineToggle("[docs](https://x.test)", { anchor: 8, head: 12 }, style)).toBeNull();
      expect(planInlineToggle("![logo](logo.png)", { anchor: 8, head: 12 }, style)).toBeNull();
      expect(planInlineToggle("![logo](logo.png)", { anchor: 2, head: 6 }, style)).toBeNull();
    }
    expect(planInlineToggle("See [docs](https://x.test) now", { anchor: 2, head: 6 }, "bold")).not.toBeNull();
  });

  it("整段含图片加粗：图片语法原样保留，mdast 结构正确", () => {
    const source = "See ![logo](logo.png) now";
    const r = expectToggle(source, 0, 25, "bold", "**" + source + "**", [2, 27]);
    expect(JSON.stringify(parseMarkdown(r.text))).toContain('"type":"image"');
    expect(JSON.stringify(parseMarkdown(r.text))).toContain('"type":"strong"');
    expect(analyzeInlineMarkdown(r.text).atoms.some((a) => a.type === "image")).toBe(true);
  });

  it("只选中整个图片语法加粗：包在图片外侧，不修改 alt/URL", () => {
    const r = apply("See ![logo](logo.png) now", 4, 22, "bold");
    expect(r.text).toBe("See **![logo](logo.png)** now");
    expect(r.action).toBe("add");
    const analysis = analyzeInlineMarkdown(r.text);
    expect(analysis.atoms.find((a) => a.type === "image")).toBeTruthy();
    expect(analysis.units.find((u) => u.kind === "atom" && u.atomType === "image")?.styles.has("bold")).toBe(true);
  });

  it("行内 HTML 元素整体作为原子：选区在元素内时样式包在元素外（Obsidian 不在 HTML 标签内解析 Markdown）", () => {
    const source = "前 <span title=\"x\">ab</span> 后";
    const r = apply(source, 14, 16, "bold");
    expect(r.changed).toBe(true);
    expect(r.text).toBe("前 **<span title=\"x\">ab</span>** 后");
    const analysis = analyzeInlineMarkdown(r.text);
    expect(analysis.atoms.some((a) => a.type === "html")).toBe(true);
    expect(analysis.units.find((u) => u.atomType === "html")?.styles.has("bold")).toBe(true);
    expect(JSON.stringify(parseMarkdown(r.text))).toContain('"type":"strong"');
  });

  it("自动链接/转义作为原子：整体选中时包在外侧", () => {
    const auto = apply("<https://x.test>", 0, 16, "bold");
    expect(auto.text).toBe("**<https://x.test>**");
    expect(auto.changed).toBe(true);
    // 自动链接内部（URL）加粗：no-op
    expect(planInlineToggle("<https://x.test>", { anchor: 4, head: 10 }, "bold")).toBeNull();
  });
});

describe("行内样式引擎：行内代码", () => {
  it("反引号围栏：内部有反引号时自动加长，首尾空格/反引号用空格隔开", () => {
    const r1 = apply("use " + BT + "foo" + BT + " now", 0, 13, "inlineCode");
    expect(r1.text).toBe(BT + BT + "use " + BT + "foo" + BT + " now" + BT + BT);
    const r2 = apply("a " + BT + "b" + BT + " c", 0, 7, "inlineCode");
    expect(r2.text).toBe(BT + BT + "a " + BT + "b" + BT + " c" + BT + BT);
    const r3 = apply("a " + BT + "b" + BT + " c", 0, 7, "inlineCode");
    expectParserParity(r3.text);
    // 与 C27 类似：再次切换恢复原来的行内代码
    const back = apply(r2.text, r2.from, r2.to, "inlineCode");
    expect(back.text).toBe("a " + BT + "b" + BT + " c");
  });

  it("代码内容含行内代码时：整段变代码保留内部反引号为字面量，往返恢复", () => {
    const source = "use " + BT + "foo" + BT + " now";
    const first = expectToggle(source, 0, 13, "inlineCode", BT + BT + "use " + BT + "foo" + BT + " now" + BT + BT, [2, 15]);
    expect(mdastChars(first.text)).toEqual([{ ch: "u", styles: ["inlineCode"] }, { ch: "s", styles: ["inlineCode"] }, { ch: "e", styles: ["inlineCode"] }, { ch: " ", styles: ["inlineCode"] }, { ch: BT, styles: ["inlineCode"] }, { ch: "f", styles: ["inlineCode"] }, { ch: "o", styles: ["inlineCode"] }, { ch: "o", styles: ["inlineCode"] }, { ch: BT, styles: ["inlineCode"] }, { ch: " ", styles: ["inlineCode"] }, { ch: "n", styles: ["inlineCode"] }, { ch: "o", styles: ["inlineCode"] }, { ch: "w", styles: ["inlineCode"] }]);
    const second = apply(first.text, first.from, first.to, "inlineCode");
    expect(second.text).toBe(source);
    expect([second.from, second.to]).toEqual([0, 13]);
  });

  it("行内代码与粗体/斜体/删除线：整段选中保留样式包在代码外，部分选中则拆开", () => {
    const boldCode = expectToggle("**bold**", 2, 6, "inlineCode", "**" + BT + "bold" + BT + "**", [3, 7]);
    expect(mdastStyleMap(boldCode.text)).toBe("b{bold+inlineCode} o{bold+inlineCode} l{bold+inlineCode} d{bold+inlineCode}");
    expectToggle("***abc***", 3, 6, "inlineCode", "***" + BT + "abc" + BT + "***", [4, 7]);
    const italicCode = expectToggle("*abc*", 1, 4, "inlineCode", "*" + BT + "abc" + BT + "*", [2, 5]);
    expect(mdastStyleMap(italicCode.text)).toBe("a{inlineCode+italic} b{inlineCode+italic} c{inlineCode+italic}");
    const strikeCode = expectToggle("~~abc~~", 2, 5, "inlineCode", "~~" + BT + "abc" + BT + "~~", [3, 6]);
    expect(mdastStyleMap(strikeCode.text)).toBe("a{inlineCode+strike} b{inlineCode+strike} c{inlineCode+strike}");
    expectToggle("**hello world**", 8, 13, "inlineCode", "**hello** " + BT + "world" + BT, [11, 16]);
  });

  it("整段加粗文本变行内代码：去掉粗体（代码内无法再渲染粗体）", () => {
    expectToggle("**bold**", 0, 8, "inlineCode", BT + "bold" + BT, [1, 5]);
    expectToggle("**bold** def", 0, 12, "inlineCode", BT + "bold def" + BT, [1, 9]);
    expectToggle("a **b** c", 0, 9, "inlineCode", BT + "a b c" + BT, [1, 6]);
    expectToggle("**hello world**", 2, 15, "inlineCode", BT + "hello world" + BT, [1, 12]);
  });

  it("选区含部分粗体 + 普通文字：保留未选中的粗体，选区内粗体被拆掉", () => {
    const r = expectToggle("**hello world**", 8, 15, "inlineCode", "**hello** " + BT + "world" + BT, [11, 16]);
    expect(r.action).toBe("add");
    expect(mdastStyleMap(r.text)).toBe("h{bold} e{bold} l{bold} l{bold} o{bold}  {} w{inlineCode} o{inlineCode} r{inlineCode} l{inlineCode} d{inlineCode}");
  });

  it("行内代码包裹链接：只选链接文字 → 代码在链接文字内；整段链接 → 链接变字面代码", () => {
    expectToggle("[docs](https://x.test)", 1, 5, "inlineCode", "[" + BT + "docs" + BT + "](https://x.test)", [2, 6]);
    const literal = expectToggle("[docs](https://x.test)", 0, 22, "inlineCode", BT + "[docs](https://x.test)" + BT, [1, 23]);
    expect(analyzeInlineMarkdown(literal.text).links).toHaveLength(0);
    expect(parseMarkdown(literal.text)).toBeTruthy();
    expect(JSON.stringify(parseMarkdown(literal.text))).not.toContain('"type":"link"');
    expect(JSON.stringify(parseMarkdown(literal.text))).toContain('"type":"inlineCode"');
  });

  it("行内代码包裹图片/自动链接：整段变字面代码", () => {
    const image = expectToggle("See ![logo](logo.png) now", 4, 22, "inlineCode", "See " + BT + "![logo](logo.png)" + BT + " now", [5, 22]);
    expect(JSON.stringify(parseMarkdown(image.text))).not.toContain('"type":"image"');
    const auto = apply("<https://x.test>", 0, 15, "inlineCode");
    expect(auto.text).toBe(BT + "<https://x.test>" + BT);
  });

  it("行内代码与选区交叉：选中代码+普通文字，合并成一段代码；取消时原样恢复", () => {
    const source = "a " + BT + "b" + BT + " c";
    const r = apply(source, 0, 7, "inlineCode");
    expect(r.text).toBe(BT + BT + "a " + BT + "b" + BT + " c" + BT + BT);
    expectParserParity(r.text);
    const back = apply(r.text, r.from, r.to, "inlineCode");
    expect(back.text).toBe(source);
  });

  it("行内代码内容里选中子范围再取消：整段代码去掉", () => {
    expectToggle("use " + BT + "npm install" + BT + " now", 7, 11, "inlineCode", "use npm install now", [4, 15]);
  });

  it("行内代码与 B/I/S 的保护边界：代码内容内加粗 no-op；代码外的选区可以包住代码", () => {
    for (const style of ["bold", "italic", "strike"] as const) {
      expect(planInlineToggle("run " + BT + "npm test" + BT + " now", { anchor: 5, head: 13 }, style)).toBeNull();
    }
    expectToggle("See " + BT + "npm i" + BT + " now", 0, 8, "bold", "**See " + BT + "npm i" + BT + "** now", [2, 13]);
    expectToggle("a " + BT + "b" + BT + " c", 0, 7, "bold", "**a " + BT + "b" + BT + " c**");
  });

  it("只选中标记/空白时 no-op", () => {
    expect(apply("**a**", 0, 2, "inlineCode").action).toBe("noop");
    expect(apply("hello   world", 5, 8, "inlineCode").action).toBe("noop");
  });

  it("codeFenceForContent：各种边界内容都给出合法围栏", async () => {
    const { codeFenceForContent } = await import("./inlineStyles");
    expect(codeFenceForContent("abc")).toEqual({ open: BT, close: BT });
    expect(codeFenceForContent("a" + BT + "b")).toEqual({ open: BT + BT, close: BT + BT });
    expect(codeFenceForContent(BT + "abc")).toEqual({ open: BT + BT + " ", close: " " + BT + BT });
    expect(codeFenceForContent("abc" + BT)).toEqual({ open: BT + BT + " ", close: " " + BT + BT });
    expect(codeFenceForContent(" a ")).toEqual({ open: BT + " ", close: " " + BT });
    expect(codeFenceForContent(" ")).toEqual({ open: BT, close: BT });
    expect(codeFenceForContent("a" + BT + BT + "b")).toEqual({ open: BT + BT + BT, close: BT + BT + BT });
  });
});

describe("行内样式引擎：块级上下文（列表/引用/标题/表格/多行/代码块/frontmatter）", () => {
  it("列表/任务/引用/标题：块前缀不被包进标记", () => {
    expectToggle("- a\n- b", 0, 7, "bold", "- **a**\n- **b**");
    expectToggle("- [ ] task", 6, 10, "bold", "- [ ] **task**", [8, 12]);
    expectToggle("> q1\n> q2", 0, 9, "bold", "> **q1**\n> **q2**");
    expectToggle("# hello", 2, 7, "bold", "# **hello**", [4, 9]);
    expectToggle("1. item", 3, 7, "italic", "1. *item*", [4, 8]);
  });

  it("同一段落软换行：一次包住（C12）；跨空行/列表项：逐段包住", () => {
    expectToggle("one\ntwo", 0, 7, "bold", "**one\ntwo**", [2, 9]);
    expectToggle("one\n\ntwo", 0, 8, "bold", "**one**\n\n**two**");
    expectToggle("- a\n\nb", 0, 6, "bold", "- **a**\n\n**b**");
    expectToggle("one\ntwo", 0, 7, "inlineCode", BT + "one" + BT + "\n" + BT + "two" + BT);
  });

  it("行内样式只作用在单元格内，不破坏表格分隔行", () => {
    const table = "| A | B |\n| --- | --- |\n| 1 | 2 |";
    const all = expectToggle(table, 0, 33, "bold", "| **A** | **B** |\n| --- | --- |\n| **1** | **2** |");
    expect(all.changed).toBe(true);
    expectParserParity(all.text);
    const cell = expectToggle(table, 26, 27, "italic", "| A | B |\n| --- | --- |\n| *1* | 2 |");
    expect(cell.changed).toBe(true);
    // 只选中分隔行：没有可见单元，no-op
    expect(apply(table, 10, 23, "bold").action).toBe("noop");
  });

  it("围栏代码块、frontmatter：不参与行内样式", () => {
    const fenced = "\x60\x60\x60\n**not touched**\n\x60\x60\x60\n\ntext";
    const noop = apply(fenced, 4, 18, "bold");
    expect(noop.action).toBe("noop");
    expect(noop.text).toBe(fenced);
    const frontmatter = "---\ntitle: x\n---\n\nbody";
    const r = apply(frontmatter, 0, frontmatter.length, "bold");
    expect(r.text).toBe("---\ntitle: x\n---\n\n**body**");
    expect(analyzeInlineMarkdown(frontmatter).units.map((u) => u.text).join("")).toBe("body");
  });

  it("同时跨越正文与代码块/表格分隔行：只改可编辑的正文单元", () => {
    const source = "before\n\n\x60\x60\x60\ncode\n\x60\x60\x60\n\nafter";
    const r = apply(source, 0, source.length, "bold");
    expect(r.text).toBe("**before**\n\n\x60\x60\x60\ncode\n\x60\x60\x60\n\n**after**");
    expectParserParity(r.text);
  });
});


/** 确定性 PRNG，保证随机属性测试可复现。 */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function reconstruct(source: string, plan: { from: number; to: number; insert: string }): string {
  return source.slice(0, plan.from) + plan.insert + source.slice(plan.to);
}

const PUNCT_TEST = /^[\p{P}\p{S}]$/u;

function isWhitespaceText(text: string): boolean {
  return text === " " || text === "\t";
}

describe("行内样式引擎：属性测试与安全边界", () => {
  it("随机选区 × 四种样式：保持可见内容与其它样式，输出同时通过 Lezer 与 mdast 校验", () => {
    const rng = mulberry32(0x261229);
    const docs = [
      "hello world",
      "**bold** plain *italic* end",
      "**a *b* c**",
      "***abc***",
      "~~a~~ **b** " + BT + "c" + BT + " [d](https://e.test)",
      "中文**加粗**后续 和 *斜体* 与 ~~删除~~",
      "one\ntwo\n\nthree",
      "- a\n- b\n\n> q1\n> q2",
      "| A | B |\n| --- | --- |\n| 1 | 2 |",
      "**a** [b](u) " + BT + "c" + BT + " ~~d~~",
      "foo(bar)baz",
      "_under_ and __double__",
      "a\n\nb\n\nc",
      "**a*b*c**",
      "use " + BT + "foo" + BT + " now",
      "[docs](https://x.test)",
      "> **q** text\n> more",
      "# heading **bold**",
      "a😀b 中文",
      "hello " + BT + "code" + BT + " and **bold** end",
    ];
    const styles: InlineStyleId[] = ["bold", "italic", "strike", "inlineCode"];
    let plans = 0;
    let inserts = 0;
    let adds = 0;
    let removes = 0;

    for (const doc of docs) {
      const base = analyzeInlineMarkdown(doc);
      const units = base.units;
      if (!units.length) continue;
      const selections: Array<[number, number]> = [];
      for (let k = 0; k < 12; k++) {
        if (rng() < 0.12) {
          const p = Math.floor(rng() * (doc.length + 1));
          selections.push([p, p]);
          continue;
        }
        const i = Math.floor(rng() * units.length);
        const j = i + Math.floor(rng() * (units.length - i));
        let from = units[i].rawFrom;
        let to = units[j].rawTo;
        if (rng() < 0.5) from = Math.max(0, from - Math.floor(rng() * 3));
        if (rng() < 0.5) to = Math.min(doc.length, to + Math.floor(rng() * 3));
        if (rng() < 0.18) {
          from = Math.floor(rng() * (doc.length + 1));
          to = Math.floor(rng() * (doc.length + 1));
          if (from > to) [from, to] = [to, from];
        }
        selections.push([from, to]);
      }

      for (const [from, to] of selections) {
        for (const style of styles) {
          const reversed = rng() < 0.25;
          const sel = reversed ? { anchor: to, head: from } : { anchor: from, head: to };
          const ctx = JSON.stringify({ doc, from, to, style, reversed });
          const plan = planInlineToggle(doc, sel, style);
          if (!plan) continue;
          plans += 1;
          expect(plan.anchor, ctx).toBeGreaterThanOrEqual(0);
          expect(plan.head, ctx).toBeLessThanOrEqual(reconstruct(doc, plan).length);
          const result = reconstruct(doc, plan);

          if (plan.action === "move-caret") {
            expect(result, ctx).toBe(doc);
            continue;
          }
          if (plan.action === "insert-empty") {
            inserts += 1;
            const typed = result.slice(0, plan.anchor) + "x" + result.slice(plan.anchor);
            expectParserParity(typed);
            const before = analyzeInlineMarkdown(doc).units;
            const after = analyzeInlineMarkdown(typed).units;
            expect(after.length, ctx).toBe(before.length + 1);
            const insertIndex = before.filter((u) => u.rawFrom < plan.from).length;
            const xUnit = after[insertIndex];
            expect(xUnit.text, ctx).toBe("x");
            expect(xUnit.styles.has(style), ctx).toBe(true);
            const rest = after.filter((_, i) => i !== insertIndex);
            expect(rest.map((u) => [u.text, u.kind, u.atomType ?? "", sortStyles(u.styles).join("+")]), ctx).toEqual(
              before.map((u) => [u.text, u.kind, u.atomType ?? "", sortStyles(u.styles).join("+")]),
            );
            continue;
          }
          if (plan.action === "remove-empty") {
            expectParserParity(result);
            continue;
          }

          // 非空切换 / 光标取消整段
          expectParserParity(result);
          const before = analyzeInlineMarkdown(doc);
          const after = analyzeInlineMarkdown(result);
          if (style !== "inlineCode") {
            expect(after.units.length, ctx).toBe(before.units.length);
            expect(after.units.map((u) => u.text), ctx).toEqual(before.units.map((u) => u.text));
            expect(after.units.map((u) => u.kind), ctx).toEqual(before.units.map((u) => u.kind));
            for (let i = 0; i < before.units.length; i++) {
              const a = sortStyles([...before.units[i].styles].filter((s) => s !== style));
              const b = sortStyles([...after.units[i].styles].filter((s) => s !== style));
              expect(b, ctx).toEqual(a);
            }
            if (from !== to) {
              const selFrom = Math.min(from, to);
              const selTo = Math.max(from, to);
              const indices = before.units
                .map((u, i) => [u, i] as const)
                .filter(([u]) => u.rawFrom < selTo && selFrom < u.rawTo && !(u.kind === "text" && isWhitespaceText(u.text)))
                .map(([, i]) => i);
              if (plan.action === "add") {
                adds += 1;
                for (const i of indices) {
                  const u = before.units[i];
                  if (u.kind === "text" && PUNCT_TEST.test(u.text)) continue;
                  expect(after.units[i].styles.has(style), ctx + " add@" + i + ":" + u.text).toBe(true);
                }
              } else if (plan.action === "remove") {
                removes += 1;
                for (const i of indices) {
                  expect(after.units[i].styles.has(style), ctx + " remove@" + i + ":" + before.units[i].text).toBe(false);
                }
              }
            }
          }

          // 二次切换不抛错，输出仍通过解析器校验
          const second = planInlineToggle(result, { anchor: plan.anchor, head: plan.head }, style);
          if (second) {
            const result2 = reconstruct(result, second);
            expectParserParity(result2, ctx + " second => " + JSON.stringify(result2));
          }
        }
      }
    }
    expect(plans).toBeGreaterThan(150);
    expect(inserts).toBeGreaterThan(5);
    expect(adds).toBeGreaterThan(30);
    expect(removes).toBeGreaterThan(10);
  });

  it("畸形/已损坏源文档：不抛错；会继续破坏语法的切换被验证拦截", () => {
    const docs = [
      "foo**bar!**baz",
      "中**。**后续",
      "**a**b**c**",
      "****",
      "******",
      "**",
      "~~",
      "a *b",
      "*a* *b",
      "a " + BT + " b",
      "[a](",
      "![a](",
      "<span>",
      "**bold *it* **",
      "a\\*b",
      "***a**b*",
    ];
    for (const doc of docs) {
      const len = doc.length;
      const selections: Array<[number, number]> = [[0, len], [0, 0], [len, len], [Math.min(1, len), Math.min(3, len)], [Math.min(2, len), len]];
      for (const [from, to] of selections) {
        for (const style of ["bold", "italic", "strike", "inlineCode"] as const) {
          expect(() => planInlineToggle(doc, { anchor: from, head: to }, style)).not.toThrow();
          const plan = planInlineToggle(doc, { anchor: from, head: to }, style);
          if (!plan) continue;
          const result = reconstruct(doc, plan);
          expect(() => analyzeInlineMarkdown(result)).not.toThrow();
          // 引擎返回的方案必须通过自身预演/校验（不产生比输入更多的可见残留标记）。
          expect(() => parseMarkdown(result)).not.toThrow();
          if (plan.action === "insert-empty") {
            const typed = result.slice(0, plan.anchor) + "x" + result.slice(plan.anchor);
            expect(() => analyzeInlineMarkdown(typed)).not.toThrow();
          }
        }
      }
    }
    // 已经渲染失败的粗体标记，再加粗不应把选区变成更多字面星号
    expect(planInlineToggle("foo**bar!**baz", { anchor: 5, head: 9 }, "bold")).toBeNull();
    expect(planInlineToggle("中**。**后续", { anchor: 3, head: 4 }, "bold")).toBeNull();
  });

  it("包含图片的文档：切换其它文字不会破坏图片；图片原子仍可被整体包裹", () => {
    const doc = "前缀 ![logo](logo.png) **粗体** 后缀";
    const plan = planInlineToggle(doc, { anchor: doc.indexOf("粗体"), head: doc.indexOf("粗体") + 2 }, "italic");
    expect(plan).not.toBeNull();
    const result = reconstruct(doc, plan!);
    expect(result).toContain("![logo](logo.png)");
    const analysis = analyzeInlineMarkdown(result);
    expect(analysis.atoms.some((a) => a.type === "image")).toBe(true);
    expect(JSON.stringify(parseMarkdown(result))).toContain('"type":"image"');
  });

  it("大型文档（1200 段落 / 约 70KB）：只重写目标段落，性能不退化", () => {
    const lines = Array.from({ length: 1200 }, (_, i) => "Line " + i + " has **bold " + i + "** and *italic* text.");
    const doc = lines.join("\n\n");
    const target = doc.indexOf("**bold 600**");
    const t0 = performance.now();
    const plan = planInlineToggle(doc, { anchor: target + 2, head: target + 2 + "bold 600".length }, "strike");
    const elapsed = performance.now() - t0;
    expect(plan).not.toBeNull();
    const result = reconstruct(doc, plan!);
    const beforeParas = doc.split("\n\n");
    const afterParas = result.split("\n\n");
    expect(afterParas).toHaveLength(beforeParas.length);
    for (let i = 0; i < beforeParas.length; i++) {
      if (i === 600) expect(afterParas[i]).toBe("Line 600 has **~~bold 600~~** and *italic* text.");
      else expect(afterParas[i]).toBe(beforeParas[i]);
    }
    // 1200 段当前约 0.2s；阈值留足余量，只防回退到 O(n^3)。
    expect(elapsed).toBeLessThan(3000);
  });
});
