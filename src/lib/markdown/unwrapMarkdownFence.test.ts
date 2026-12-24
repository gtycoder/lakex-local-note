import { describe, expect, it } from "vitest";
import { unwrapMarkdownFence } from "./unwrapMarkdownFence";

describe("unwrapMarkdownFence（261224：整篇 markdown 代码块包壳剥除）", () => {
  it("整篇只有一个 markdown / md 围栏 → 返回里面的 Markdown 原文", () => {
    expect(unwrapMarkdownFence("```markdown\n# 标题\n\n**粗体**\n```")).toBe("# 标题\n\n**粗体**");
    expect(unwrapMarkdownFence("```md\n- 一\n- 二\n```")).toBe("- 一\n- 二");
  });

  it("有前言、普通代码块、无语言围栏都不剥", () => {
    expect(unwrapMarkdownFence("前言\n\n```markdown\n# 标题\n```")).toContain("```markdown");
    expect(unwrapMarkdownFence("```js\nconst a = 1;\n```")).toContain("```js");
    expect(unwrapMarkdownFence("```\nplain\n```")).toContain("```");
    expect(unwrapMarkdownFence("普通正文")).toBe("普通正文");
  });

  it("支持两层包壳；空围栏不吞掉原内容", () => {
    expect(unwrapMarkdownFence("````markdown\n```md\n# 好\n```\n````")).toBe("# 好");
    expect(unwrapMarkdownFence("```markdown\n\n```")).toContain("```markdown");
  });
});