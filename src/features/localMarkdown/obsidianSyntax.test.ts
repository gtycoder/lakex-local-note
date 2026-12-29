import { describe, expect, it } from "vitest";
import { HIGHLIGHT_COLOR_EMOJI, parseHighlightRaw, restoreObsidianSource } from "./obsidianSyntax";

describe("Obsidian 保存前还原（261229）", () => {
  it("Callout 行首被转义的 [! 还原成 [!（含嵌套引用与折叠标记）", () => {
    expect(restoreObsidianSource("> \\[!note] 提示\n> 正文")).toBe("> [!note] 提示\n> 正文");
    expect(restoreObsidianSource(">> \\[!tip]+ 标题")).toBe(">> [!tip]+ 标题");
    expect(restoreObsidianSource("普通段落 \\[!note] 不还原")).toBe("普通段落 \\[!note] 不还原");
  });

  it("WYSIWYG 中新输入、尚未成为 wiki 节点的 [[...]] / ![[...]] 还原", () => {
    expect(restoreObsidianSource("这里 \\[\\[双链]] 与 !\\[\\[图.png]]")).toBe("这里 [[双链]] 与 ![[图.png]]");
    expect(restoreObsidianSource("正常 [[双链]] 和 \\[\\[目标|别名]] 保持")).toBe("正常 [[双链]] 和 [[目标|别名]] 保持");
    expect(restoreObsidianSource("普通 [链接](url) 与数组 a[0] 不变")).toBe("普通 [链接](url) 与数组 a[0] 不变");
  });

  it("普通未编辑 Markdown 原样返回", () => {
    const md = "# 标题\n\n**粗体** 与 *斜体*\n\n- [ ] 待办\n";
    expect(restoreObsidianSource(md)).toBe(md);
  });
});

describe("Obsidian 原生六色高亮解析", () => {
  it("默认高亮无颜色；颜色 emoji 紧跟开头 == 时拆出色名与正文", () => {
    expect(parseHighlightRaw("重要")).toEqual({ color: null, content: "重要" });
    expect(parseHighlightRaw("🔴Important")).toEqual({ color: "red", content: "Important" });
    expect(parseHighlightRaw("🟠Follow up")).toEqual({ color: "orange", content: "Follow up" });
    expect(parseHighlightRaw("🟡Remember")).toEqual({ color: "yellow", content: "Remember" });
    expect(parseHighlightRaw("🟢Done")).toEqual({ color: "green", content: "Done" });
    expect(parseHighlightRaw("🔵Reference")).toEqual({ color: "blue", content: "Reference" });
    expect(parseHighlightRaw("🟣Idea")).toEqual({ color: "purple", content: "Idea" });
  });

  it("六色 emoji 定义齐全；正文内部出现的 emoji 不当颜色", () => {
    expect(Object.values(HIGHLIGHT_COLOR_EMOJI)).toEqual(["🔴", "🟠", "🟡", "🟢", "🔵", "🟣"]);
    expect(parseHighlightRaw("开头不是 emoji 🔴")).toEqual({ color: null, content: "开头不是 emoji 🔴" });
    expect(parseHighlightRaw("🔴")).toEqual({ color: "red", content: "" });
  });
});
