/**
 * 行内样式引擎测试（261229）：以「可见内容单元」为语义基准，覆盖嵌套/交叉/拆分/取消、选区保持、
 * 空选区、多行/块边界、链接/图片/行内代码保护、CommonMark flanking（标点/中文/空白）与幂等往返。
 * 多数用例来自开源的 Mastra/mdedit/Qingmo/ProseMirror 实践与 CommonMark/GFM 规范整理出的测试矩阵。
 */
import { describe, expect, it } from "vitest";
import { analyzeInlineMarkdown, planInlineToggle, type InlineStyleId } from "./inlineStyles";

function apply(source: string, from: number, to: number, style: InlineStyleId) {
  const plan = planInlineToggle(source, { anchor: from, head: to }, style);
  if (!plan) return { text: source, from, to, action: "noop" as const };
  return {
    text: source.slice(0, plan.from) + plan.insert + source.slice(plan.to),
    from: plan.anchor,
    to: plan.head,
    action: plan.action,
  };
}

function toggleTwice(source: string, from: number, to: number, style: InlineStyleId) {
  const first = apply(source, from, to, style);
  const second = apply(first.text, first.from, first.to, style);
  return { first, second };
}

function expectToggle(
  source: string,
  from: number,
  to: number,
  style: InlineStyleId,
  expectedText: string,
  expectedSel?: [number, number],
) {
  const result = apply(source, from, to, style);
  expect(result.text).toBe(expectedText);
  if (expectedSel) {
    expect([result.from, result.to]).toEqual(expectedSel);
    expect(result.from).toBeGreaterThanOrEqual(0);
    expect(result.to).toBeLessThanOrEqual(result.text.length);
  }
  return result;
}

describe("行内样式引擎：P0 基础行为", () => {
  it("C01 加粗选区", () => {
    expectToggle("hello world", 6, 11, "bold", "hello **world**", [8, 13]);
  });
  it("C02 斜体选区", () => {
    expectToggle("hello brave world", 6, 11, "italic", "hello *brave* world", [7, 12]);
  });
  it("C03 删除线选区", () => {
    expectToggle("keep this old note", 10, 13, "strike", "keep this ~~old~~ note", [12, 15]);
  });
  it("C04 行内代码选区", () => {
    expectToggle("run tests now", 4, 13, "inlineCode", "run `tests now`", [5, 14]);
  });
  it("C05 加粗内容上再次加粗 = 取消（保留选区在可见文字上）", () => {
    expectToggle("hello **world**", 8, 13, "bold", "hello world", [6, 11]);
  });
  it("C06 选区含标记（**world**）再取消 = 去掉标记并选中 world", () => {
    expectToggle("hello **world**", 6, 15, "bold", "hello world", [6, 11]);
  });
  it("C07 取消斜体", () => {
    expectToggle("hello *brave* world", 7, 12, "italic", "hello brave world", [6, 11]);
  });
  it("C08 取消删除线", () => {
    expectToggle("keep ~~old~~ note", 7, 10, "strike", "keep old note", [5, 8]);
  });
  it("C09 加粗两次完全还原", () => {
    const { first, second } = toggleTwice("alpha beta", 6, 10, "bold");
    expect(first.text).toBe("alpha **beta**");
    expect([first.from, first.to]).toEqual([8, 12]);
    expect(second.text).toBe("alpha beta");
    expect([second.from, second.to]).toEqual([6, 10]);
  });
  it("C10 空光标插入空标记对，光标居中；输入后能正常渲染", () => {
    const result = expectToggle("hello world", 5, 5, "bold", "hello**** world", [7, 7]);
    const typed = result.text.slice(0, 7) + "x" + result.text.slice(7);
    expect(typed).toBe("hello**x** world");
    const analysis = analyzeInlineMarkdown(typed);
    expect(analysis.units.filter((u) => u.styles.has("bold")).map((u) => u.text).join("")).toBe("x");
  });
  it("C11 光标在空标记对中间 → 删除空对", () => {
    expectToggle("hello**** world", 7, 7, "bold", "hello world", [5, 5]);
  });
  it("C12 同一段落软换行：整个选区一次包住", () => {
    expectToggle("one\ntwo", 0, 7, "bold", "**one\ntwo**", [2, 9]);
  });
  it("C13 选区首尾空白留在标记外", () => {
    expectToggle("Hello world! ", 5, 13, "bold", "Hello **world!** ", [8, 14]);
  });
  it("C14 标点侧翼不成立时把边界标点移到标记外", () => {
    expectToggle("foo(bar)baz", 3, 8, "bold", "foo(**bar**)baz", [6, 9]);
  });
  it("C15 词内加粗不需要补空格", () => {
    expectToggle("unbelievable", 2, 8, "bold", "un**believ**able", [4, 10]);
  });
  it("C20 只选中空白：no-op", () => {
    const result = apply("hello   world", 5, 8, "bold");
    expect(result.action).toBe("noop");
    expect(result.text).toBe("hello   world");
    expect([result.from, result.to]).toEqual([5, 8]);
  });
});

describe("行内样式引擎：P1 嵌套与拆分", () => {
  it("C16 斜体文字上加粗 → ***bold***；再次加粗只去掉粗体", () => {
    const { first, second } = toggleTwice("*bold*", 1, 5, "bold");
    expect(first.text).toBe("***bold***");
    expect([first.from, first.to]).toEqual([3, 7]);
    expect(second.text).toBe("*bold*");
    expect([second.from, second.to]).toEqual([1, 5]);
    const styles = analyzeInlineMarkdown(first.text).units.find((u) => u.text === "b")!.styles;
    expect([...styles].sort()).toEqual(["bold", "italic"]);
  });
  it("C17 整段加粗保留内部斜体", () => {
    expectToggle("one *two* three", 0, 15, "bold", "**one *two* three**", [2, 17]);
  });
  it("C18 粗体文字上加删除线 → 嵌套；再次删除线只去掉删除线", () => {
    const { first, second } = toggleTwice("**bold**", 2, 6, "strike");
    expect(first.text).toBe("**~~bold~~**");
    expect([first.from, first.to]).toEqual([4, 8]);
    expect(second.text).toBe("**bold**");
    expect([second.from, second.to]).toEqual([2, 6]);
  });
  it("C19 光标在粗体内容里点加粗 → 去掉整段粗体", () => {
    expectToggle("**bold**", 4, 4, "bold", "bold", [2, 2]);
  });
  it("C21 从普通文字选入已有粗体尾部：合并成一个 span，不产生 ****", () => {
    expectToggle("hello **world**", 0, 11, "bold", "**hello world**", [2, 11]);
  });
  it("C22 粗体中间一段取消：空格留在剩余 span 外", () => {
    expectToggle("**hello world**", 8, 13, "bold", "**hello** world", [10, 15]);
  });
  it("C23 粗体中间一段取消：左右两段都保留", () => {
    expectToggle("**hello world**", 5, 7, "bold", "**hel**lo **world**", [7, 9]);
  });
  it("C33 粗体内斜体取消粗体：外层拆开、斜体保留", () => {
    expectToggle("**bold *italic* bold**", 8, 14, "bold", "**bold** *italic* **bold**", [10, 16]);
  });
  it("C34 选中两个粗体 span（含中间空格）→ 全部取消粗体", () => {
    expectToggle("**one** **two**", 0, 15, "bold", "one two", [0, 7]);
  });
});

describe("行内样式引擎：P1/P2 多行、保护结构与链接/图片", () => {
  it("C24 跨空行：按段落拆分（空行不包进标记）", () => {
    const result = expectToggle("one\n\ntwo", 0, 8, "bold", "**one**\n\n**two**");
    // 多段改写：按「内容范围」选区——从第一段内容起点到末段内容终点（中间插入的标记仍在选区内）。
    expect([result.from, result.to]).toEqual([2, 14]);
    expect(result.text.slice(result.from, result.to)).toBe("one**\n\n**two");
  });
  it("C25 行内代码跨行：逐行生成代码 span", () => {
    const result = expectToggle("one\ntwo", 0, 7, "inlineCode", "`one`\n`two`");
    expect(result.text.slice(result.from, result.to)).toBe("one`\n`two");
  });
  it("C26 选中行内代码内容再点行内代码 → 去掉包裹", () => {
    expectToggle("use `npm install` now", 5, 16, "inlineCode", "use npm install now", [4, 15]);
  });
  it("C27 选区含反引号：自动加长围栏并往返", () => {
    const { first, second } = toggleTwice("use `foo` now", 0, 13, "inlineCode");
    expect(first.text).toBe("``use `foo` now``");
    expect([first.from, first.to]).toEqual([2, 15]);
    expect(second.text).toBe("use `foo` now");
    expect([second.from, second.to]).toEqual([0, 13]);
  });
  it("C28 选区完全在行内代码内：B/I/S 都不破坏代码（no-op）", () => {
    for (const style of ["bold", "italic", "strike"] as const) {
      const result = apply("run `npm test` now", 5, 13, style);
      expect(result.action).toBe("noop");
      expect(result.text).toBe("run `npm test` now");
    }
  });
  it("C29 粗体包住整段（含链接与行内代码），链接/代码保持有效", () => {
    const source = "See [docs](https://x.test) and `npm i` now";
    expectToggle(source, 0, 42, "bold", "**" + source + "**", [2, 44]);
    const analysis = analyzeInlineMarkdown("**" + source + "**");
    expect(analysis.links).toHaveLength(1);
    expect(analysis.atoms.filter((a) => a.type === "code")).toHaveLength(1);
    expect(analysis.units.find((u) => u.text === "d" && u.styles.has("bold"))).toBeTruthy();
  });
  it("C30 只选链接文字：粗体包在链接文字内，URL 不动；再次取消", () => {
    const { first, second } = toggleTwice("[docs](https://x.test)", 1, 5, "bold");
    expect(first.text).toBe("[**docs**](https://x.test)");
    expect([first.from, first.to]).toEqual([3, 7]);
    expect(second.text).toBe("[docs](https://x.test)");
    expect([second.from, second.to]).toEqual([1, 5]);
  });
  it("C31 整段（含图片）加粗：图片语法原样保留", () => {
    const source = "See ![logo](logo.png) now";
    expectToggle(source, 0, 25, "bold", "**" + source + "**", [2, 27]);
    const analysis = analyzeInlineMarkdown("**" + source + "**");
    expect(analysis.atoms.some((a) => a.type === "image")).toBe(true);
  });
  it("C32 选区切进行内代码：扩展到整个代码 span 再包粗体", () => {
    expectToggle("See `npm i` now", 0, 8, "bold", "**See `npm i`** now", [2, 13]);
  });
  it("C35 整段选中链接后点行内代码：链接变为字面代码；再次取消", () => {
    const source = "[docs](https://x.test)";
    const { first, second } = toggleTwice(source, 0, 22, "inlineCode");
    expect(first.text).toBe("`[docs](https://x.test)`");
    expect([first.from, first.to]).toEqual([1, 23]);
    expect(second.text).toBe(source);
    expect([second.from, second.to]).toEqual([0, 22]);
  });
});
