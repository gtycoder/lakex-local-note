import { describe, expect, it } from "vitest";
import {
  TABS_CARD_INITIAL_VALUE,
  TABS_DEFAULT_TITLE,
  addTabsCardTab,
  createTabsCardValue,
  decodeTabsCardValue,
  removeTabsCardTab,
  renameTabsCardTab,
  selectTabsCard,
  setTabsCardTabContent,
  tabsCardTitle,
  tabsCardWriteHtml,
  tabsCardWriteText,
} from "./tabsCard";

describe("tabsCard 纯卡值模型", () => {
  it("新建默认两页、active=0；插入 initValue 同形", () => {
    const value = createTabsCardValue();
    expect(value.version).toBe(1);
    expect(value.tabs).toEqual([{ title: "", content: "", format: "lake" }, { title: "", content: "", format: "lake" }]);
    expect(value.active).toBe(0);
    expect(decodeTabsCardValue(TABS_CARD_INITIAL_VALUE)).toEqual(value);
  });

  it("宽容解码：null / 坏 JSON / 空 tabs 回退两页；坏 active 夹回合法范围", () => {
    expect(decodeTabsCardValue(null).tabs).toHaveLength(2);
    expect(decodeTabsCardValue("not json").tabs).toHaveLength(2);
    const fromString = decodeTabsCardValue(JSON.stringify({ tabs: [{ title: "A", content: "x" }, { title: "B", content: "y" }], active: 1 }));
    expect(fromString.active).toBe(1);
    expect(fromString.tabs[1].title).toBe("B");
    expect(decodeTabsCardValue({ tabs: [{ title: "A", content: "x" }], active: 99 }).active).toBe(0);
    expect(decodeTabsCardValue({ tabs: [{ title: 1, content: null }], active: -5 })).toEqual({ version: 1, tabs: [{ title: "", content: "" }], active: 0 });
  });

  it("选页 / 改名 / 改内容都是不可变更新（旧值不变）", () => {
    const v = createTabsCardValue();
    const selected = selectTabsCard(v, 1);
    expect(selected.active).toBe(1);
    expect(v.active).toBe(0);
    expect(selectTabsCard(v, 99)).toBe(v);
    const renamed = renameTabsCardTab(v, 0, "  我的心页面  ");
    expect(renamed.tabs[0].title).toBe("  我的心页面  ");
    expect(tabsCardTitle(renamed.tabs[0])).toBe("我的心页面");
    const withContent = setTabsCardTabContent(v, 1, "第一行\n第二行");
    expect(withContent.tabs[1].content).toBe("第一行\n第二行");
    expect(v.tabs[1].content).toBe("");
    expect(setTabsCardTabContent(v, 1, "")).toBe(v);
  });

  it("新增页签追加到末尾并选中；空标题界面回退「页签项块」", () => {
    const v = addTabsCardTab(createTabsCardValue());
    expect(v.tabs).toHaveLength(3);
    expect(v.active).toBe(2);
    expect(tabsCardTitle(v.tabs[2])).toBe(TABS_DEFAULT_TITLE);
  });

  it("删除当前页优先选后一页，否则前一页；至少保留 1 页", () => {
    const v = { version: 1 as const, tabs: [{ title: "a", content: "" }, { title: "b", content: "" }, { title: "c", content: "" }], active: 1 };
    const removed = removeTabsCardTab(v, 1);
    expect(removed.tabs.map((t) => t.title)).toEqual(["a", "c"]);
    expect(removed.active).toBe(1);
    expect(removeTabsCardTab({ ...v, active: 2 }, 2).active).toBe(1);
    const one = { version: 1 as const, tabs: [{ title: "a", content: "" }], active: 0 };
    expect(removeTabsCardTab(one, 0)).toBe(one);
  });

  it("文字/HTML 导出覆盖全部页并转义纯文本", () => {
    const value = { version: 1 as const, tabs: [{ title: "", content: "第一页" }, { title: "<script>", content: "a\nb" }], active: 0 };
    expect(tabsCardWriteText(value)).toBe("页签项块\n第一页\n\n&lt;script>\na\nb".replace("&lt;script>", "<script>"));
    const html = tabsCardWriteHtml(value);
    expect(html).toContain("<h3>页签项块</h3>");
    expect(html).toContain("<h3>&lt;script&gt;</h3>");
    expect(html).toContain("a<br>b");
    expect(html).toContain("<section data-lake-tabs-page>");
  });

  it("format:'lake' 的页签保留 Lake 正文；缺省仍按旧纯文本解码（不吐 format 字段）", () => {
    const rich = decodeTabsCardValue({
      tabs: [{ title: "富文本", content: "<p><strong>加粗</strong></p>", format: "lake" }],
      active: 0,
    });
    expect(rich.tabs[0].format).toBe("lake");
    expect(rich.tabs[0].content).toBe("<p><strong>加粗</strong></p>");
    const legacy = decodeTabsCardValue({ tabs: [{ title: "旧", content: "纯文本" }], active: 0 });
    expect(legacy.tabs[0].format).toBeUndefined();
    expect(decodeTabsCardValue({ tabs: [{ title: "x", content: "y", format: "html" }], active: 0 }).tabs[0].format).toBeUndefined();
  });

  it("lake 页签导出：writeText 抽纯文本，writeHtml 原样带 Lake 正文", () => {
    const value = {
      version: 1 as const,
      tabs: [
        { title: "富文本", content: "<p>第一段</p><p><strong>第二段</strong></p>", format: "lake" as const },
        { title: "旧", content: "旧文本" },
      ],
      active: 0,
    };
    expect(tabsCardWriteText(value)).toBe("富文本\n第一段\n第二段\n\n旧\n旧文本");
    const html = tabsCardWriteHtml(value);
    expect(html).toContain("<h3>富文本</h3><p>第一段</p>");
    expect(html).toContain("<strong>第二段</strong>");
    expect(html).toContain(">旧文本<");
  });
});
