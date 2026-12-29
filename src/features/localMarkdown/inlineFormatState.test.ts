// @vitest-environment node
/** 工具栏回显：当前选区/光标的行内样式状态（只读）。 */
import { describe, expect, it } from "vitest";
import { EMPTY_INLINE_FORMAT_STATE, inlineFormatStateAt } from "./inlineFormatState";

function range(source: string, needle: string, occurrence = 0): [number, number] {
  let from = -1;
  let searchFrom = 0;
  for (let i = 0; i <= occurrence; i++) {
    from = source.indexOf(needle, searchFrom);
    if (from < 0) throw new Error("not found: " + needle);
    searchFrom = from + 1;
  }
  return [from, from + needle.length];
}

function state(source: string, needle: string, occurrence = 0) {
  const [anchor, head] = range(source, needle, occurrence);
  return inlineFormatStateAt(source, { anchor, head });
}

describe("工具栏行内样式回显", () => {
  it("选区/光标回显 Markdown 样式；部分选中不算已应用", () => {
    const source = "a **b** c";
    expect(state(source, "b").bold).toBe(true);
    expect(state(source, "b").italic).toBe(false);
    const b = source.indexOf("b");
    expect(inlineFormatStateAt(source, { anchor: b, head: b + 4 }).bold).toBe(true);
    expect(inlineFormatStateAt(source, { anchor: b, head: source.length }).bold).toBe(false);
    expect(state(source, "a ").bold).toBe(false);
    expect(inlineFormatStateAt(source, { anchor: 5, head: 5 }).bold).toBe(true);
    expect(inlineFormatStateAt(source, { anchor: 8, head: 8 }).bold).toBe(false);
    expect(EMPTY_INLINE_FORMAT_STATE.bold).toBe(false);
  });

  it("回显 HTML 下划线/上下标/文字颜色，并区分混合颜色", () => {
    const html = "a <u>下划</u> <sup>上</sup> <sub>下</sub> <span style=\"color:#FF4D4F\">红</span>";
    expect(state(html, "下划").underline).toBe(true);
    expect(state(html, "下划").superscript).toBe(false);
    expect(state(html, "上").superscript).toBe(true);
    expect(state(html, "下", 1).subscript).toBe(true);
    const red = state(html, "红");
    expect(red.hasTextColor).toBe(true);
    expect(red.textColor).toBe("#ff4d4f");
    expect(inlineFormatStateAt(html, { anchor: html.indexOf("下划"), head: html.indexOf("上") + 1 }).underline).toBe(false);

    const mixed = "<span style=\"color:red\">甲</span><span style=\"color:blue\">乙</span>";
    const both = state(mixed, "甲</span><span style=\"color:blue\">乙");
    expect(both.hasTextColor).toBe(true);
    expect(both.textColor).toBeNull();
    const half = "<span style=\"color:red\">甲</span>乙";
    expect(state(half, "甲</span>乙").hasTextColor).toBe(false);
    expect(state(half, "甲</span>乙").textColor).toBeNull();
  });

  it("加粗+斜体+下划线+颜色组合可同时回显，光标在样式内才算", () => {
    const doc = "阿打发<span style=\"color:#FF4D4F\"><u>***手动阀***</u></span>";
    const combined = state(doc, "手动阀");
    expect(combined).toMatchObject({
      bold: true, italic: true, underline: true, hasTextColor: true, textColor: "#ff4d4f",
      superscript: false, subscript: false,
    });
    const from = doc.indexOf("手动阀");
    expect(inlineFormatStateAt(doc, { anchor: from + 1, head: from + 1 })).toMatchObject({
      bold: true, italic: true, underline: true, textColor: "#ff4d4f",
    });
    expect(inlineFormatStateAt(doc, { anchor: 0, head: 0 }).underline).toBe(false);
  });

  it("高亮颜色、行内代码与默认空状态", () => {
    const colored = state("==🔴红==", "红");
    expect(colored.highlight).toBe(true);
    expect(colored.highlightColor).toBe("red");
    expect(state("==红==", "红").highlight).toBe(true);
    expect(state("==红==", "红").highlightColor).toBeNull();
    expect(state("a `code` b", "code").inlineCode).toBe(true);
    expect(state("a `code` b", "code").bold).toBe(false);
  });
});
