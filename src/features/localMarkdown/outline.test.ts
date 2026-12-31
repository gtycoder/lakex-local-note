/** 本地 Markdown 大纲纯逻辑（F4）：标题提取（忽略 frontmatter / 代码块 / 注释）、树深度、折叠、筛选、当前标题。 */
import { describe, expect, it } from "vitest";
import {
  activeOutlineIndexByLine,
  activeOutlineIndexByTops,
  collapsedOutlineIds,
  extractOutlineHeadings,
  outlineHeadingText,
  visibleOutlineHeadings,
} from "./outline";

const texts = (markdown: string) => extractOutlineHeadings(markdown).headings.map((h) => [h.level, h.text, h.depth]);

describe("本地 Markdown 大纲标题提取", () => {
  it("按 H1–H6 生成大纲，压缩 depth 由标题级别决定（H1→H3 为父子）", () => {
    const result = extractOutlineHeadings("# 一\n## 二\n### 三\n## 四\n# 五\n");
    expect(result.truncated).toBe(false);
    expect(result.headings.map((h) => [h.id, h.level, h.text, h.depth, h.parentId, h.hasChildren])).toEqual([
      ["h0", 1, "一", 1, null, true],
      ["h1", 2, "二", 2, "h0", true],
      ["h2", 3, "三", 3, "h1", false],
      ["h3", 2, "四", 2, "h0", false],
      ["h4", 1, "五", 1, null, false],
    ]);
  });

  it("忽略 frontmatter、围栏代码块、HTML 注释与缩进代码块里的伪标题", () => {
    const md = [
      "---",
      "title: 不是标题",
      "# yaml 注释",
      "---",
      "# 真标题",
      "```md",
      "# 代码里的标题",
      "```",
      "~~~",
      "## 波浪线代码",
      "~~~",
      "<!--",
      "## HTML 注释",
      "-->",
      "    # 四空格缩进不是标题",
      "## 最后的标题",
    ].join("\n");
    expect(texts(md)).toEqual([[1, "真标题", 1], [2, "最后的标题", 2]]);
  });

  it("支持 Setext 标题与引用块内标题，并记录源码行号（跳转用）", () => {
    const md = ["Setext 一号", "===", "", "> ## 引用里的标题", "", "正文"].join("\n");
    const result = extractOutlineHeadings(md);
    expect(result.headings.map((h) => [h.level, h.text, h.line])).toEqual([[1, "Setext 一号", 1], [2, "引用里的标题", 4]]);
  });

  it("展示文本去掉行内 Markdown 标记（粗体/链接/行内代码/高亮），保留纯文字", () => {
    expect(outlineHeadingText("**粗体** 与 `code` 和 [链接](https://x) 与 [[目标|别名]]")).toBe("粗体 与 code 和 链接 与 别名");
    expect(outlineHeadingText("==高亮== 标题")).toBe("高亮 标题");
    expect(outlineHeadingText("snake_case_name")).toBe("snake_case_name");
  });

  it("标题数超过上限时截断并标记 truncated", () => {
    const md = Array.from({ length: 3100 }, (_, i) => "# h" + i).join("\n");
    const result = extractOutlineHeadings(md);
    expect(result.truncated).toBe(true);
    expect(result.headings).toHaveLength(3000);
  });
});

describe("本地 Markdown 大纲折叠 / 筛选 / 当前标题", () => {
  const headings = extractOutlineHeadings("# A\n## A1\n### A1a\n## A2\n# B\n## B1\n").headings;

  it("折叠父级时隐藏其所有后代；折叠全部只折叠有子级的标题", () => {
    const collapsed = new Set(["h0"]);
    expect(visibleOutlineHeadings(headings, collapsed).map((h) => h.text)).toEqual(["A", "B", "B1"]);
    expect([...collapsedOutlineIds(headings)].sort()).toEqual(["h0", "h1", "h4"]);
    expect(visibleOutlineHeadings(headings, collapsedOutlineIds(headings)).map((h) => h.text)).toEqual(["A", "B"]);
  });

  it("筛选只保留命中项及其祖先，自动展开（忽略折叠）", () => {
    const collapsed = new Set(["h0", "h1"]);
    expect(visibleOutlineHeadings(headings, collapsed, "a1a").map((h) => h.text)).toEqual(["A", "A1", "A1a"]);
    expect(visibleOutlineHeadings(headings, collapsed, "B1").map((h) => h.text)).toEqual(["B", "B1"]);
    expect(visibleOutlineHeadings(headings, collapsed, "没有")).toEqual([]);
  });

  it("源码态按可见行号 / 渲染态按标题顶部坐标计算当前标题", () => {
    expect(activeOutlineIndexByLine(headings, 1)).toBe(0);
    expect(activeOutlineIndexByLine(headings, 4)).toBe(3);
    expect(activeOutlineIndexByLine(headings, 3)).toBe(2);
    expect(activeOutlineIndexByLine(headings, 999)).toBe(5);
    expect(activeOutlineIndexByLine([], 1)).toBe(-1);
    expect(activeOutlineIndexByTops([10, 100, 300], 60)).toBe(0);
    expect(activeOutlineIndexByTops([10, 100, 300], 100)).toBe(1);
    expect(activeOutlineIndexByTops([10, 100, 300], 500)).toBe(2);
    expect(activeOutlineIndexByTops([], 0)).toBe(-1);
  });
});
