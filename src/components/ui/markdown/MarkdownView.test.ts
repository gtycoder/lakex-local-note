import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { markdownToPlainText } from "../../../lib/markdown/parseMarkdown";
import { MarkdownView } from "./MarkdownView";

function html(source: string): string {
  return renderToStaticMarkup(createElement(MarkdownView, { source }));
}

describe("MarkdownView 共享渲染器", () => {
  it("标题、强调、删除线及行内代码保留语义", () => {
    const out = html("# 标题\n\n这是 **粗** 与 *斜* 与 ~~删~~ 与 `code`");
    expect(out).toContain('class="md-preview"');
    expect(out).toContain("<h1>标题</h1>");
    expect(out).toContain("<strong>粗</strong>");
    expect(out).toContain("<em>斜</em>");
    expect(out).toContain("<del>删</del>");
    expect(out).toContain("<code>code</code>");
  });

  it("保留列表起始编号、嵌套、任务状态和代码行", () => {
    const out = html("3. 三\n4. 四\n   - 子项\n\n- [x] 完成\n\n```js\nconst a = 1;\n```");
    expect(out).toContain('<ol start="3">');
    expect(out).toContain("<ul><li>子项</li></ul>");
    expect(out).toContain('aria-label="已完成"');
    expect(out).toContain('aria-label="复制代码"');
    expect(out).toContain('<span class="md-code__line">const a = 1;</span>');
  });

  it("261224：整篇的 ```markdown 包壳要剥掉，按展示样式渲染（不是 md 原标志代码块）", () => {
    const out = html("```markdown\n## 五、可直接改用的分享稿\n\n**结论**：可直接用。\n\n- 甲\n- 乙\n```");
    expect(out).toContain("<h2>五、可直接改用的分享稿</h2>");
    expect(out).toContain("<strong>结论</strong>");
    expect(out).toContain("<ul><li>甲</li><li>乙</li></ul>");
    expect(out).not.toContain('md-code__language">markdown');
  });

  it("GFM 表格的表头语义与对齐一致，支持单元格编号与转义", () => {
    const out = html("| 项 | 结果 |\n| :-- | --: |\n| 1 | A \\| B |");
    expect(out).toContain('<table class="md-table">');
    expect(out).toContain('<th scope="col" class="md-align-left">项</th>');
    expect(out).toContain('<td class="md-align-right">A | B</td>');
  });

  it("只链接 http(s)，外部图片用链接展示，HTML 作为文字", () => {
    expect(html("[官网](https://example.com/a)")).toContain('<a href="https://example.com/a"');
    expect(html("[x](javascript:alert(1))")).not.toContain("<a ");
    expect(html("![示意](https://example.com/img.jpg)")).toContain(">示意</a>");
    expect(html("![示意](https://example.com/img.jpg)")).not.toContain("<img");
    const unsafe = html("<img src=x onerror=alert(1)>");
    expect(unsafe).not.toContain("<img");
    expect(unsafe).toContain("&lt;img");
  });

  it("摘要从同一个 AST 提取普通文本，保留列表和表格分隔", () => {
    expect(markdownToPlainText("# 标题\n\n这是 **粗** 与 [官网](https://a.b)\n\n- 甲\n- 乙")).toBe("标题 这是 粗 与 官网 甲，乙");
    expect(markdownToPlainText("| a | b |\n| --- | --- |\n| 1 | 2 |")).toBe("a b 1 2");
    expect(markdownToPlainText("```\ncode line\n```")).toBe("code line");
    expect(markdownToPlainText("")).toBe("");
  });
});