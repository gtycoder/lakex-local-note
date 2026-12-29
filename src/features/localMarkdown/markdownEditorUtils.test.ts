import { describe, expect, it } from "vitest";
import { countMarkdownStats } from "./markdownEditorUtils";

describe("本地 Markdown 编辑统计", () => {
  it("空文档是 0 字、1 行；CJK 按字、英文按词，字符不计空白", () => {
    expect(countMarkdownStats("")).toEqual({ chars: 0, words: 0, lines: 1 });
    expect(countMarkdownStats("你好 world 123\n第二行")).toEqual({ chars: 13, words: 7, lines: 2 });
  });
});
