import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AiMarkdown } from "./AiMarkdown";

const html = (text: string): string => renderToStaticMarkup(createElement(AiMarkdown, { text }));

describe("移动端的共享 Markdown 适配", () => {
  it("输出共用正文结构并使用移动排版作用域", () => {
    const out = html("# 标题\n\n这是 **粗** 与 `code`");
    expect(out).toContain('class="ai-md"');
    expect(out).toContain("<h1>标题</h1>");
    expect(out).toContain("<strong>粗</strong>");
    expect(out).toContain("<code>code</code>");
  });

  it("共用任务、对齐表格和仅外部安全链接", () => {
    const out = html("- [ ] 待办\n\n| 项 | 结果 |\n| :-- | --: |\n| 通道 | 原生 SSE |");
    expect(out).toContain('aria-label="未完成"');
    expect(out).toContain('<td class="md-align-right">原生 SSE</td>');
    expect(html("[官网](https://example.com)")).toContain('href="https://example.com"');
    expect(html("[x](javascript:alert(1))")).not.toContain("<a ");
  });
});
