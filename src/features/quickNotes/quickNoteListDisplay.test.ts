import { describe, expect, it } from "vitest";
import {
  cleanQuickNoteListPreview,
  countQuickNoteChecklist,
  hasQuickNoteAttachment,
  quickNoteListLabel,
  splitQuickNoteMatch,
} from "./quickNoteListDisplay";

describe("小记列表展示（Q6/Q9）", () => {
  it("清理列表预览里的 [ ] / [x] 待办标记与 Markdown 噪声", () => {
    expect(cleanQuickNoteListPreview("[ ] 买牛奶")).toBe("买牛奶");
    expect(cleanQuickNoteListPreview("[x] 已完成 [ ] 待办")).toBe("已完成 待办");
    expect(cleanQuickNoteListPreview("- [ ] 第一项\n- [X] 第二项")).toBe("第一项 第二项");
    expect(cleanQuickNoteListPreview("# 标题\n> 引用\n**重点** 与 `代码` 和 ~~删除~~")).toBe("标题 引用 重点 与 代码 和 删除");
    expect(cleanQuickNoteListPreview("---\n1. 第一点\n2) 第二点")).toBe("第一点 第二点");
    expect(cleanQuickNoteListPreview("看 [链接](https://example.com) 和 ![图](a.png)")).toBe("看 链接 和");
    expect(cleanQuickNoteListPreview("   ")).toBe("");
  });

  it("列表行标题 = 清洗后摘要（前 30 字 + 省略号）；空内容回落「（无文字）」", () => {
    expect(quickNoteListLabel("[ ] 买牛奶")).toBe("买牛奶");
    expect(quickNoteListLabel("[x] 已完成")).toBe("已完成");
    expect(quickNoteListLabel("   ")).toBe("（无文字）");
    const long = "字".repeat(40);
    expect(quickNoteListLabel(long)).toBe("字".repeat(30) + "…");
  });

  it("清单计数从 previewText 的待办标记计数；附件只判有无（不虚报数量）", () => {
    expect(countQuickNoteChecklist("[ ] 一\n[x] 二\n三")).toBe(2);
    expect(countQuickNoteChecklist("没有待办")).toBe(0);
    expect(hasQuickNoteAttachment(["image/png", "application/pdf"])).toBe(true);
    expect(hasQuickNoteAttachment(["image/png", "video/mp4"])).toBe(true);
    expect(hasQuickNoteAttachment(["image/png"])).toBe(false);
    expect(hasQuickNoteAttachment([])).toBe(false);
  });

  it("命中高亮切分：大小写不敏感、转义正则、无查询返回原文", () => {
    expect(splitQuickNoteMatch("买牛奶和牛奶", "牛奶")).toEqual([
      { text: "买", hit: false }, { text: "牛奶", hit: true }, { text: "和", hit: false }, { text: "牛奶", hit: true },
    ]);
    expect(splitQuickNoteMatch("Lakex Notes", "lake")).toEqual([
      { text: "Lake", hit: true }, { text: "x Notes", hit: false },
    ]);
    // 正则元字符按字面量匹配，不抛错
    expect(splitQuickNoteMatch("a+b (c)", "a+b")).toEqual([
      { text: "a+b", hit: true }, { text: " (c)", hit: false },
    ]);
    expect(splitQuickNoteMatch("a+b (c)", "(c)")).toEqual([
      { text: "a+b ", hit: false }, { text: "(c)", hit: true },
    ]);
    expect(splitQuickNoteMatch("买牛奶", "  ")).toEqual([{ text: "买牛奶", hit: false }]);
    expect(splitQuickNoteMatch("买牛奶", "不存在")).toEqual([{ text: "买牛奶", hit: false }]);
  });
});
