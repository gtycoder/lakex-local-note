import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { TABS_CARD_INITIAL_VALUE, TABS_CARD_NAME } from "../../core/tabsCard";
import {
  TABS_ICON_ID,
  TABS_MAIN_SEARCH,
  TABS_SLASH_GROUP_TITLE,
  TABS_SLASH_ITEM,
  TABS_CARD_META,
  registerTabsCard,
  withTabsCardSlashItem,
} from "./tabsCardRegistration";

const RUNTIME = readFileSync(new URL("./lakeRuntime.ts", import.meta.url), "utf8");

describe("页签卡注册与插入入口（261226）", () => {
  it("斜杠项名/分组 = 思源同语义的「布局和样式」；主搜索 /tabs，名称为页签卡", () => {
    expect(TABS_CARD_NAME).toBe("lake-tabs");
    expect(TABS_SLASH_ITEM).toBe(`custom-${TABS_CARD_NAME}`);
    expect(TABS_SLASH_GROUP_TITLE).toBe("布局和样式");
    expect(TABS_MAIN_SEARCH).toBe("/tabs");
    expect(TABS_CARD_META.slash.label).toBe("页签卡");
    expect(TABS_CARD_META.cardType).toBe("block");
    expect(TABS_CARD_META.slash.icon).toBe(TABS_ICON_ID);
    expect(TABS_CARD_META.initValue).toBe(TABS_CARD_INITIAL_VALUE);
    expect(TABS_CARD_META.initValue.tabs).toHaveLength(2);
  });

  it("只往「布局和样式」组追加斜杠项（幂等；其它组一字不动）", () => {
    const groups = [
      { title: "基础", name: "group-base", type: "column", items: ["p", "h1"] },
      { title: "布局和样式", name: "group-layout", type: "normal", items: ["quote", "hr", "alert"] },
    ];
    const once = withTabsCardSlashItem(groups);
    expect((once[1] as { items: string[] }).items).toEqual(["quote", "hr", "alert", TABS_SLASH_ITEM]);
    expect(once[0]).toBe(groups[0]);
    expect(withTabsCardSlashItem(once)[1]).toBe(once[1]);
    expect(groups[1].items).not.toContain(TABS_SLASH_ITEM);
  });

  it("registerTabsCard 追加 customCard.cards 且幂等（带图标；同名不重复）", () => {
    const config: Record<string, unknown> = { customCard: { cards: [] } };
    registerTabsCard(config);
    const cards = (config.customCard as { cards: Array<{ config: { name: string } }> }).cards;
    expect(cards).toHaveLength(1);
    expect(cards[0].config.name).toBe(TABS_CARD_NAME);
    expect((cards[0] as { icon?: unknown }).icon).toBeTypeOf("function");
    registerTabsCard(config);
    expect(cards).toHaveLength(1);
  });

  it("lakeRuntime 接线：general + table 两套面板都注入；注册在 prepareCustomCards 之前", () => {
    // 261226 富文本：嵌入编辑面（embeddedEditor）不重复注入页签卡斜杠项；普通文档的 general + table 两套仍注入。
    expect((RUNTIME.match(/embeddedEditor \? \(groups: unknown\[\]\) => groups : withTabsCardSlashItem/g) ?? [])).toHaveLength(2);
    expect(RUNTIME).toContain("if (!embeddedEditor) registerTabsCard(mergedOptions);");
    const registerAt = RUNTIME.indexOf("registerTabsCard(mergedOptions)");
    const prepareAt = RUNTIME.indexOf("prepareCustomCards(mergedOptions)");
    const iconsAt = RUNTIME.indexOf("ensureCustomCardIcons(mergedOptions)");
    expect(registerAt).toBeGreaterThan(0);
    expect(registerAt).toBeLessThan(prepareAt);
    expect(registerAt).toBeLessThan(iconsAt);
    expect(RUNTIME).toContain('import { registerTabsCard, withTabsCardSlashItem } from "./tabsCardRegistration"');
  });
});
