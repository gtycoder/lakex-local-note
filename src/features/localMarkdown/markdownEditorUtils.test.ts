import { describe, expect, it } from "vitest";
import { countMarkdownStats, createDocChangeGate, estimateReadingMinutes } from "./markdownEditorUtils";

describe("本地 Markdown 编辑统计", () => {
  it("空文档是 0 字、1 行；CJK 按字、英文按词，字符不计空白", () => {
    expect(countMarkdownStats("")).toEqual({ chars: 0, words: 0, lines: 1 });
    expect(countMarkdownStats("你好 world 123\n第二行")).toEqual({ chars: 13, words: 7, lines: 2 });
  });

  it("阅读时长：空文档与短文档约 1 分钟，每 400 词加 1 分钟", () => {
    expect(estimateReadingMinutes({ words: 0 })).toBe(1);
    expect(estimateReadingMinutes({ words: 1 })).toBe(1);
    expect(estimateReadingMinutes({ words: 400 })).toBe(1);
    expect(estimateReadingMinutes({ words: 401 })).toBe(2);
    expect(estimateReadingMinutes({ words: 1200 })).toBe(3);
  });
});

describe("渲染态文档变更通知闸", () => {
  it("初始内容不通知；离开初始内容后持续通知，撤销回初始内容也通知（由工作区恢复已保存）", () => {
    const gate = createDocChangeGate("# 标题\n\n正文");
    expect(gate("# 标题\n\n正文")).toBe(false);
    expect(gate("# 标题\n\n正文改")).toBe(true);
    expect(gate("# 标题\n\n正文改\n\n---")).toBe(true);
    expect(gate("# 标题\n\n正文")).toBe(true);
  });
});
