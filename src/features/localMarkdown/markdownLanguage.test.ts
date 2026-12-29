/** 261229：本地 Markdown 解析层接 @mnaoumov/obsidian-markdown-parser（只引 /lezer 子入口）。 */
import { describe, expect, it } from "vitest";
import { localMarkdownLanguage } from "./markdownLanguage";

const parser = localMarkdownLanguage.language.parser;

function nodeNames(doc: string): string[] {
  const names: string[] = [];
  const cursor = parser.parse(doc).cursor();
  const walk = () => {
    do {
      names.push(cursor.name);
      if (cursor.firstChild()) {
        walk();
        cursor.parent();
      }
    } while (cursor.nextSibling());
  };
  walk();
  return names;
}

describe("本地 Markdown 解析器", () => {
  it("保留现有 livePreview 依赖的节点", () => {
    const names = nodeNames(
      "**粗体** *斜体* ~~删除~~ `代码` [链接](https://example.com) ![图](a.png)\n\n| A |\n| - |\n| 1 |\n\n- [x] 完成",
    );
    for (const name of ["StrongEmphasis", "Emphasis", "Strikethrough", "InlineCode", "Link", "Image", "Table", "TaskMarker"]) {
      expect(names).toContain(name);
    }
  });

  it("输出 Obsidian 语法节点", () => {
    const doc = [
      "---",
      "tags: [项目]",
      "---",
      "",
      "# 标题",
      "",
      "**粗体** ==高亮== [[笔记|别名]] ![[image.png|300]]",
      "",
      "> [!tip]- 折叠标题",
      "> 正文 **加粗**",
      "",
      "#标签/子标签 %%隐藏注释%% 脚注[^1] $x^2$ ^block-id",
      "",
      "[^1]: 脚注内容",
    ].join("\n");
    const names = nodeNames(doc);
    for (const name of [
      "FrontMatter",
      "InternalLink",
      "Embed",
      "Highlight",
      "Callout",
      "CalloutFold",
      "CalloutTitle",
      "Tag",
      "ObsidianComment",
      "FootnoteReference",
      "FootnoteDefinition",
      "InlineMath",
      "BlockId",
    ]) {
      expect(names).toContain(name);
    }
  });

  it("嵌套强调的树形与现有 livePreview 假设一致", () => {
    expect(parser.parse("***~~abc~~***").toString()).toBe(
      "Document(Paragraph(Emphasis(EmphasisMark,StrongEmphasis(EmphasisMark,Strikethrough(StrikethroughMark,StrikethroughMark),EmphasisMark),EmphasisMark)))",
    );
  });
});
